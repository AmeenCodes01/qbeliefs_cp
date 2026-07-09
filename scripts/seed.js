#!/usr/bin/env node
/**
 * Seed script — first-time setup.
 *
 * Creates:
 *   - 2 admin users (Muhammad, Muhammad Ameen)
 *   - 1 junior scholar (Muhammad Ahmad)
 *   - 1 senior_scholar (Asma Asghar) with cross-project role
 *   - 1 project (quranicbeliefs)
 *
 * All users start with a shared temporary password ("changeme2026") and
 * are forced to change it on first login. Admin forwards the URL +
 * temporary password via WhatsApp.
 *
 * No email sending — keeps the script simple and avoids CloudLinux
 * memory limits when undici/HTTPS loads. If email notifications are
 * ever needed later, they're added as a separate layer.
 *
 * Idempotent. Safe to re-run.
 *
 * Usage:
 *   node scripts/seed.js
 *
 * To reset a user's password back to the temp + force-change:
 *   node scripts/reset-password.js email@address
 */

const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
require("dotenv").config();

// =========================================================
// Configuration — the four initial users
// =========================================================
const INITIAL_USERS = [
  { email: "masaqib@hotmail.com",          displayName: "Muhammad",       role: "admin" },
  { email: "masaqib5@gmail.com",           displayName: "Muhammad Ameen", role: "admin" },
  { email: "muhammad.ahmadpk99@gmail.com", displayName: "Muhammad Ahmad", role: "scholar" },
  { email: "asmaasghar574@gmail.com",      displayName: "Asma Asghar",    role: "senior_scholar" },
];

const INITIAL_PROJECT = {
  slug: "quranicbeliefs",
  nameEn: "QuranicBeliefs",
  nameUr: "قرآنی عقائد",
  primaryLang: "ur",
};

// Shared temporary password. Users are forced to change on first login.
const TEMP_PASSWORD = "changeme2026";
const BCRYPT_COST = 12;

// =========================================================

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
  });

  const appUrl = (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "");

  const tempHash = await bcrypt.hash(TEMP_PASSWORD, BCRYPT_COST);

  // -------- 1. Create users (idempotent) --------
  console.log("Seeding users…");
  const createdUserIds = {};
  let adminIdForCreatedBy = null;
  let anyNewUsers = false;

  for (const u of INITIAL_USERS) {
    const normalised = u.email.trim().toLowerCase();
    const [existing] = await conn.execute(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [normalised]
    );
    if (existing.length > 0) {
      console.log(`  ↩ Exists: ${u.email} (id=${existing[0].id})`);
      createdUserIds[u.email] = existing[0].id;
      if (u.role === "admin" && adminIdForCreatedBy === null) adminIdForCreatedBy = existing[0].id;
      continue;
    }

    const createdBy = u.role === "admin" && adminIdForCreatedBy === null ? null : adminIdForCreatedBy;

    const [result] = await conn.execute(
      `INSERT INTO users (email, display_name, password_hash, must_change_password, role, is_active, created_by)
       VALUES (?, ?, ?, TRUE, ?, TRUE, ?)`,
      [normalised, u.displayName, tempHash, u.role, createdBy]
    );
    const newId = result.insertId;
    createdUserIds[u.email] = newId;
    anyNewUsers = true;
    if (u.role === "admin" && adminIdForCreatedBy === null) adminIdForCreatedBy = newId;
    console.log(`  ✓ Created: ${u.email} → ${u.displayName} (${u.role}, id=${newId})`);
  }

  if (adminIdForCreatedBy === null) {
    throw new Error("No admin user available to attribute project creation. Aborting.");
  }

  // -------- 2. Create the project (idempotent) --------
  console.log("\nSeeding project…");
  const [existingProj] = await conn.execute(
    "SELECT id FROM projects WHERE slug = ? LIMIT 1",
    [INITIAL_PROJECT.slug]
  );
  let projectId;
  if (existingProj.length > 0) {
    projectId = existingProj[0].id;
    console.log(`  ↩ Exists: project ${INITIAL_PROJECT.slug} (id=${projectId})`);
  } else {
    const [result] = await conn.execute(
      `INSERT INTO projects (slug, name_en, name_ur, primary_lang, is_active, created_by)
       VALUES (?, ?, ?, ?, TRUE, ?)`,
      [
        INITIAL_PROJECT.slug,
        INITIAL_PROJECT.nameEn,
        INITIAL_PROJECT.nameUr,
        INITIAL_PROJECT.primaryLang,
        adminIdForCreatedBy,
      ]
    );
    projectId = result.insertId;
    console.log(`  ✓ Created: project ${INITIAL_PROJECT.slug} (id=${projectId})`);
  }

  // -------- 3. Grant project roles for non-admin users --------
  console.log("\nGranting project roles for non-admin users…");
  for (const u of INITIAL_USERS) {
    if (u.role === "admin") continue;
    const uid = createdUserIds[u.email];
    const [exists] = await conn.execute(
      "SELECT 1 FROM user_project_roles WHERE user_id = ? AND project_id = ? LIMIT 1",
      [uid, projectId]
    );
    if (exists.length > 0) {
      console.log(`  ↩ Already granted: ${u.email} on project ${projectId} (role: ${u.role})`);
    } else {
      await conn.execute(
        `INSERT INTO user_project_roles (user_id, project_id, role, granted_by)
         VALUES (?, ?, ?, ?)`,
        [uid, projectId, u.role, adminIdForCreatedBy]
      );
      console.log(`  ✓ Granted ${u.role}: ${u.email} on project ${projectId}`);
    }
  }

  await conn.end();

  // -------- 4. Print sign-in instructions --------
  console.log("\n" + "=".repeat(72));
  console.log("Seed complete.");
  console.log("=".repeat(72));

  if (anyNewUsers) {
    console.log("\nForward this to each user via WhatsApp (or whichever channel they prefer):");
    console.log("");
    console.log(`  URL:                ${appUrl}/login`);
    console.log(`  Temporary password: ${TEMP_PASSWORD}`);
    console.log("");
    console.log("On first sign-in they will be required to set a new personal password.");
    console.log("");
    console.log("Users:");
    for (const u of INITIAL_USERS) {
      console.log(`  - ${u.displayName.padEnd(20)} ${u.email.padEnd(35)} role: ${u.role}`);
    }
  } else {
    console.log("\nNo new users created. All four were already in the database.");
    console.log("");
    console.log("To reset a user back to the temporary password (force them to set a new one):");
    console.log("  node scripts/reset-password.js EMAIL_ADDRESS");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
