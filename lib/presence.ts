import "server-only";
import { db } from "@/lib/db";
import { loadActiveSession, persistGameState } from "@/lib/game/session";
import { acquireTxLock, lockKeys } from "@/lib/locks";
import { isAway } from "@/lib/presence-rules";
import { publishToLobby } from "@/lib/realtime/server";
import { findTable } from "@/lib/tables";

/**
 * Note that somebody's page is open at this table (ADR-0007).
 *
 * `touched` means they did something, not just that a page is open, so it also
 * forgives turns they let run out. Returns whether they were away until now.
 */
export async function markHere(
  lobbyId: string,
  userId: string,
  opts: { touched: boolean }
): Promise<{ seated: boolean; wasAway: boolean }> {
  const member = await db.lobbyMember.findFirst({
    where: { lobbyId, userId },
    select: { id: true, isBot: true, userId: true, lastSeenAt: true, missedTurns: true },
  });
  if (!member) return { seated: false, wasAway: false };

  const now = Date.now();
  const before = isAway(member, now);
  const data = {
    lastSeenAt: new Date(now),
    ...(opts.touched && { missedTurns: 0 }),
  };
  const stillAway = isAway({ ...member, ...data }, now);
  await db.lobbyMember.update({ where: { id: member.id }, data });
  if (!before || stillAway) return { seated: true, wasAway: false };

  await wakeTable(lobbyId, now);
  await publishToLobby(lobbyId, { type: "attendance-changed" });
  return { seated: true, wasAway: true };
}

/**
 * Somebody is back. If the table had paused for want of anyone to play, the
 * clock ran out long ago; give whoever is up a fresh turn instead of ending
 * one they never saw.
 */
async function wakeTable(lobbyId: string, now: number): Promise<void> {
  await db.$transaction(async (tx) => {
    await acquireTxLock(tx, lockKeys.lobby(lobbyId));
    const lobby = await findTable(tx, lobbyId);
    if (lobby?.status !== "IN_GAME") return;
    const loaded = await loadActiveSession(tx, lobbyId);
    if (!loaded || !loaded.gameModule.turnExpired(loaded.state, now)) return;
    await persistGameState(tx, {
      lobbyId,
      session: loaded.session,
      gameModule: loaded.gameModule,
      state: loaded.gameModule.restartClock(loaded.state, now),
      members: lobby.members,
    });
  });
}
