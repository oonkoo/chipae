"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensurePlayer, getOnboardedUser } from "@/lib/user";
import { GUEST_CHAT_ERROR, mayChat } from "@/lib/chat-rules";
import { getRelationship } from "@/lib/friends";
import { callerAddress } from "@/lib/guest";
import { LOBBY_LIMITS } from "@/lib/lobby-rules";
import { openTable, tableNameFor } from "@/lib/open-table";
import { acquireTxLock, lockKeys } from "@/lib/locks";
import { isPerson } from "@/lib/presence-rules";
import { publishToLobby, publishToUser } from "@/lib/realtime/server";
import { findTable, leaveTable, takeSeat, vacateSeat, type LeaveOutcome } from "@/lib/tables";
import { RATE, rateLimit } from "@/lib/rate-limit";

export type LobbyActionResult = { ok: true } | { ok: false; error: string };

/** Joining can also stop to ask whether to leave a table you're already at. */
export type JoinResult =
  | { ok: true }
  | { ok: false; error: string; seatedElsewhere?: boolean };

const idSchema = z.string().min(1).max(64);
const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-9]{6}$/, "Codes are 6 letters and numbers");

const lobbySettingsSchema = z.object({
  name: z.string().trim().min(1).max(40),
  visibility: z.enum(["PUBLIC", "PRIVATE"]),
  maxPlayers: z.coerce
    .number()
    .int()
    .min(LOBBY_LIMITS.minPlayers)
    .max(LOBBY_LIMITS.maxPlayers),
  cpuFill: z.boolean(),
});

function refreshLobby(lobbyId: string) {
  revalidatePath(`/lobby/${lobbyId}`);
  revalidatePath("/lobbies");
  // Dashboard shows the active-table banner.
  revalidatePath("/dashboard");
}

/** Membership + optional host authz in one lookup. */
async function requireMembership(lobbyId: string, userId: string, opts?: { host?: boolean }) {
  const lobby = await db.lobby.findUnique({
    where: { id: lobbyId },
    include: { members: true },
  });
  if (!lobby || lobby.status === "CLOSED") return null;
  const me = lobby.members.find((m) => m.userId === userId);
  if (!me) return null;
  if (opts?.host && lobby.hostId !== userId) return null;
  return { lobby, me };
}

export async function createLobby(formData: FormData): Promise<void> {
  const user = await getOnboardedUser();
  if (!rateLimit(`create-lobby:${user.id}`, RATE.createLobby.limit, RATE.createLobby.windowMs)) {
    redirect("/lobbies?error=slow");
  }
  const parsed = lobbySettingsSchema
    .pick({ name: true, visibility: true })
    .safeParse({
      name: formData.get("name") || tableNameFor(user),
      visibility: formData.get("visibility") ?? "PRIVATE",
    });
  if (!parsed.success) {
    redirect("/lobbies?error=settings");
  }
  const table = await openTable(user, parsed.data);
  if (!table) {
    redirect("/lobbies?error=busy");
  }
  refreshLobby(table.id);
  redirect(`/lobby/${table.id}`);
}

/**
 * Sit down at a friend's table. Open to anyone with the link: a visitor is
 * made a guest on the way in, and only once the code has turned out to be real
 * (ADR-0007).
 */
export async function joinLobbyByCode(
  rawCode: string,
  opts: { leaveOther?: boolean } = {}
): Promise<JoinResult> {
  // Codes gate private lobbies — throttle guessing.
  const address = await callerAddress();
  if (!rateLimit(`join-code:${address}`, RATE.joinCode.limit, RATE.joinCode.windowMs)) {
    return { ok: false, error: "Too many tries — wait a moment" };
  }
  const parsed = codeSchema.safeParse(rawCode);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message };
  }
  const lobby = await db.lobby.findUnique({
    where: { code: parsed.data },
    select: { id: true, status: true },
  });
  if (!lobby || lobby.status === "CLOSED") {
    return { ok: false, error: "No open table with that code" };
  }
  return joinLobby(lobby.id, opts.leaveOther === true);
}

export async function joinPublicLobby(rawLobbyId: string): Promise<JoinResult> {
  const parsed = idSchema.safeParse(rawLobbyId);
  if (!parsed.success) return { ok: false, error: "Invalid lobby" };

  const lobby = await db.lobby.findUnique({ where: { id: parsed.data } });
  if (!lobby || lobby.status === "CLOSED" || lobby.visibility !== "PUBLIC") {
    return { ok: false, error: "That lobby isn't open to walk-ins" };
  }
  return joinLobby(lobby.id, false);
}

async function joinLobby(lobbyId: string, leaveOther: boolean): Promise<JoinResult> {
  const user = await ensurePlayer();
  if (!user) return { ok: false, error: "Too many new players from here — try again soon" };

  // Block screening happens outside the transaction — it's read-only and
  // a racing block change is harmless.
  const preview = await db.lobby.findUnique({
    where: { id: lobbyId },
    select: { hostId: true },
  });
  if (!preview) {
    return { ok: false, error: "That table just closed" };
  }
  const relation = await getRelationship(user.id, preview.hostId);
  if (relation.kind === "blocked-viewer" || relation.kind === "blocked-by-viewer") {
    return { ok: false, error: "No open table with that code" };
  }

  // Already somewhere else? A table with only CPUs at it is no loss: leave it
  // without asking. With people at it, check first.
  const elsewhere = await db.lobbyMember.findFirst({
    where: { userId: user.id, lobbyId: { not: lobbyId }, lobby: { status: { not: "CLOSED" } } },
    select: { lobby: { select: { id: true, name: true, members: true } } },
  });
  if (elsewhere) {
    const alone = elsewhere.lobby.members.filter(isPerson).length <= 1;
    if (!alone && !leaveOther) {
      return {
        ok: false,
        seatedElsewhere: true,
        error: `You're at “${elsewhere.lobby.name}” with other people`,
      };
    }
    await leaveAndAnnounce(elsewhere.lobby.id, user);
  }

  // Lock order: seat before lobby (see lib/locks.ts). Makes single-table
  // membership and seat assignment atomic.
  const error = await db.$transaction(async (tx) => {
    await acquireTxLock(tx, lockKeys.seat(user.id));
    await acquireTxLock(tx, lockKeys.lobby(lobbyId));
    const active = await tx.lobbyMember.findFirst({
      where: { userId: user.id, lobbyId: { not: lobbyId }, lobby: { status: { not: "CLOSED" } } },
    });
    if (active) return "You're already at another table";
    return takeSeat(tx, lobbyId, user.id);
  });
  if (error) return { ok: false, error };

  await publishToLobby(lobbyId, { type: "member-joined", username: user.username! });
  refreshLobby(lobbyId);
  redirect(`/lobby/${lobbyId}`);
}

/** Leave one table, and tell whoever is still at it. */
async function leaveAndAnnounce(
  lobbyId: string,
  user: { id: string; username: string | null }
): Promise<void> {
  // All membership decisions (who's left, who inherits the host chip) are
  // made inside the lobby lock — concurrent leaves see consistent state.
  const outcome: LeaveOutcome | null = await db.$transaction(async (tx) => {
    await acquireTxLock(tx, lockKeys.lobby(lobbyId));
    return leaveTable(tx, lobbyId, user.id);
  });
  if (!outcome) return;
  if (outcome.closed) {
    await publishToLobby(lobbyId, { type: "lobby-closed" });
  } else {
    await publishToLobby(lobbyId, { type: "member-left", username: user.username! });
    if (outcome.newHostUsername) {
      await publishToLobby(lobbyId, {
        type: "host-changed",
        newHostUsername: outcome.newHostUsername,
      });
    }
    if (outcome.wasPlaying) await publishToLobby(lobbyId, { type: "game-changed" });
  }
  refreshLobby(lobbyId);
}

export async function leaveLobby(rawLobbyId: string): Promise<void> {
  const user = await getOnboardedUser();
  const parsed = idSchema.safeParse(rawLobbyId);
  if (parsed.success) await leaveAndAnnounce(parsed.data, user);
  redirect("/dashboard");
}

export async function kickMember(
  rawLobbyId: string,
  rawMemberId: string
): Promise<LobbyActionResult> {
  const user = await getOnboardedUser();
  const lobbyId = idSchema.safeParse(rawLobbyId);
  const memberId = idSchema.safeParse(rawMemberId);
  if (!lobbyId.success || !memberId.success) {
    return { ok: false, error: "Invalid request" };
  }

  const found = await requireMembership(lobbyId.data, user.id, { host: true });
  if (!found) return { ok: false, error: "Only the host can do that" };

  const target = found.lobby.members.find((m) => m.id === memberId.data);
  // CPUs come and go by themselves: they aren't anyone's to remove.
  if (!target || target.isBot || target.userId === user.id) {
    return { ok: false, error: "Can't remove that seat" };
  }

  const username = await db.$transaction(async (tx) => {
    await acquireTxLock(tx, lockKeys.lobby(found.lobby.id));
    const lobby = await findTable(tx, found.lobby.id);
    const member = lobby?.members.find((m) => m.id === target.id && m.userId === target.userId);
    if (!lobby || !member) return null; // already gone — treat as done
    await vacateSeat(tx, lobby, member.id);
    return member.user?.username ?? "unknown";
  });
  if (username) await publishToLobby(found.lobby.id, { type: "member-left", username });
  refreshLobby(found.lobby.id);
  return { ok: true };
}

export async function updateLobbySettings(
  rawLobbyId: string,
  formData: FormData
): Promise<LobbyActionResult> {
  const user = await getOnboardedUser();
  const lobbyId = idSchema.safeParse(rawLobbyId);
  if (!lobbyId.success) return { ok: false, error: "Invalid table" };

  const found = await requireMembership(lobbyId.data, user.id, { host: true });
  if (!found) return { ok: false, error: "Only the host can change the lobby" };

  const parsed = lobbySettingsSchema.safeParse({
    name: formData.get("name"),
    visibility: formData.get("visibility"),
    maxPlayers: formData.get("maxPlayers"),
    cpuFill: formData.get("cpuFill") === "on",
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message };
  }
  const people = found.lobby.members.filter(isPerson).length;
  if (parsed.data.maxPlayers < people) {
    return { ok: false, error: `There are ${people} people here already` };
  }

  await db.lobby.update({
    where: { id: found.lobby.id },
    data: parsed.data,
  });

  await publishToLobby(found.lobby.id, { type: "settings-changed" });
  refreshLobby(found.lobby.id);
  return { ok: true };
}

const chatSchema = z.string().trim().min(1).max(300);

/**
 * Lobby chat. Persisted to LobbyMessage (deleted when the lobby closes) so
 * every chat surface loads the same history; the realtime event is a live
 * delivery hint published after the write succeeds (ADR-0001).
 */
export async function sendLobbyChat(
  rawLobbyId: string,
  rawText: string
): Promise<LobbyActionResult> {
  const user = await getOnboardedUser();
  if (!rateLimit(`chat:${user.id}`, RATE.chat.limit, RATE.chat.windowMs)) {
    return { ok: false, error: "Slow down — the table can't keep up" };
  }
  const lobbyId = idSchema.safeParse(rawLobbyId);
  const text = chatSchema.safeParse(rawText);
  if (!lobbyId.success || !text.success) {
    return { ok: false, error: "Say something sayable" };
  }

  const found = await requireMembership(lobbyId.data, user.id);
  if (!found) return { ok: false, error: "You're not at this table" };

  if (!mayChat(user, found.lobby)) return { ok: false, error: GUEST_CHAT_ERROR };

  const message = await db.lobbyMessage.create({
    data: { lobbyId: found.lobby.id, userId: user.id, text: text.data },
  });

  await publishToLobby(found.lobby.id, {
    type: "chat-message",
    id: message.id,
    username: user.username!,
    avatarId: user.avatarId,
    text: text.data,
    sentAt: message.createdAt.toISOString(),
    scope: "lobby",
  });
  return { ok: true };
}

export async function inviteFriendToLobby(
  rawLobbyId: string,
  rawFriendId: string
): Promise<LobbyActionResult> {
  const user = await getOnboardedUser();
  if (!rateLimit(`invite:${user.id}`, RATE.invite.limit, RATE.invite.windowMs)) {
    return { ok: false, error: "That's a lot of invites — take a breath" };
  }
  const lobbyId = idSchema.safeParse(rawLobbyId);
  const friendId = idSchema.safeParse(rawFriendId);
  if (!lobbyId.success || !friendId.success) {
    return { ok: false, error: "Invalid request" };
  }

  const found = await requireMembership(lobbyId.data, user.id);
  if (!found) return { ok: false, error: "You're not at this table" };

  const relation = await getRelationship(user.id, friendId.data);
  if (relation.kind !== "friends") {
    return { ok: false, error: "You can only invite friends" };
  }
  if (found.lobby.members.some((m) => m.userId === friendId.data)) {
    return { ok: false, error: "They're already seated here" };
  }

  await db.notification.create({
    data: {
      userId: friendId.data,
      type: "LOBBY_INVITE",
      payload: {
        fromUserId: user.id,
        fromUsername: user.username,
        lobbyId: found.lobby.id,
        lobbyCode: found.lobby.code,
        lobbyName: found.lobby.name,
      },
    },
  });
  await publishToUser(friendId.data, {
    type: "lobby-invite",
    fromUsername: user.username!,
    lobbyCode: found.lobby.code,
    lobbyName: found.lobby.name,
  });
  return { ok: true };
}
