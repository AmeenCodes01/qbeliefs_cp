#!/usr/bin/env node
/**
 * Admin password reset.
 *
 * Resets a user's password to the shared temporary password
 * ("changeme2026") AND sets the must_change_password flag, so they're
 * forced to pick a new one on their next sign-in.
 *
 * Usage:
 *   node scripts/reset-password.js email@address
 *
 * Use this when a user has forgotten their password — WhatsApp them
 * the temp password and they'll set a fresh one on first login.
 */

const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
require("dotenv").config();

const TEMP_PASSWORD = "changeme2026";
const BCRYPT_COST = 12;

async function main() {
  const email = process.argv[2];
  if (!email) {
    console.error("Usage: node scripts/reset-password.js EMAIL_ADDRESS");
    process.exit(1);
  }
  const normalised = email.trim().toLowerCase();

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
  });

  const [rows] = await conn.execute(
    "SELECT id, display_name, is_active FROM users WHERE email = ? LIMIT 1",
    [normalised]
  );
  if (rows.length === 0) {
    console.error(`No user found for ${normalised}`);
    await conn.end();
    process.exit(1);
  }
  const user = rows[0];
  if (!user.is_active) {
    console.error(`User ${normalised} is deactivated. Reactivate first via DB before reset.`);
    await conn.end();
    process.exit(1);
  }

  const hash = await bcrypt.hash(TEMP_PASSWORD, BCRYPT_COST);
  await conn.execute(
    "UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE id = ?",
    [hash, user.id]
  );

  // Also kill any active sessions for this user so they re-login
  const [sessResult] = await conn.execute("DELETE FROM sessions WHERE user_id = ?", [user.id]);

  await conn.end();

  console.log(`\nPassword reset for ${user.display_name} (${normalised}).`);
  console.log(`Temporary password: ${TEMP_PASSWORD}`);
  console.log(`Sessions invalidated: ${sessResult.affectedRows}`);
  console.log(`\nForward via WhatsApp:`);
  console.log(`  URL:      ${(process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "")}/login`);
  console.log(`  Password: ${TEMP_PASSWORD}`);
  console.log(`They will be required to set a new password on sign-in.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
