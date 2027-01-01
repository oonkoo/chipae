import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@kinde-oss/kinde-auth-nextjs/middleware";
import { GUEST_COOKIE } from "@/lib/guest-cookie";
import { hasKindeCookie } from "@/lib/kinde-cookies";

// Optimistic gate only (Next 16 proxy). Real enforcement lives in lib/user.ts,
// which every page and server action calls — never trust this alone.
export default function proxy(request: NextRequest) {
  // Invite links from before the join page moved out from behind sign-in.
  const oldInvite = request.nextUrl.pathname.match(/^\/lobby\/join\/([^/]+)$/);
  if (oldInvite) {
    return NextResponse.redirect(new URL(`/join/${oldInvite[1]}`, request.url));
  }
  // Accounts go through Kinde, which also refreshes their tokens here.
  if (hasKindeCookie(request.cookies.getAll().map((c) => c.name))) {
    return withAuth(request, { isReturnToCurrentPage: true });
  }
  if (request.cookies.has(GUEST_COOKIE)) return NextResponse.next();
  // Nobody we know. The front door lets them play in one tap (ADR-0007).
  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/onboarding/:path*",
    "/friends/:path*",
    "/lobbies/:path*",
    "/lobby/:path*",
    "/player/:path*",
    "/settings/:path*",
  ],
};
