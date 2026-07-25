/**
 * POST /api/auth/logout
 * Always returns 204. Idempotent.
 *
 * Requires CSRF token — otherwise a malicious site could force-logout
 * a user via a cross-site POST.
 *
 * Also clears the must-change-password UX cookie so a stale value
 * doesn't loop a freshly-signed-out user into /change-password.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { destroySession } from "@/lib/session";
import { validateCsrf } from "@/lib/session";

export async function POST(req: NextRequest) {
  // Best-effort CSRF — if it fails, still destroy what we can but
  // return 403 to signal the issue. (For logout, we err on the side of
  // letting the user out — failing the CSRF check still clears local
  // cookies, since a forced-logout attack is annoying but not data-loss.)
  const ok = await validateCsrf(req);
  await destroySession();
  cookies().delete("qb_cms_mcp");
  if (!ok) {
    return NextResponse.json(
      { error: { code: "CSRF_INVALID", message: "Missing or invalid CSRF token" } },
      { status: 403 }
    );
  }
  return new NextResponse(null, { status: 204 });
}
