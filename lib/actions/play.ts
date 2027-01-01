"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { FIRST_GAME_ID, getGame } from "@/lib/game/catalog";
import { shuffleGuest } from "@/lib/guest";
import { acquireTxLock, lockKeys } from "@/lib/locks";
import { openTable, tableNameFor } from "@/lib/open-table";
import { isPerson } from "@/lib/presence-rules";
import { RATE, rateLimit } from "@/lib/rate-limit";
import { publishToLobby } from "@/lib/realtime/server";
import { canChoose } from "@/lib/roster-rules";
import { dealTable, findTable, queueGame } from "@/lib/tables";
import { ensurePlayer, getOnboardedUser } from "@/lib/user";

/**
 * **Play**: from nothing to a running game in one tap (ADR-0007).
 *
 * A visitor becomes a guest, gets a table of their own, and is dealt in with
 * CPUs. Somebody already at a table goes back to it. With other people there,
 * a host tapping a game is picking it, countdown and all; anyone else tapping
 * one just goes back, because it isn't their call.
 */
export async function playNow(formData: FormData): Promise<void> {
  const user = await ensurePlayer();
  if (!user) redirect("/?error=busy");
  if (!rateLimit(`create-lobby:${user.id}`, RATE.createLobby.limit, RATE.createLobby.windowMs)) {
    redirect("/?error=busy");
  }

  const asked = formData.get("game");
  const choices = [typeof asked === "string" ? asked : null, user.lastGameType, FIRST_GAME_ID];
  const gameId = choices.find((id) => id && getGame(id)?.available) ?? FIRST_GAME_ID;

  const table = await openTable(user, { name: tableNameFor(user) });
  if (!table) redirect("/?error=busy");

  // "dealt" went straight into a game; "queued" left a countdown for the group.
  const outcome = await db.$transaction(async (tx): Promise<"dealt" | "queued" | null> => {
    await acquireTxLock(tx, lockKeys.lobby(table.id));
    let lobby = await findTable(tx, table.id);
    const mine = lobby?.members.find((m) => m.userId === user.id);
    if (!lobby || !mine || lobby.status === "CLOSED") return null;

    // They're plainly here — they just tapped Play.
    const here = { lastSeenAt: new Date(), sitOut: false };
    await tx.lobbyMember.update({ where: { id: mine.id }, data: here });
    lobby = {
      ...lobby,
      members: lobby.members.map((m) => (m.id === mine.id ? { ...m, ...here } : m)),
    };

    if (lobby.members.some((m) => isPerson(m) && m.id !== mine.id)) {
      // With other people, this is the host picking — or just a way back.
      const picking =
        lobby.status === "OPEN" && asked !== null && canChoose(lobby, user.id, Date.now());
      if (!picking || (await queueGame(tx, lobby, gameId))) return null;
      return "queued";
    }

    if (lobby.status === "IN_GAME") {
      // On their own with a game half played. Tapping that game again means
      // "carry on"; tapping a different one means they're done with it.
      if (lobby.gameType === gameId) return null;
      await tx.gameSession.updateMany({
        where: { lobbyId: lobby.id, endedAt: null },
        data: { endedAt: new Date() },
      });
      lobby = { ...lobby, status: "OPEN" };
    }
    return (await dealTable(tx, lobby, gameId)) === null ? "dealt" : null;
  });
  if (outcome) {
    await publishToLobby(table.id, {
      type: outcome === "dealt" ? "game-changed" : "next-changed",
    });
  }

  revalidatePath("/dashboard");
  revalidatePath(`/lobby/${table.id}`);
  // The lobby page sends anyone with a game on straight into it.
  redirect(outcome === "dealt" ? `/lobby/${table.id}/game` : `/lobby/${table.id}`);
}

/**
 * Turn this screen into a table for phones to join (ADR-0007). The screen
 * holds no seat and sees no hands; whoever sits down first is the host.
 */
export async function openTvTable(): Promise<void> {
  const user = await ensurePlayer();
  if (!user) redirect("/tv?error=busy");
  if (!rateLimit(`create-lobby:${user.id}`, RATE.createLobby.limit, RATE.createLobby.windowMs)) {
    redirect("/tv?error=busy");
  }
  const table = await openTable(user, { name: "The big table", seated: false });
  redirect(table ? `/tv/${table.code}` : "/tv?error=busy");
}

/** Guests don't type a name, they shuffle one (ADR-0007). */
export async function shuffleName(): Promise<void> {
  const user = await getOnboardedUser();
  if (!user.isGuest) return;
  if (!rateLimit(`shuffle:${user.id}`, RATE.usernameCheck.limit, RATE.usernameCheck.windowMs)) {
    return;
  }
  await shuffleGuest(user);
  revalidatePath("/", "layout");
}
