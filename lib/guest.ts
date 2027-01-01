import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { cookies, headers } from "next/headers";
import { AVATAR_IDS } from "@/lib/avatars";
import { db } from "@/lib/db";
import type { User } from "@/lib/generated/prisma/client";
import { GUEST_COOKIE } from "@/lib/guest-cookie";
import { guestName } from "@/lib/guest-names";
import { RATE, rateLimit } from "@/lib/rate-limit";

// People who play without an account (ADR-0007). A guest is an ordinary User
// row, so every feature works for them, held by a random secret in a cookie
// that page scripts can't read. We keep only its hash.

const DAY_MS = 24 * 60 * 60 * 1000;
/** A guest nobody has used for this long is deleted. */
const GUEST_IDLE_MS = 90 * DAY_MS;
/** The longest browsers will keep a cookie. */
const COOKIE_SECONDS = 400 * 24 * 60 * 60;
/** `lastSeenAt` is for spotting idle guests, so it needn't be written often. */
const SEEN_EVERY_MS = 60 * 60 * 1000;

const random = () => randomInt(0, 2 ** 32) / 2 ** 32;

export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function readGuestTokenHash(): Promise<string | null> {
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  return token ? hashGuestToken(token) : null;
}

/** The guest this browser belongs to, or null. */
export async function findGuest(): Promise<User | null> {
  const guestTokenHash = await readGuestTokenHash();
  if (!guestTokenHash) return null;
  const guest = await db.user.findUnique({ where: { guestTokenHash } });
  if (!guest?.isGuest) return null;
  if (Date.now() - guest.lastSeenAt.getTime() > SEEN_EVERY_MS) {
    await db.user.update({ where: { id: guest.id }, data: { lastSeenAt: new Date() } });
  }
  return guest;
}

/** Who to count against a limit when there's no player yet. */
export async function callerAddress(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",")[0].trim() || "unknown";
}

/**
 * Make a guest and hand this browser its secret. Only callable from a server
 * action: cookies can't be set while rendering, which also means a crawler or
 * a link preview can never create one.
 */
export async function createGuest(): Promise<User | null> {
  const address = await callerAddress();
  if (!rateLimit(`guest:${address}`, RATE.guest.limit, RATE.guest.windowMs)) return null;

  await purgeIdleGuests();
  const token = randomBytes(32).toString("base64url");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const guest = await db.user.create({
        data: {
          ...guestName(random),
          isGuest: true,
          guestTokenHash: hashGuestToken(token),
          avatarId: AVATAR_IDS[randomInt(AVATAR_IDS.length)],
        },
      });
      (await cookies()).set(GUEST_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: COOKIE_SECONDS,
        path: "/",
      });
      return guest;
    } catch {
      // Somebody already has that handle — draw another.
    }
  }
  return null;
}

/** A different friendly name for the same guest. */
export async function shuffleGuest(guest: User): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await db.user.update({ where: { id: guest.id }, data: guestName(random) });
      return;
    } catch {
      // Handle taken — draw another.
    }
  }
}

/**
 * Delete a few guests who haven't been back in 90 days. There's no scheduler
 * here, so new guests sweep up after old ones. Best effort: a failure must
 * never stop somebody from playing.
 */
async function purgeIdleGuests(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - GUEST_IDLE_MS);
    const idle = await db.user.findMany({
      where: {
        isGuest: true,
        lastSeenAt: { lt: cutoff },
        // Not if other people are still using a table they opened.
        hostedLobbies: { none: { status: { not: "CLOSED" }, updatedAt: { gte: cutoff } } },
      },
      select: { id: true },
      take: 20,
    });
    if (idle.length === 0) return;
    const ids = idle.map((g) => g.id);
    await db.$transaction([
      // A lobby can't outlive its host's row, and theirs are long over.
      db.lobby.deleteMany({ where: { hostId: { in: ids } } }),
      db.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
  } catch (error) {
    console.error("Clearing idle guests failed:", error);
  }
}

/**
 * Fold a guest into an account they already had: wins, XP, chat and any seat
 * they're holding move over, once, and the guest is gone.
 */
export async function mergeGuest(guestTokenHash: string, account: User): Promise<void> {
  await db.$transaction(async (tx) => {
    const guest = await tx.user.findUnique({ where: { guestTokenHash } });
    if (!guest?.isGuest || guest.id === account.id) return;
    // Taking the hash is what makes this happen only once, however many
    // renders notice the cookie at the same moment: the second finds it gone.
    const claimed = await tx.user.updateMany({
      where: { id: guest.id, guestTokenHash },
      data: { guestTokenHash: null },
    });
    if (claimed.count === 0) return;

    await tx.gameWin.updateMany({ where: { userId: guest.id }, data: { userId: account.id } });
    await tx.lobbyMessage.updateMany({ where: { userId: guest.id }, data: { userId: account.id } });
    await tx.user.update({
      where: { id: account.id },
      data: {
        xp: { increment: guest.xp },
        gamesPlayed: { increment: guest.gamesPlayed },
      },
    });
    const seatedElsewhere = await tx.lobbyMember.findFirst({
      where: { userId: account.id, lobby: { status: { not: "CLOSED" } } },
    });
    if (!seatedElsewhere) {
      await tx.lobbyMember.updateMany({
        where: { userId: guest.id },
        data: { userId: account.id },
      });
    }
    await tx.lobby.updateMany({ where: { hostId: guest.id }, data: { hostId: account.id } });
    await tx.user.delete({ where: { id: guest.id } });
  });
}
