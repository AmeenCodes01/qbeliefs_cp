#!/usr/bin/env node
/**
 * scripts/import-v62.js — Import Aqeedah questions from the team's XLSX
 * source files into the CMS database.
 *
 * ============================================================
 * SACRED TEXT DISCIPLINE (the most important rule in this file)
 * ============================================================
 * Arabic Qur'anic verse text (text_type = "حوالہ متن") is copied
 * BYTE-FOR-BYTE into the database. This importer:
 *   - NEVER normalizes, trims, "cleans", or transforms Arabic text
 *   - NEVER adds or removes diacritics (aeraab)
 *   - NEVER guesses or fills missing Arabic
 *   - FLAGS-AND-SKIPS any row whose Arabic looks doubtful, and records
 *     it in the validation report for human review — it does NOT import
 *     a doubtful verse and hope for the best.
 *
 * A question is only imported if its evidence passes validation. Anything
 * uncertain is set aside, listed in the report, and left for a human.
 * ============================================================
 *
 * Usage:
 *   node scripts/import-v62.js --file <path.xlsx> [--limit N] [--dry-run]
 *                              [--pilot] [--project quranicbeliefs]
 *
 *   --file      Path to the XLSX (required)
 *   --dry-run   Parse + validate + write the report, but DON'T touch the DB
 *   --limit N   Import at most N questions (useful for a pilot subset)
 *   --pilot     Shorthand: selects a deliberately MIXED set spanning
 *               FULL / partial / short_only / question_only completeness
 *               (default 24 questions) so every action owner sees variety
 *   --project   Project slug to import into (default: quranicbeliefs)
 *
 * Output:
 *   - Inserts questions/answers/evidence_blocks/variations (unless --dry-run)
 *   - Writes import-report-<timestamp>.json + .txt with per-question status
 *
 * Idempotent: skips any question whose legacy_id already exists in the
 * project (re-runnable safely). Provenance recorded in legacy_id.
 */

const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const XLSX = require("xlsx");
require("dotenv").config();

// ============================================================
// Text-type discriminators (from the XLSX "Text Type" column)
// ============================================================
const TT_SHORT = "مختصر جواب";
const TT_ARABIC = "حوالہ متن";
const TT_TRANSLATION = "اردو ترجمہ";
const TT_TAFSEER = "تفسیر";

// ============================================================
// Arg parsing
// ============================================================
function parseArgs() {
  const args = process.argv.slice(2);
  const out = { file: null, dryRun: false, limit: null, pilot: false, project: "quranicbeliefs" };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--file") out.file = args[++i];
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--limit") out.limit = parseInt(args[++i], 10);
    else if (a === "--pilot") out.pilot = true;
    else if (a === "--project") out.project = args[++i];
  }
  return out;
}

// ============================================================
// SACRED TEXT VALIDATION
// ============================================================
/**
 * Decide whether an Arabic verse string is safe to import verbatim.
 *
 * We do NOT modify the text — we only INSPECT it and return a verdict.
 * If anything looks off, we return { ok: false, reason } and the caller
 * flags-and-skips the whole question.
 *
 * Heuristics (deliberately conservative — false positives are fine,
 * false negatives are not):
 *   - Must contain Arabic-script characters
 *   - Must NOT be suspiciously short (likely a fragment/placeholder)
 *   - Must NOT contain obvious placeholder markers
 *   - We report (but do not block on) absence of diacritics, because
 *     some valid short verses have few — instead we surface the
 *     team's own comment if they flagged it (e.g. "please insert aeraab")
 */
const ARABIC_RANGE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const PLACEHOLDER_MARKERS = ["xxx", "todo", "tbd", "...", "[", "]", "placeholder", "insert"];

function validateArabic(text, teamComment) {
  if (text == null || String(text).trim() === "") {
    return { ok: false, reason: "Arabic text is empty" };
  }
  const s = String(text);

  if (!ARABIC_RANGE.test(s)) {
    return { ok: false, reason: "No Arabic-script characters detected" };
  }

  // Suspiciously short — a real verse is rarely < 5 Arabic chars
  const arabicChars = (s.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabicChars < 5) {
    return { ok: false, reason: `Very short Arabic (${arabicChars} chars) — possible fragment` };
  }

  // Placeholder markers inside the Arabic cell itself
  const lower = s.toLowerCase();
  for (const marker of PLACEHOLDER_MARKERS) {
    if (lower.includes(marker)) {
      return { ok: false, reason: `Contains placeholder-like marker: "${marker}"` };
    }
  }

  // If the team flagged this row (e.g. "please insert aeraab"), surface it
  // as a REVIEW flag — we don't import a verse the team already marked as
  // incomplete.
  if (teamComment && String(teamComment).trim()) {
    const c = String(teamComment).toLowerCase();
    if (c.includes("aeraab") || c.includes("aerab") || c.includes("insert") ||
        c.includes("diacritic") || c.includes("correct") || c.includes("fix") ||
        c.includes("missing") || c.includes("check")) {
      return {
        ok: false,
        reason: `Team comment flags this verse for attention: "${String(teamComment).trim()}"`,
      };
    }
  }

  return { ok: true };
}

// ============================================================
// XLSX parsing → grouped question structures
// ============================================================
function parseXlsx(filePath) {
  const wb = XLSX.readFile(filePath, { cellDates: true });
  const ws = wb.Sheets["Q&A"];
  if (!ws) throw new Error('Sheet "Q&A" not found in workbook');
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false });
  const header = rows[0];
  const data = rows.slice(1);

  // Column indices (from confirmed structure)
  const C = {
    qno: 0, question: 1, ansNo: 2, surahName: 3, title: 4,
    textType: 5, description: 6, reference: 7, uploaded: 8,
    comments: 9, tafseer: 10, mufassir: 11, favourite: 12,
    related: 13, category: 14, surahNum: 15, furtherReading: 16,
  };

  // Group rows by Q.No
  const groups = new Map();
  for (const r of data) {
    const qno = r[C.qno] ? String(r[C.qno]).trim() : null;
    if (!qno) continue;
    if (!groups.has(qno)) groups.set(qno, []);
    groups.get(qno).push(r);
  }

  const questions = [];
  for (const [qno, groupRows] of groups) {
    const first = groupRows[0];
    const q = {
      legacyId: qno,
      questionText: first[C.question] ? String(first[C.question]).trim() : null,
      category: first[C.category] ? String(first[C.category]).trim() : null,
      shortAnswer: null,
      evidenceUnits: new Map(), // unitKey -> { arabic, translation, tafseer, ... }
      rawRowCount: groupRows.length,
    };

    for (const r of groupRows) {
      const tt = r[C.textType] ? String(r[C.textType]).trim() : null;
      const desc = r[C.description];
      const ansNo = r[C.ansNo] ? String(r[C.ansNo]).trim() : null;
      const ref = r[C.reference] ? String(r[C.reference]).trim() : null;
      const comment = r[C.comments];

      if (tt === TT_SHORT) {
        q.shortAnswer = desc != null ? String(desc) : null;
        continue;
      }

      // Evidence rows — group by unit (surah+ayah embedded in ansNo)
      const unitKey = parseUnitKey(ansNo);
      if (!unitKey) continue;
      if (!q.evidenceUnits.has(unitKey)) {
        q.evidenceUnits.set(unitKey, {
          unitKey,
          surahName: r[C.surahName] ? String(r[C.surahName]).trim() : null,
          surahNum: r[C.surahNum] != null ? Number(r[C.surahNum]) : null,
          arabic: null, arabicRef: null, arabicComment: null,
          translation: null, translationRef: null,
          tafseer: null, tafseerRef: null,
          ayahNum: parseAyahFromKey(unitKey),
        });
      }
      const unit = q.evidenceUnits.get(unitKey);
      if (tt === TT_ARABIC) {
        unit.arabic = desc != null ? String(desc) : null; // NO trim — sacred text verbatim
        unit.arabicRef = ref;
        unit.arabicComment = comment != null ? String(comment) : null;
      } else if (tt === TT_TRANSLATION) {
        unit.translation = desc != null ? String(desc) : null;
        unit.translationRef = ref;
      } else if (tt === TT_TAFSEER) {
        unit.tafseer = desc != null ? String(desc) : null;
        unit.tafseerRef = ref;
      }
    }

    questions.push(q);
  }

  return questions;
}

// ansNo pattern: B{4 digits}{unit}{Q|N}{3 surah}{3 ayah}{opt letter}
function parseUnitKey(ansNo) {
  if (!ansNo) return null;
  const m = String(ansNo).match(/^B?(\d{4})(\d)(Q|N)(\d{3})(\d{3})/);
  if (!m) return null;
  return `${m[1]}u${m[2]}_${m[4]}_${m[5]}`;
}
function parseAyahFromKey(unitKey) {
  const m = unitKey.match(/_(\d{3})_(\d{3})$/);
  return m ? { surah: parseInt(m[1], 10), ayah: parseInt(m[2], 10) } : null;
}

// ============================================================
// Completeness classification (for the pilot mix selection)
// ============================================================
function classify(q) {
  const hasShort = !!(q.shortAnswer && q.shortAnswer.trim());
  let fullUnits = 0, partialUnits = 0;
  for (const u of q.evidenceUnits.values()) {
    const a = !!(u.arabic && u.arabic.trim());
    const t = !!(u.translation && u.translation.trim());
    const f = !!(u.tafseer && u.tafseer.trim());
    if (a && t && f) fullUnits++;
    else if (a || t || f) partialUnits++;
  }
  if (hasShort && fullUnits > 0) return "FULL";
  if (hasShort && partialUnits > 0) return "partial";
  if (hasShort) return "short_only";
  return "question_only";
}

// ============================================================
// Validation: decide if a question is importable
// ============================================================
function validateQuestion(q) {
  const issues = [];

  if (!q.questionText || !q.questionText.trim()) {
    issues.push({ level: "block", reason: "Question text is empty" });
  }

  // Validate every Arabic verse present. A doubtful verse blocks the
  // WHOLE question (we don't import a question with a questionable verse).
  for (const u of q.evidenceUnits.values()) {
    if (u.arabic != null && String(u.arabic).trim() !== "") {
      const verdict = validateArabic(u.arabic, u.arabicComment);
      if (!verdict.ok) {
        issues.push({
          level: "block",
          reason: `Evidence unit ${u.unitKey}: ${verdict.reason}`,
          unitKey: u.unitKey,
        });
      }
    }
  }

  const completeness = classify(q);
  const importable = !issues.some((i) => i.level === "block");
  return { importable, issues, completeness };
}

// ============================================================
// Pilot selection: a deliberately mixed subset
// ============================================================
function selectPilotSet(validated, targetSize = 24) {
  // Bucket by completeness
  const buckets = { FULL: [], partial: [], short_only: [], question_only: [] };
  for (const v of validated) {
    if (!v.validation.importable) continue; // only importable ones eligible
    buckets[v.validation.completeness]?.push(v);
  }
  // Aim for a spread: prioritise FULL (they exercise the whole workflow),
  // then partial, then a few short_only and question_only for variety.
  const plan = [
    ["FULL", Math.ceil(targetSize * 0.45)],
    ["partial", Math.ceil(targetSize * 0.30)],
    ["short_only", Math.ceil(targetSize * 0.15)],
    ["question_only", Math.ceil(targetSize * 0.10)],
  ];
  const chosen = [];
  for (const [bucket, n] of plan) {
    chosen.push(...buckets[bucket].slice(0, n));
  }
  return chosen.slice(0, targetSize);
}

// ============================================================
// DB import
// ============================================================
async function importQuestion(conn, q, projectId, adminId) {
  await conn.beginTransaction();
  try {
    // questions row
    const [qRes] = await conn.execute(
      `INSERT INTO questions (project_id, display_id, legacy_id, question_ur, question_en,
        category_slug, category_ur, category_en, created_by)
       VALUES (?, ?, ?, ?, NULL, NULL, ?, NULL, ?)`,
      [projectId, await nextDisplayId(conn, projectId), q.legacyId,
       q.questionText, q.category, adminId]
    );
    const questionId = qRes.insertId;

    // answers row — imported content starts in 'draft' (pilot team will
    // move it through the workflow themselves)
    const [aRes] = await conn.execute(
      `INSERT INTO answers (question_id, position, source_discipline, state,
        short_answer_ur, short_answer_en, created_by)
       VALUES (?, 0, 'tafseer', 'draft', ?, NULL, ?)`,
      [questionId, q.shortAnswer, adminId]
    );
    const answerId = aRes.insertId;

    // evidence_blocks — verbatim Arabic
    let pos = 0;
    for (const u of q.evidenceUnits.values()) {
      // Skip units with no content at all
      if (!u.arabic && !u.translation && !u.tafseer) continue;
      await conn.execute(
        `INSERT INTO evidence_blocks (answer_id, position, arabic_text, ayah_ref_pretty,
          surah_number, ayah_number, translation_ur, translation_en, translation_source,
          tafseer_ur, tafseer_en, tafseer_source_ur, tafseer_source_en, added_by_reviewer)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, NULL, 0)`,
        [
          answerId, pos++,
          u.arabic,                      // VERBATIM — no trim, no transform
          u.surahName || null,
          u.ayahNum?.surah ?? u.surahNum ?? null,
          u.ayahNum?.ayah ?? null,
          u.translation || null,
          u.translationRef || null,
          u.tafseer || null,
          u.tafseerRef || null,
        ]
      );
    }

    // state_transitions audit — records the import as NULL -> draft
    await conn.execute(
      `INSERT INTO state_transitions (answer_id, from_state, to_state, transitioned_by, note)
       VALUES (?, NULL, 'draft', ?, ?)`,
      [answerId, adminId, `Imported from v6.2 XLSX (legacy_id=${q.legacyId})`]
    );

    await conn.commit();
    return { questionId, answerId };
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

// Sequential display ID with row lock (mirrors the CMS's own logic)
async function nextDisplayId(conn, projectId) {
  const [rows] = await conn.execute(
    `SELECT display_id FROM questions WHERE project_id = ?
     ORDER BY id DESC LIMIT 1 FOR UPDATE`,
    [projectId]
  );
  let n = 0;
  if (rows.length > 0) {
    const m = String(rows[0].display_id).match(/QB-(\d+)/);
    if (m) n = parseInt(m[1], 10);
  }
  return `QB-${String(n + 1).padStart(5, "0")}`;
}

// ============================================================
// Main
// ============================================================
async function main() {
  const opts = parseArgs();
  if (!opts.file) {
    console.error("ERROR: --file <path.xlsx> is required");
    process.exit(1);
  }
  if (!fs.existsSync(opts.file)) {
    console.error(`ERROR: file not found: ${opts.file}`);
    process.exit(1);
  }

  console.log(`Parsing ${opts.file} …`);
  const questions = parseXlsx(opts.file);
  console.log(`  Found ${questions.length} distinct questions`);

  // Validate all
  const validated = questions.map((q) => ({ q, validation: validateQuestion(q) }));
  const importableAll = validated.filter((v) => v.validation.importable);
  const blocked = validated.filter((v) => !v.validation.importable);
  console.log(`  Importable: ${importableAll.length}`);
  console.log(`  Flagged/blocked (need human review): ${blocked.length}`);

  // Select the set to import
  let toImport;
  if (opts.pilot) {
    toImport = selectPilotSet(validated, opts.limit || 24);
    console.log(`  Pilot mode: selected ${toImport.length} questions spanning a mix of completeness levels`);
  } else {
    toImport = importableAll;
    if (opts.limit) toImport = toImport.slice(0, opts.limit);
  }

  // Build the report
  const report = buildReport(validated, toImport, opts);
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const reportJson = path.join(process.cwd(), `import-report-${ts}.json`);
  const reportTxt = path.join(process.cwd(), `import-report-${ts}.txt`);
  fs.writeFileSync(reportJson, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(reportTxt, renderReportText(report), "utf8");
  console.log(`\nReport written:\n  ${reportJson}\n  ${reportTxt}`);

  if (opts.dryRun) {
    console.log("\n--dry-run: no database changes made.");
    printSummary(report);
    return;
  }

  // Connect + import
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
  });

  const [adminRows] = await conn.execute(
    "SELECT id FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY id LIMIT 1"
  );
  if (adminRows.length === 0) { console.error("No active admin user found."); await conn.end(); process.exit(1); }
  const adminId = adminRows[0].id;

  const [projRows] = await conn.execute("SELECT id FROM projects WHERE slug = ? LIMIT 1", [opts.project]);
  if (projRows.length === 0) { console.error(`Project ${opts.project} not found.`); await conn.end(); process.exit(1); }
  const projectId = projRows[0].id;

  let imported = 0, skipped = 0, failed = 0;
  for (const v of toImport) {
    const q = v.q;
    // Idempotency: skip if legacy_id already present
    const [ex] = await conn.execute(
      "SELECT id FROM questions WHERE project_id = ? AND legacy_id = ? LIMIT 1",
      [projectId, q.legacyId]
    );
    if (ex.length > 0) { console.log(`  ↩ ${q.legacyId}: already imported, skipping`); skipped++; continue; }
    try {
      await importQuestion(conn, q, projectId, adminId);
      console.log(`  ✓ ${q.legacyId} (${v.validation.completeness})`);
      imported++;
    } catch (err) {
      console.error(`  ✗ ${q.legacyId}: ${err.message}`);
      failed++;
    }
  }

  await conn.end();
  console.log(`\n=== Import complete ===\nImported: ${imported}\nSkipped: ${skipped}\nFailed: ${failed}`);
  console.log(`Blocked (not imported, see report): ${blocked.length}`);
}

function buildReport(validated, toImport, opts) {
  const importSet = new Set(toImport.map((v) => v.q.legacyId));
  return {
    generatedAt: new Date().toISOString(),
    sourceFile: opts.file,
    mode: opts.dryRun ? "dry-run" : "live",
    pilot: opts.pilot,
    totals: {
      parsed: validated.length,
      importable: validated.filter((v) => v.validation.importable).length,
      blocked: validated.filter((v) => !v.validation.importable).length,
      selectedForImport: toImport.length,
    },
    blocked: validated
      .filter((v) => !v.validation.importable)
      .map((v) => ({
        legacyId: v.q.legacyId,
        questionText: v.q.questionText?.slice(0, 100),
        completeness: v.validation.completeness,
        issues: v.validation.issues,
      })),
    selected: toImport.map((v) => ({
      legacyId: v.q.legacyId,
      completeness: v.validation.completeness,
      evidenceUnits: v.q.evidenceUnits.size,
      warnings: v.validation.issues.filter((i) => i.level !== "block"),
    })),
  };
}

function renderReportText(report) {
  const L = [];
  L.push("QuranicBeliefs — v6.2 Import Report");
  L.push("=".repeat(50));
  L.push(`Generated:  ${report.generatedAt}`);
  L.push(`Source:     ${report.sourceFile}`);
  L.push(`Mode:       ${report.mode}${report.pilot ? " (pilot subset)" : ""}`);
  L.push("");
  L.push(`Parsed:              ${report.totals.parsed}`);
  L.push(`Importable:          ${report.totals.importable}`);
  L.push(`Blocked (review):    ${report.totals.blocked}`);
  L.push(`Selected for import: ${report.totals.selectedForImport}`);
  L.push("");
  if (report.blocked.length) {
    L.push("BLOCKED QUESTIONS (NOT imported — need human review)");
    L.push("-".repeat(50));
    L.push("These were set aside because something looked doubtful.");
    L.push("Sacred-text rule: we never import a questionable verse.");
    L.push("");
    for (const b of report.blocked) {
      L.push(`  ${b.legacyId}  [${b.completeness}]`);
      if (b.questionText) L.push(`    Q: ${b.questionText}`);
      for (const iss of b.issues) {
        L.push(`    ⚠ ${iss.reason}`);
      }
      L.push("");
    }
  }
  L.push("SELECTED FOR IMPORT");
  L.push("-".repeat(50));
  for (const s of report.selected) {
    L.push(`  ${s.legacyId}  [${s.completeness}]  (${s.evidenceUnits} evidence units)`);
    for (const w of s.warnings || []) L.push(`    note: ${w.reason}`);
  }
  return L.join("\n");
}

function printSummary(report) {
  console.log("\n=== Summary ===");
  console.log(`Parsed: ${report.totals.parsed}`);
  console.log(`Importable: ${report.totals.importable}`);
  console.log(`Blocked (need review): ${report.totals.blocked}`);
  console.log(`Would import: ${report.totals.selectedForImport}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
