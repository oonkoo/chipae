import "server-only";
import { cookies } from "next/headers";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { hasKindeCookie } from "@/lib/kinde-cookies";

/**
 * The Kinde account behind this request, or null — for a guest, a visitor, or
 * when the check itself fails. It can fail outright (JWKS fetch trouble), and
 * somebody arriving at the front door should then be treated as signed out
 * rather than served a 500.
 *
 * The proxy gate is optimistic only — every protected read and write goes
 * through lib/user.ts, which calls this.
 */
export async function getKindeUser() {
  const names = (await cookies()).getAll().map((c) => c.name);
  // Guests never touch Kinde at all: no network, nothing to go wrong.
  if (!hasKindeCookie(names)) return null;
  try {
    const { getUser, isAuthenticated } = getKindeServerSession();
    if (!(await isAuthenticated())) return null;
    const user = await getUser();
    return user?.id ? user : null;
  } catch (error) {
    console.error("Kinde session check failed:", error);
    return null;
  }
}
