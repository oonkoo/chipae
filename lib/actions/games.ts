"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { LobbyEvent } from "@/lib/realtime/events";
import { getOnboardedUser } from "@/lib/user";
import { acquireTxLock, lockKeys } from "@/lib/locks";
import { markHere } from "@/lib/presence";
import { isAway, isPerson, type Attendance } from "@/lib/presence-rules";
import { publishToLobby } from "@/lib/realtime/server";
import { canChoose } from "@/lib/roster-rules";
import {
  dealTable,
  findTable,
  queueGame,
  takeCpuHand,
  type TableLobby,
} from "@/lib/tables";
import { GUEST_CHAT_ERROR, mayChat } from "@/lib/chat-rules";
import { RATE, rateLimit } from "@/lib/rate-limit";
import { getGame } from "@/lib/game/catalog";
import type {
  ErasedGameModule,
  MoveContext,
  Transition,
} from "@/lib/game/module";
import { loadActiveSession, persistGameState } from "@/lib/game/session";

export type GameActionResult = { ok: true } | { ok: false; error: string };

const idSchema = z.string().min(1).max(64);

/** A client's countdown can reach zero a hair before ours does. */
const CLOCK_SLACK_MS = 400;

/**
 * Revalidate every surface a game mutation is visible on.
 *
 * The `/game` route matters most and was missing: it is the page players are
 * actually looking at mid-match. Without it the action's own response carried
 * no fresh data for that route, so each board had to fire a `router.refresh()`
 * as well — a **second** full render, four-plus queries, for every single
 * move. At a bot's pace that is several redundant renders a second, which is
 * enough to exhaust the local dev pool (P1017).
 */
function refreshGame(lobbyId: string) {
  revalidatePath(`/lobby/${lobbyId}/game`);
  revalidatePath(`/lobby/${lobbyId}`);
  revalidatePath("/dashboard");
}

type TransitionContext = {
  gameModule: ErasedGameModule;
  state: unknown;
  /** The impurity a module is allowed (ADR-0005 Amendment 1). */
  ctx: MoveContext;
  lobby: {
    id: string;
    hostId: string;
    members: Array<Attendance & { id: string }>;
  };
  /** They did something: whatever they missed before is forgiven. */
  touched: (memberId: string) => void;
  /** Their turn ran out (ADR-0007). */
  missed: (memberIds: string[]) => void;
};

/**
 * The server is the only place a module's randomness and clock come from.
 * Stamped once per transition so every rule inside one move agrees on "now",
 * and so a retry can never see a different time mid-way.
 */
function moveContext(): MoveContext {
  return { random: Math.random, now: Date.now() };
}

/**
 * Load the lobby + active session under the lobby lock, run one rules
 * transition, persist the outcome. On a finished round the session closes and
 * the next game starts counting down (`persistGameState`).
 * Everything game-related is server-authoritative (ADR-0003, ADR-0005) —
 * which game is being played is decided by the registry, not by this file.
 */
async function runTransition(
  lobbyId: string,
  transition: (ctx: TransitionContext) => Transition<unknown> | string
): Promise<GameActionResult> {
  const ctx = moveContext();
  const outcome = await db.$transaction(async (tx) => {
    await acquireTxLock(tx, lockKeys.lobby(lobbyId));

    // User details ride along so a finished game can freeze its lineup into
    // the win record.
    const lobby = await findTable(tx, lobbyId);
    if (!lobby || lobby.status !== "IN_GAME") {
      return "No game at this lobby right now";
    }
    const marks = { touched: [] as string[], missed: [] as string[] };
    const loaded = await loadActiveSession(tx, lobbyId);
    if (!loaded) return "No game at this lobby right now";

    const result = transition({
      gameModule: loaded.gameModule,
      state: loaded.state,
      // Which seats belong to people (Amendment 2) — including anyone who's
      // away. That's what keeps a game's careful autopilot on their seat: a
      // full CPU would bid and spend with what is still theirs.
      ctx: { ...ctx, humans: lobby.members.filter(isPerson).map((m) => m.id) },
      lobby,
      touched: (memberId) => marks.touched.push(memberId),
      missed: (memberIds) => marks.missed.push(...memberIds),
    });
    if (typeof result === "string") return result;
    if (!result.ok) return result.error;

    const back = { missedTurns: 0, lastSeenAt: new Date(ctx.now) };
    if (marks.touched.length > 0) {
      await tx.lobbyMember.updateMany({ where: { id: { in: marks.touched } }, data: back });
    }
    if (marks.missed.length > 0) {
      await tx.lobbyMember.updateMany({
        where: { id: { in: marks.missed } },
        data: { missedTurns: { increment: 1 } },
      });
    }

    await persistGameState(tx, {
      lobbyId,
      session: loaded.session,
      gameModule: loaded.gameModule,
      state: result.state,
      // Whoever just moved is here, whatever their row said before this.
      members: lobby.members.map((m) => (marks.touched.includes(m.id) ? { ...m, ...back } : m)),
    });
    return null;
  });

  if (outcome) return { ok: false, error: outcome };
  await publishToLobby(lobbyId, { type: "game-changed" });
  refreshGame(lobbyId);
  return { ok: true };
}

/** The shape every "what's next" action shares: lock the table, change it, tell everyone. */
async function changeTable(
  rawLobbyId: string,
  event: LobbyEvent,
  change: (
    tx: Prisma.TransactionClient,
    lobby: TableLobby,
    user: { id: string }
  ) => Promise<string | null>
): Promise<GameActionResult> {
  const user = await getOnboardedUser();
  const parsed = idSchema.safeParse(rawLobbyId);
  if (!parsed.success) return { ok: false, error: "Invalid lobby" };
  const lobbyId = parsed.data;

  const error = await db.$transaction(async (tx) => {
    await acquireTxLock(tx, lockKeys.lobby(lobbyId));
    const lobby = await findTable(tx, lobbyId);
    if (!lobby?.members.some((m) => m.userId === user.id)) {
      return "You're not at this table";
    }
    return change(tx, lobby, user);
  });
  if (error) return { ok: false, error };
  await publishToLobby(lobbyId, event);
  refreshGame(lobbyId);
  return { ok: true };
}

/**
 * Pick what the table plays next. Everyone present sees a countdown, and then
 * it starts; nobody has to say they're ready (ADR-0007). Somebody on their own
 * starts straight away.
 */
export async function pickGame(rawLobbyId: string, rawGameId: string): Promise<GameActionResult> {
  const gameId = idSchema.safeParse(rawGameId);
  if (!gameId.success || !getGame(gameId.data)?.available) {
    return { ok: false, error: "That game isn't on the shelf yet" };
  }
  return changeTable(rawLobbyId, { type: "next-changed" }, async (tx, lobby, user) => {
    if (!canChoose(lobby, user.id, Date.now())) return "The host picks the game";
    if (lobby.status === "IN_GAME") return "There's a game on already";
    return queueGame(tx, lobby, gameId.data);
  });
}

/** Call off the countdown. */
export async function cancelNextGame(rawLobbyId: string): Promise<GameActionResult> {
  return changeTable(rawLobbyId, { type: "next-changed" }, async (tx, lobby, user) => {
    if (!canChoose(lobby, user.id, Date.now())) return "Only the host can stop it";
    await tx.lobby.update({
      where: { id: lobby.id },
      data: { nextGameType: null, startsAt: null },
    });
    return null;
  });
}

/**
 * The countdown reached zero. There's no server clock here, so every client at
 * the table calls this; the lock lets one of them deal, and the rest find it
 * done. The server checks the time itself.
 */
export async function beginNextGame(rawLobbyId: string): Promise<GameActionResult> {
  return changeTable(rawLobbyId, { type: "game-changed" }, async (tx, lobby) => {
    if (lobby.status === "IN_GAME") return null;
    if (!lobby.nextGameType || !lobby.startsAt) return "Nothing's about to start";
    if (Date.now() < lobby.startsAt.getTime() - CLOCK_SLACK_MS) return "Not quite yet";
    const error = await dealTable(tx, lobby, lobby.nextGameType);
    if (!error) return null;
    // It can't start as things stand. Clear it, or every client asks forever.
    await tx.lobby.update({
      where: { id: lobby.id },
      data: { nextGameType: null, startsAt: null },
    });
    return null;
  });
}

/** Miss the next game, or change your mind. */
export async function setSitOut(rawLobbyId: string, rawSitOut: boolean): Promise<GameActionResult> {
  return changeTable(rawLobbyId, { type: "attendance-changed" }, async (tx, lobby, user) => {
    await tx.lobbyMember.updateMany({
      where: { lobbyId: lobby.id, userId: user.id },
      data: { sitOut: rawSitOut === true, lastSeenAt: new Date() },
    });
    return null;
  });
}

/** Watching, and there's a CPU playing? Take over its hand. */
export async function takeCpuSeat(rawLobbyId: string): Promise<GameActionResult> {
  return changeTable(rawLobbyId, { type: "game-changed" }, (tx, lobby, user) =>
    takeCpuHand(tx, lobby, user.id)
  );
}

/** "I'm back": stop playing for me. */
export async function comeBack(rawLobbyId: string): Promise<GameActionResult> {
  const user = await getOnboardedUser();
  const parsed = idSchema.safeParse(rawLobbyId);
  if (!parsed.success) return { ok: false, error: "Invalid lobby" };
  const { seated } = await markHere(parsed.data, user.id, { touched: true });
  if (!seated) return { ok: false, error: "You're not at this table" };
  refreshGame(parsed.data);
  return { ok: true };
}

/**
 * Make a move in the running game. The move's shape is the game's business:
 * the module zod-parses it before anything touches state, and validates
 * turn and ownership itself.
 */
export async function submitMove(
  rawLobbyId: string,
  rawMove: unknown
): Promise<GameActionResult> {
  const user = await getOnboardedUser();
  const lobbyId = idSchema.safeParse(rawLobbyId);
  if (!lobbyId.success) return { ok: false, error: "Invalid lobby" };

  return runTransition(lobbyId.data, ({ gameModule, state, ctx, lobby, touched }) => {
    const me = lobby.members.find((m) => m.userId === user.id);
    if (!me) return "You're not seated here";
    const move = gameModule.parseMove(rawMove);
    if (!move.ok) return move.error;
    touched(me.id);
    return gameModule.apply(state, me.id, move.move, ctx);
  });
}

/**
 * Quit the running game: eliminated from this hand, but still seated in
 * the lobby. Remaining humans play on; if none remain, the session ends
 * as abandoned (no winner recorded).
 */
export async function quitGame(rawLobbyId: string): Promise<GameActionResult> {
  const user = await getOnboardedUser();
  const parsed = idSchema.safeParse(rawLobbyId);
  if (!parsed.success) return { ok: false, error: "Invalid lobby" };

  return runTransition(parsed.data, ({ gameModule, state, ctx, lobby }) => {
    const me = lobby.members.find((m) => m.userId === user.id);
    if (!me) return "You're not seated here";
    return gameModule.quit(state, me.id, ctx);
  });
}

/**
 * Play one move for the seat on the clock, when that seat isn't going to play
 * it themselves — a CPU, someone who's away, or a person whose turn clock has
 * expired.
 *
 * Any seated member's client may call this on a timer; the lobby lock plus the
 * whose-turn check make duplicate calls harmless. It refuses once every person
 * in the game is away: the table pauses rather than playing on by itself.
 */
export async function advanceBot(rawLobbyId: string): Promise<GameActionResult> {
  const user = await getOnboardedUser();
  const parsed = idSchema.safeParse(rawLobbyId);
  if (!parsed.success) return { ok: false, error: "Invalid lobby" };

  return runTransition(parsed.data, ({ gameModule, state, ctx, lobby, missed }) => {
    const me = lobby.members.find((m) => m.userId === user.id);
    if (!me) return "You're not seated here";

    const seatId = gameModule.currentMemberId(state);
    if (!seatId) return "Nobody is on the clock";

    const stillIn = new Set(
      gameModule
        .standings(state)
        .filter((s) => !s.eliminated)
        .map((s) => s.memberId)
    );
    const people = lobby.members.filter((m) => stillIn.has(m.id) && isPerson(m));
    if (people.every((m) => isAway(m, ctx.now))) return "Everyone's away";

    // A CPU seat, or one whose person is away, is always fair game. Anyone else
    // is only played for once their own clock has run out — checked against the
    // server's clock inside the module, so a fast client can't jump the gun.
    const expired = gameModule.turnExpired(state, ctx.now);
    const person = people.find((m) => m.id === seatId);
    if (person && !isAway(person, ctx.now) && !expired) return "It's a player's turn";

    if (expired) {
      const late = new Set(gameModule.waitingOn(state));
      missed(people.filter((m) => late.has(m.id)).map((m) => m.id));
    }

    const move = gameModule.botMove(state, seatId, ctx);
    if (move === null) return "Nothing for the CPU to do";
    return gameModule.apply(state, seatId, move, ctx);
  });
}

/** Chat scoped to the running game — wiped when the game ends. */
export async function sendGameChat(
  rawLobbyId: string,
  rawText: string
): Promise<GameActionResult> {
  const user = await getOnboardedUser();
  if (!rateLimit(`chat:${user.id}`, RATE.chat.limit, RATE.chat.windowMs)) {
    return { ok: false, error: "Slow down — the table can't keep up" };
  }
  const lobbyId = idSchema.safeParse(rawLobbyId);
  const text = z.string().trim().min(1).max(300).safeParse(rawText);
  if (!lobbyId.success || !text.success) {
    return { ok: false, error: "Say something sayable" };
  }

  const lobby = await db.lobby.findUnique({
    where: { id: lobbyId.data },
    include: { members: true },
  });
  if (!lobby || lobby.status !== "IN_GAME") {
    return { ok: false, error: "No game at this lobby right now" };
  }
  if (!lobby.members.some((m) => m.userId === user.id)) {
    return { ok: false, error: "You're not seated here" };
  }
  if (!mayChat(user, lobby)) return { ok: false, error: GUEST_CHAT_ERROR };
  const session = await db.gameSession.findFirst({
    where: { lobbyId: lobby.id, endedAt: null },
    orderBy: { startedAt: "desc" },
  });
  if (!session) return { ok: false, error: "No game at this lobby right now" };

  const message = await db.lobbyMessage.create({
    data: {
      lobbyId: lobby.id,
      userId: user.id,
      sessionId: session.id,
      text: text.data,
    },
  });
  await publishToLobby(lobby.id, {
    type: "chat-message",
    id: message.id,
    username: user.username!,
    avatarId: user.avatarId,
    text: text.data,
    sentAt: message.createdAt.toISOString(),
    scope: "game",
  });
  return { ok: true };
}
