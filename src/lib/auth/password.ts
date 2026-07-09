/**
 * Password hashing using bcrypt.
 *
 * We use cost factor 12 — slow enough to resist offline brute-force
 * (~250ms per hash on modern hardware), fast enough to not block the
 * server on login. This is the OWASP-recommended minimum as of 2026.
 */

import bcrypt from "bcryptjs";

const COST_FACTOR = 12;

export async function hashPassword(plaintext: string): Promise<string> {
  if (plaintext.length < 8) {
    throw new Error("Password must be at least 8 characters");
  }
  return bcrypt.hash(plaintext, COST_FACTOR);
}

export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plaintext, hash);
}
