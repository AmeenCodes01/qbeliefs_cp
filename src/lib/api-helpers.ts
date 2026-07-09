/**
 * Shared helpers for API route handlers.
 * Keeps the routes themselves thin.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, validateCsrf, type AuthenticatedUser } from "./session";
import { AuthError } from "./authz";
import { ValidationError } from "./questions";

export interface ErrorPayload {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}

export function errorResponse(status: number, code: string, message: string, fields?: Record<string, string>): NextResponse {
  const body: ErrorPayload = { error: { code, message } };
  if (fields) body.error.fields = fields;
  return NextResponse.json(body, { status });
}

/**
 * Convert thrown error → appropriate HTTP response.
 * For predictable AuthError / ValidationError, maps cleanly.
 * For anything else, returns a generic 500 (with the message redacted in prod).
 */
export function exceptionToResponse(err: unknown): NextResponse {
  if (err instanceof AuthError) {
    return errorResponse(err.status, err.code, err.message);
  }
  if (err instanceof ValidationError) {
    return errorResponse(422, "VALIDATION", "Invalid input", err.fields);
  }
  console.error("[api] unhandled error:", err);
  const msg = process.env.NODE_ENV === "production"
    ? "Internal server error"
    : String((err as Error)?.message || err);
  return errorResponse(500, "INTERNAL", msg);
}

/**
 * Require an authenticated user. Returns the user or throws.
 * Callers should wrap their handler body in try/catch and use
 * exceptionToResponse() for the catch.
 */
export async function requireUser(): Promise<AuthenticatedUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new AuthError(401, "UNAUTHENTICATED", "Sign in required");
  }
  return user;
}

/**
 * For state-changing routes (POST/PATCH/DELETE), require both an
 * authenticated user AND a valid CSRF token in the X-CSRF-Token header.
 *
 * Use this in place of requireUser() for any route that modifies data.
 *
 * Throws AuthError(401) if not signed in, AuthError(403, CSRF_INVALID)
 * if CSRF check fails.
 */
export async function requireUserAndCsrf(req: NextRequest): Promise<AuthenticatedUser> {
  const user = await requireUser();
  const ok = await validateCsrf(req);
  if (!ok) {
    throw new AuthError(403, "CSRF_INVALID", "Missing or invalid CSRF token");
  }
  return user;
}
