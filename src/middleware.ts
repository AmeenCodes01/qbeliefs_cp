/**
 * Next.js middleware.
 *
 * Runs on every request matching the matcher below.
 *
 * Job (Layer 2-patch): if the user has must_change_password set, redirect
 * to /change-password regardless of where they were trying to go. The
 * /change-password page + /api/auth/* endpoints + /login are exempt.
 *
 * Important: middleware can't read the DB (Next.js Edge runtime
 * limitation). So we don't authenticate here — we just look at the
 * presence of a session cookie + check a separate "muted" cookie that
 * the login route sets when it issues a forced-change session.
 *
 * Approach: the login route sets an additional cookie `qb_cms_mcp` (must
 * change password) for 30 days alongside the session cookie when the
 * user logged in with a temp password. Middleware sees that cookie and
 * redirects. The change-password POST clears the cookie.
 *
 * Why a separate cookie rather than reading session from DB:
 * - Edge runtime can't connect to MySQL
 * - We don't want to push session state lookup into every page
 *
 * Caveat: the cookie is set by the login response; if a user clears the
 * cookie manually they bypass middleware. BUT — the /change-password
 * page itself checks must_change_password from the DB and the
 * change-password API enforces it server-side. Middleware is the UX
 * layer; the DB+page is the security layer.
 */

import { NextResponse, type NextRequest } from "next/server";

const MCP_COOKIE = "qb_cms_mcp";

export function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // Exempt paths: login, change-password itself, all auth APIs, static, etc.
  const isExempt =
    pathname === "/login" ||
    pathname === "/change-password" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico";

  if (isExempt) return NextResponse.next();

  const mcpCookie = req.cookies.get(MCP_COOKIE)?.value;
  if (mcpCookie === "1") {
    const url = req.nextUrl.clone();
    url.pathname = "/change-password";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // All paths except API auth and Next.js internals — keep matcher
    // narrow so we don't slow down static asset serving.
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
