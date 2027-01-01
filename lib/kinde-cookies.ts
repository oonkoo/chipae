// Shared by `proxy.ts` and lib/auth.ts, so it imports nothing.

/** Kinde splits long tokens across numbered cookies, hence the prefix match. */
const KINDE_SESSION_COOKIES = ["access_token", "id_token", "refresh_token"];

/** Might this browser have an account session? (Not proof that it's valid.) */
export function hasKindeCookie(names: string[]): boolean {
  return names.some((name) => KINDE_SESSION_COOKIES.some((k) => name.startsWith(k)));
}
