import "server-only";
import { db } from "@/lib/db";
import { LOBBY_LIMITS, randomLobbyCode } from "@/lib/lobby-rules";
import { acquireTxLock, lockKeys } from "@/lib/locks";

// Kept out of lib/actions on purpose: everything exported from a "use server"
// file can be called from a browser, and this trusts the user id it's given.

/** What a table is called when nobody names it. */
export function tableNameFor(user: { displayName: string | null; username: string | null }): string {
  const name = user.displayName?.trim() || user.username || "Somebody";
  return `${name.slice(0, 30)}'s table`;
}

/**
 * Open a table with this person at it, or return the one they're already at.
 * `seated: false` opens it for a TV: the screen gets no chair, and the first
 * person to sit down becomes the host (ADR-0007).
 */
export async function openTable(
  user: { id: string },
  settings: { name: string; visibility?: "PUBLIC" | "PRIVATE"; seated?: boolean }
): Promise<{ id: string; code: string } | null> {
  const seated = settings.seated ?? true;
  // Seat lock makes "one active table per user" atomic — two parallel
  // creates/joins would otherwise both pass the membership check.
  // Retries cover lobby-code collisions (unique constraint is the backstop).
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        await acquireTxLock(tx, lockKeys.seat(user.id));
        if (seated) {
          const existing = await tx.lobbyMember.findFirst({
            where: { userId: user.id, lobby: { status: { not: "CLOSED" } } },
            select: { lobby: { select: { id: true, code: true } } },
          });
          if (existing) return existing.lobby;
        }
        return tx.lobby.create({
          data: {
            code: randomLobbyCode(),
            name: settings.name,
            hostId: user.id,
            visibility: settings.visibility ?? "PRIVATE",
            maxPlayers: LOBBY_LIMITS.defaultPlayers,
            ...(seated && {
              members: { create: { userId: user.id, seat: 1, role: "HOST" } },
            }),
          },
          select: { id: true, code: true },
        });
      });
    } catch {
      // code collision — regenerate and retry
    }
  }
  return null;
}
