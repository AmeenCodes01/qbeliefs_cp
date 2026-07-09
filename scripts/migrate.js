#!/usr/bin/env node
/**
 * Migration runner.
 *
 * Reads SQL migration files from src/db/migrations/ in alphabetical order
 * and applies them. Tracks applied migrations in a `_migrations` table so
 * each one runs exactly once.
 *
 * Usage:
 *   node scripts/migrate.js
 *
 * Environment vars (from .env):
 *   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
 */

const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
require("dotenv").config();

const MIGRATIONS_DIR = path.join(__dirname, "..", "src", "db", "migrations");

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: true,
    charset: "utf8mb4",
  });

  // Ensure tracking table exists
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // List migration files
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    console.log(`No migrations folder at ${MIGRATIONS_DIR} — nothing to apply.`);
    process.exit(0);
  }
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    console.log("No migration files found.");
    process.exit(0);
  }

  // Look up already-applied
  const [rows] = await conn.execute("SELECT filename FROM _migrations");
  const applied = new Set(rows.map((r) => r.filename));

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }
    const full = path.join(MIGRATIONS_DIR, file);
    const sql = fs.readFileSync(full, "utf8");
    console.log(`Applying ${file}…`);
    try {
      await conn.query(sql);
      await conn.execute("INSERT INTO _migrations (filename) VALUES (?)", [file]);
      count++;
    } catch (err) {
      console.error(`  FAILED on ${file}: ${err.message}`);
      console.error("  Stopping. Fix the migration and re-run.");
      process.exit(1);
    }
  }

  await conn.end();
  console.log(`Done. ${count} migration(s) applied.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
