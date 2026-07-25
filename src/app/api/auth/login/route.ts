/**
 * POST /api/auth/login
 *
 * Body: { email, password }
 * Success:
 *   200 + session cookie set
 *   Response includes { user, mustChangePassword } — client redirects to
 *   /change-password if mustChangePassword === true
 * Failure: 401 (no leak which of email/password was wrong)
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db/client";
import { users } from "@/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/session";

const Schema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(255),
});

export async function POST(req: NextRequest) {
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

  const { email, password } = parsed.data;
  const normalised = email.trim().toLowerCase();

  const rows = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      isActive: users.isActive,
      displayName: users.displayName,
      role: users.role,
      email: users.email,
      mustChangePassword: users.mustChangePassword,
    })
    .from(users)
    .where(eq(users.email, normalised))
    .limit(1);

  // Constant-message error to avoid leaking which of email/password was wrong
  const failResponse = NextResponse.json(
    { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } },
    { status: 401 }
  );

  if (rows.length === 0) return failResponse;
  const user = rows[0];
  if (!user.isActive) return failResponse;
  if (!user.passwordHash) return failResponse;

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return failResponse;

  // Successful login — create session, update last_login_at
  await createSession(user.id, {
    ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined,
    userAgent: req.headers.get("user-agent") || undefined,
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

  // If the user must change their password, set a UX-layer cookie so
  // middleware can redirect them away from any other page. (Security is
  // enforced server-side by the change-password page reading the DB.)
  if (user.mustChangePassword) {
    cookies().set("qb_cms_mcp", "1", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      // Match session duration so the cookie outlives a refresh
      maxAge: 30 * 24 * 60 * 60,
    });
  } else {
    // Defensive: clear stale must-change cookie if it lingered
    cookies().delete("qb_cms_mcp");
  }

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
    },
    mustChangePassword: !!user.mustChangePassword,
  });
}
