/**
 * import-darse-batch1.mjs  (G1)
 *
 * One-shot setup: creates the darse-nizami project (if absent), grants
 * the vetting teacher the `scholar` role (TEACHER_EMAIL env, optional),
 * and imports Batch-1 lessons 1–6 into state `scholar_review` so the
 * teacher's queue is full on first login.
 *
 * Idempotent: re-running skips existing lessons. Dry-run first:
 *   node scripts/import-darse-batch1.mjs --dry-run
 * Then for real:
 *   TEACHER_EMAIL=teacher@example.com node scripts/import-darse-batch1.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const DRY = process.argv.includes("--dry-run");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lessons = JSON.parse(fs.readFileSync(path.join(__dirname, "darse-batch1-lessons.json"), "utf8"));

const db = await mysql.createConnection({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: "utf8mb4",
});

const log = (...a) => console.log(DRY ? "[dry-run]" : "[import]", ...a);

// 1) admin user for created_by
const [[admin]] = await db.query("SELECT id, email FROM users WHERE role='admin' AND is_active ORDER BY id LIMIT 1");
if (!admin) { console.error("No active admin user found — create one first."); process.exit(1); }
log("created_by will be admin:", admin.email);

// 2) project
let [[project]] = await db.query("SELECT id FROM projects WHERE slug='darse-nizami'");
if (!project) {
  log("creating project darse-nizami");
  if (!DRY) {
    const [r] = await db.query(
      `INSERT INTO projects (slug, name_en, name_ur, primary_lang, created_by)
       VALUES ('darse-nizami', 'Darse Nizami — Year 1 (Sarf)', 'درسِ نظامی — سالِ اول (صرف)', 'ur', ?)`,
      [admin.id]);
    project = { id: r.insertId };
  } else project = { id: -1 };
} else log("project exists, id", project.id);

// 3) teacher role
const teacherEmail = process.env.TEACHER_EMAIL;
if (teacherEmail) {
  const [[t]] = await db.query("SELECT id FROM users WHERE email=? AND is_active", [teacherEmail]);
  if (!t) log(`NOTE: no user with email ${teacherEmail} — create the user in the CMS, then re-run, or assign the role manually.`);
  else {
    const [[has]] = await db.query(
      "SELECT 1 AS x FROM user_project_roles WHERE user_id=? AND project_id=?", [t.id, project.id]);
    if (has) log("teacher already has a role in project");
    else { log(`granting senior_scholar role to ${teacherEmail}`);
      if (!DRY) await db.query(
        "INSERT INTO user_project_roles (user_id, project_id, role) VALUES (?,?,'senior_scholar')",
        [t.id, project.id]); }
  }
} else log("TEACHER_EMAIL not set — skip role grant (assign in CMS UI later).");

// 4) lessons → scholar_review, owned by the teacher if known
let ownerId = null;
if (teacherEmail) {
  const [[t2]] = await db.query("SELECT id FROM users WHERE email=?", [teacherEmail]);
  ownerId = t2?.id ?? null;
}
for (const l of lessons) {
  const displayId = `DN-L${String(l.lessonNo).padStart(3, "0")}`;
  const [[exists]] = await db.query(
    "SELECT id FROM lessons WHERE project_id=? AND display_id=?", [project.id, displayId]);
  if (exists) { log("skip existing", displayId); continue; }
  log("insert", displayId, "—", l.titleUr);
  if (!DRY) {
    const [r] = await db.query(
      `INSERT INTO lessons (project_id, display_id, lesson_no, title_ur, notes_html_ur,
         audio_script_ur, submission_task_ur, glossary_json, selfchecks_json,
         state, created_by, current_owner)
       VALUES (?,?,?,?,?,?,?,?,?,'scholar_review',?,?)`,
      [project.id, displayId, l.lessonNo, l.titleUr, l.notesHtmlUr,
       l.audioScriptUr, l.submissionTaskUr,
       JSON.stringify(l.glossaryJson), JSON.stringify(l.selfchecksJson),
       admin.id, ownerId]);
    await db.query(
      `INSERT INTO lesson_state_transitions (lesson_id, from_state, to_state, transitioned_by, note)
       VALUES (?, 'draft', 'scholar_review', ?, 'Batch 1 import — vetting pack #2 content')`,
      [r.insertId, admin.id]);
  }
}

await db.end();
log("complete.", DRY ? "Run again without --dry-run to apply." : "Teacher queue is ready at /projects/darse-nizami/lessons");
