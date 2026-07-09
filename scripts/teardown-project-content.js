#!/usr/bin/env node
/**
 * scripts/teardown-project-content.js
 *
 * Wipes ALL content for a project so you can reset after a pilot run
 * and re-import cleanly. This supports the pilot workflow:
 *   import --pilot  ->  1 week test run  ->  teardown  ->  re-import
 *
 * WHAT IT DELETES (for the given project only):
 *   - questions
 *   - answers          (cascade from questions)
 *   - evidence_blocks  (cascade from answers)
 *   - variations       (cascade from answers)
 *   - state_transitions(cascade from answers)
 *   - flags            (cascade from questions)
 *   - question_tags    (cascade from questions)
 *   - related_questions(cascade from questions)
 *
 * WHAT IT KEEPS:
 *   - users, roles, project rows, sessions
 *   - activity_events  (BY DEFAULT KEPT — pilot analytics survive the
 *                       wipe. Use --wipe-activity to also clear these.)
 *
 * SAFETY:
 *   - Requires --confirm to actually delete
 *   - Prints a count of what will be deleted first
 *   - --dry-run shows counts without deleting
 *
 * Usage:
 *   node scripts/teardown-project-content.js --project quranicbeliefs --dry-run
 *   node scripts/teardown-project-content.js --project quranicbeliefs --confirm
 *   node scripts/teardown-project-content.js --project quranicbeliefs --confirm --wipe-activity
 */

const mysql = require("mysql2/promise");
require("dotenv").config();

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { project: "quranicbeliefs", confirm: false, dryRun: false, wipeActivity: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--project") out.project = args[++i];
    else if (a === "--confirm") out.confirm = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--wipe-activity") out.wipeActivity = true;
  }
  return out;
}

async function main() {
  const opts = parseArgs();

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
  });

  const [projRows] = await conn.execute(
    "SELECT id, name_en FROM projects WHERE slug = ? LIMIT 1",
    [opts.project]
  );
  if (projRows.length === 0) {
    console.error(`Project "${opts.project}" not found.`);
    await conn.end();
    process.exit(1);
  }
  const projectId = projRows[0].id;
  console.log(`Project: ${projRows[0].name_en} (id=${projectId}, slug=${opts.project})`);

  // Count what would be deleted
  const [[qCount]] = await conn.execute(
    "SELECT COUNT(*) AS n FROM questions WHERE project_id = ?", [projectId]
  );
  const [[aCount]] = await conn.execute(
    `SELECT COUNT(*) AS n FROM answers a
     JOIN questions q ON q.id = a.question_id WHERE q.project_id = ?`, [projectId]
  );
  const [[ebCount]] = await conn.execute(
    `SELECT COUNT(*) AS n FROM evidence_blocks e
     JOIN answers a ON a.id = e.answer_id
     JOIN questions q ON q.id = a.question_id WHERE q.project_id = ?`, [projectId]
  );
  const [[stCount]] = await conn.execute(
    `SELECT COUNT(*) AS n FROM state_transitions s
     JOIN answers a ON a.id = s.answer_id
     JOIN questions q ON q.id = a.question_id WHERE q.project_id = ?`, [projectId]
  );
  const [[aeCount]] = await conn.execute(
    "SELECT COUNT(*) AS n FROM activity_events WHERE project_id = ?", [projectId]
  );

  console.log("\nWill delete:");
  console.log(`  questions:          ${qCount.n}`);
  console.log(`  answers:            ${aCount.n}`);
  console.log(`  evidence_blocks:    ${ebCount.n}`);
  console.log(`  state_transitions:  ${stCount.n}`);
  console.log(`  (+ variations, flags, tags via cascade)`);
  console.log(`\nWill ${opts.wipeActivity ? "DELETE" : "KEEP"}:`);
  console.log(`  activity_events:    ${aeCount.n}${opts.wipeActivity ? " (will be deleted)" : " (kept for analytics)"}`);

  if (opts.dryRun) {
    console.log("\n--dry-run: nothing deleted.");
    await conn.end();
    return;
  }

  if (!opts.confirm) {
    console.log("\nRefusing to delete without --confirm. Re-run with --confirm to proceed.");
    await conn.end();
    process.exit(1);
  }

  // Delete. questions cascade to answers -> evidence/variations/state_transitions,
  // and questions cascade to flags/tags/related. So deleting questions is enough
  // for the content. We do it in a transaction.
  console.log("\nDeleting…");
  await conn.beginTransaction();
  try {
    if (opts.wipeActivity) {
      await conn.execute("DELETE FROM activity_events WHERE project_id = ?", [projectId]);
      console.log("  ✓ activity_events cleared");
    }
    // Deleting questions triggers ON DELETE CASCADE down the tree
    const [res] = await conn.execute("DELETE FROM questions WHERE project_id = ?", [projectId]);
    console.log(`  ✓ deleted ${res.affectedRows} questions (+ cascaded children)`);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    console.error("Teardown failed, rolled back:", err.message);
    await conn.end();
    process.exit(1);
  }

  // Verify clean
  const [[after]] = await conn.execute(
    "SELECT COUNT(*) AS n FROM questions WHERE project_id = ?", [projectId]
  );
  console.log(`\nDone. Questions remaining in project: ${after.n}`);
  console.log("Users, roles, and project row are intact. Ready for re-import.");

  await conn.end();
}

main().catch((err) => { console.error(err); process.exit(1); });
