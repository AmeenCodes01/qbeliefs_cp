/**
 * GET /api/auth/me
 *
 * Returns the current authenticated user or 401.
 * Used by client code to check auth state.
 */

import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: { code: "UNAUTHENTICATED", message: "Not signed in" } }, { status: 401 });
  }
  return NextResponse.json({ user });
}
