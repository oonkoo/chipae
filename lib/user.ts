import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getKindeUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { User } from "@/lib/generated/prisma/client";
import { createGuest, findGuest, mergeGuest, readGuestTokenHash } from "@/lib/guest";

type KindeUser = NonNullable<Awaited<ReturnType<typeof getKindeUser>>>;

/**
 * The local row for a signed-in account, kept in step with Kinde.
 *
 * Two things can happen to a guest here (ADR-0007). Signing **up** turns the
 * guest's own row into the account, so their id, seat, wins and XP simply stay
 * put; clearing the username sends them through onboarding to choose one.
 * Signing **in** to an account they already had folds the guest into it.
 */
async function accountFor(kindeUser: KindeUser): Promise<User> {
  const email = kindeUser.email ?? undefined;
  const guestTokenHash = await readGuestTokenHash();

  if (guestTokenHash) {
    const account = await db.user.findUnique({ where: { kindeId: kindeUser.id } });
    try {
      if (account) {
        await mergeGuest(guestTokenHash, account);
      } else {
        await db.user.updateMany({
          where: { guestTokenHash, isGuest: true },
          data: {
            kindeId: kindeUser.id,
            email: email ?? `${kindeUser.id}@placeholder.chipae`,
            isGuest: false,
            guestTokenHash: null,
            username: null,
          },
        });
      }
    } catch (error) {
      // Never lock somebody out of their account over their guest's history.
      console.error("Bringing a guest's progress across failed:", error);
    }
  }

  const name =
    [kindeUser.given_name, kindeUser.family_name].filter(Boolean).join(" ") || null;
  return db.user.upsert({
    where: { kindeId: kindeUser.id },
    create: {
      kindeId: kindeUser.id,
      email: email ?? `${kindeUser.id}@placeholder.chipae`,
      displayName: name,
    },
    update: { email, lastSeenAt: new Date() },
  });
}

/**
 * Whoever this browser is — an account or a guest — or null for a visitor.
 * Cached per render, because the shell and the page inside it both ask.
 */
export const getOptionalUser = cache(async (): Promise<User | null> => {
  const kindeUser = await getKindeUser();
  return kindeUser ? accountFor(kindeUser) : findGuest();
});

/**
 * Authoritative "who is calling" for pages and server actions. A visitor goes
 * to the front door, where one tap makes them a guest — not to a login form.
 */
export async function getCurrentUser(): Promise<User> {
  return (await getOptionalUser()) ?? redirect("/");
}

/**
 * Same as getCurrentUser, but additionally requires a name to be known by.
 * Guests are born with one; a new account picks one during onboarding.
 */
export async function getOnboardedUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user.username) redirect("/onboarding");
  return user;
}

/**
 * Somebody to play as, making a guest if this is a visitor. Server actions
 * only. Null when too many guests are being made from one place.
 */
export async function ensurePlayer(): Promise<User | null> {
  const user = await getOptionalUser();
  if (user && !user.username) redirect("/onboarding");
  return user ?? createGuest();
}
