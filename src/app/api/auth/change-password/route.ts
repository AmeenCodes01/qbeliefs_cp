/**
 * POST /api/auth/change-password
 *
 * Body: { currentPassword, newPassword }
 *
 * The user must be authenticated. Verifies currentPassword, hashes
 * newPassword, updates the row, clears must_change_password.
 *
 * Doesn't invalidate the session — they keep their current cookie
 * (since they just proved knowledge of the old password).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db/client";
import { users } from "@/db/schema";
import { verifyPassword, hashPassword } from "@/lib/auth/password";
import { getSessionUser, validateCsrf } from "@/lib/session";

const Schema = z.object({
  currentPassword: z.string().min(1).max(255),
  newPassword: z.string().min(8).max(255),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sign in required" } },
      { status: 401 }
    );
  }

  // CSRF check — even though the user supplies their current password
  // (which is itself a CSRF defence), the header check is cheap and
  // consistent with the rest of the API.
  if (!(await validateCsrf(req))) {
    return NextResponse.json(
      { error: { code: "CSRF_INVALID", message: "Missing or invalid CSRF token" } },
      { status: 403 }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_JSON", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION",
          message: "Invalid input",
          fields: parsed.error.flatten().fieldErrors,
        },
      },
      { status: 422 }
    );
  }

  // Look up current hash
  const rows = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);
  if (rows.length === 0 || !rows[0].passwordHash) {
    return NextResponse.json(
      { error: { code: "NO_PASSWORD", message: "No password set on account" } },
      { status: 400 }
    );
  }

  const ok = await verifyPassword(parsed.data.currentPassword, rows[0].passwordHash);
  if (!ok) {
    return NextResponse.json(
      { error: { code: "WRONG_CURRENT", message: "Current password is incorrect" } },
      { status: 401 }
    );
  }

  // Refuse to "change" to the same password
  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return NextResponse.json(
      {
        error: {
          code: "SAME_PASSWORD",
          message: "New password must differ from current",
        },
      },
      { status: 422 }
    );
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await db
    .update(users)
    .set({ passwordHash: newHash, mustChangePassword: false })
    .where(eq(users.id, user.id));

  // Clear the must-change-password UX cookie now that they've changed it
  cookies().delete("qb_cms_mcp");

  return NextResponse.json({ ok: true });
}
