/**
 * Session management.
 *
 * Sessions are server-side: a random token in a cookie, mapped to a
 * row in the `sessions` table. The cookie itself contains only the
 * token — no user data, no JWT, no signing required because the token
 * is opaque and only meaningful when looked up server-side.
 *
 * Layer 4: each session also has a CSRF token, exposed via a separate
 * non-httpOnly cookie so client JS can include it as a header on
 * state-changing requests. The session cookie itself stays httpOnly.
 */

import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { eq, lt, and } from "drizzle-orm";
import { db } from "./db/client";
import { sessions, users } from "@/db/schema";

const COOKIE_NAME = "qb_cms_session";
const CSRF_COOKIE_NAME = "qb_cms_csrf";
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const TOKEN_BYTES = 32;
const CSRF_BYTES = 32;

export type AuthenticatedUser = {
  id: number;
  email: string;
  displayName: string;
  role: "admin" | "composer" | "scholar" | "senior_scholar";
  mustChangePassword: boolean;
  csrfToken: string;
};

function generateToken(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

/**
 * Generate a fresh session token + CSRF token, store both, set cookies.
 */
export async function createSession(userId: number, opts: {
  ipAddress?: string;
  userAgent?: string;
}): Promise<{ sessionToken: string; csrfToken: string }> {
  const sessionToken = generateToken(TOKEN_BYTES);  // 64 hex chars
  const csrfToken = generateToken(CSRF_BYTES);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DURATION_MS);

  await db.insert(sessions).values({
    id: sessionToken,
    userId,
    createdAt: now,
    expiresAt,
    lastSeenAt: now,
    ipAddress: opts.ipAddress?.slice(0, 45),
    userAgent: opts.userAgent?.slice(0, 255),
    csrfToken,
  });

  // Session cookie — HTTPOnly, used for auth
  cookies().set(COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  // CSRF cookie — NOT HTTPOnly so client JS can read it.
  // SameSite=lax + Secure are the real CSRF defences; this cookie just
  // carries the token client-side so it can be put in a header.
  cookies().set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  return { sessionToken, csrfToken };
}

/**
 * Read the current session from cookies, look it up in DB,
 * return the authenticated user or null.
 *
 * Updates `last_seen_at` on the session row as a side effect.
 *
 * For sessions created BEFORE the Layer 4 deploy (no csrf_token), this
 * function backfills one on read. Existing logged-in users stay signed
 * in; the next page load gives them a CSRF token automatically.
 */
export async function getSessionUser(): Promise<AuthenticatedUser | null> {
  const token = cookies().get(COOKIE_NAME)?.value;
  if (!token) return null;

  const rows = await db
    .select({
      sessionExpires: sessions.expiresAt,
      sessionCsrf: sessions.csrfToken,
      userId: users.id,
      userEmail: users.email,
      userDisplayName: users.displayName,
      userRole: users.role,
      userActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, token))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];

  // Expired?
  if (row.sessionExpires < new Date()) {
    db.delete(sessions).where(eq(sessions.id, token)).catch(() => {});
    return null;
  }

  if (!row.userActive) return null;

  // Backfill CSRF for pre-Layer-4 sessions, OR set cookie if missing
  let csrfToken = row.sessionCsrf;
  if (!csrfToken) {
    csrfToken = generateToken(CSRF_BYTES);
    db.update(sessions).set({ csrfToken }).where(eq(sessions.id, token)).catch(() => {});
  }
  // Always ensure the CSRF cookie is set client-side so SPA forms have it.
  // (Browser will overwrite same-name cookies; cheap.)
  try {
    const existing = cookies().get(CSRF_COOKIE_NAME)?.value;
    if (existing !== csrfToken) {
      cookies().set(CSRF_COOKIE_NAME, csrfToken, {
        httpOnly: false,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        expires: row.sessionExpires,
      });
    }
  } catch {
    // cookies().set inside a server component sometimes throws; ignore — client
    // will get the cookie on the next interactive request.
  }

  // Update last-seen (don't block on it)
  db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, token)).catch(() => {});

  return {
    id: row.userId,
    email: row.userEmail,
    displayName: row.userDisplayName,
    role: row.userRole,
    mustChangePassword: !!row.mustChangePassword,
    csrfToken,
  };
}

/**
 * Validate the CSRF token from a request.
 *
 * Expects the X-CSRF-Token header to match the session's csrf_token.
 *
 * Returns true if valid, false otherwise. Callers should reject the
 * request (403) if this returns false.
 *
 * GET/HEAD/OPTIONS are NOT validated (they should be side-effect free
 * anyway).
 */
export async function validateCsrf(req: { headers: { get(name: string): string | null } }): Promise<boolean> {
  const headerToken = req.headers.get("x-csrf-token");
  if (!headerToken) return false;

  const sessionTokenFromCookie = cookies().get(COOKIE_NAME)?.value;
  if (!sessionTokenFromCookie) return false;

  const rows = await db
    .select({ csrfToken: sessions.csrfToken })
    .from(sessions)
    .where(eq(sessions.id, sessionTokenFromCookie))
    .limit(1);

  if (rows.length === 0) return false;
  const stored = rows[0].csrfToken;
  if (!stored) return false;

  // Constant-time comparison
  return constantTimeEqual(stored, headerToken);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Destroy the current session and clear cookies.
 */
export async function destroySession(): Promise<void> {
  const token = cookies().get(COOKIE_NAME)?.value;
  if (token) {
    await db.delete(sessions).where(eq(sessions.id, token));
  }
  cookies().delete(COOKIE_NAME);
  cookies().delete(CSRF_COOKIE_NAME);
}

export async function cleanupExpiredSessions(): Promise<number> {
  const result = await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  return (result as any).affectedRows ?? 0;
}
