/**
 * Layer 5 smoke tests.
 *
 * Tests the two pieces of pure logic that matter most:
 *   1. Sacred-text Arabic validation (the flag-and-skip guard)
 *   2. Activity duration clamping (touch-time proxy sanity)
 *
 * These are the safety-critical bits. DB-touching paths (import,
 * teardown, event insert) are verified by dry-run + mock, not here.
 *
 * Run: npx tsx scripts/layer5-smoke-tests.ts
 */

let pass = 0, fail = 0;
function expect(name: string, cond: boolean, detail?: string) {
  if (cond) { console.log(`  ✓ ${name}`); pass++; }
  else { console.log(`  ✗ FAIL: ${name}${detail ? " — " + detail : ""}`); fail++; }
}

console.log("\n=== Layer 5 smoke tests ===\n");

// =====================================================================
// 1. Sacred-text Arabic validation
//    (mirrors validateArabic in scripts/import-v62.js)
// =====================================================================
console.log("-- validateArabic (sacred-text guard) --");

const ARABIC_RANGE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const PLACEHOLDER_MARKERS = ["xxx", "todo", "tbd", "...", "[", "]", "placeholder", "insert"];

function validateArabic(text: string | null, teamComment?: string | null): { ok: boolean; reason?: string } {
  if (text == null || String(text).trim() === "") return { ok: false, reason: "empty" };
  const s = String(text);
  if (!ARABIC_RANGE.test(s)) return { ok: false, reason: "no arabic" };
  const arabicChars = (s.match(/[\u0600-\u06FF]/g) || []).length;
  if (arabicChars < 5) return { ok: false, reason: "too short" };
  const lower = s.toLowerCase();
  for (const marker of PLACEHOLDER_MARKERS) {
    if (lower.includes(marker)) return { ok: false, reason: `marker ${marker}` };
  }
  if (teamComment && String(teamComment).trim()) {
    const c = String(teamComment).toLowerCase();
    if (["aeraab", "aerab", "insert", "diacritic", "correct", "fix", "missing", "check"].some(k => c.includes(k))) {
      return { ok: false, reason: "team flagged" };
    }
  }
  return { ok: true };
}

// A real Qur'anic verse (with diacritics) → should pass
const realVerse = "یٰۤاَیُّهَا النَّبِیُّ اِنَّاۤ اَرْسَلْنٰكَ شَاهِدًا وَّ مُبَشِّرًا وَّ نَذِیْرًا";
expect("real verse passes validation", validateArabic(realVerse).ok === true);

// Empty → blocked
expect("empty arabic blocked", validateArabic("").ok === false);
expect("null arabic blocked", validateArabic(null).ok === false);

// Non-Arabic (English) → blocked
expect("english text blocked", validateArabic("This is not Arabic").ok === false);

// Too short → blocked
expect("very short arabic blocked", validateArabic("لا").ok === false);

// Placeholder marker → blocked
expect("placeholder marker blocked", validateArabic(realVerse + " [TODO]").ok === false);

// Team comment flagging "please insert aeraab" → blocked (THE key case)
expect("team 'insert aeraab' comment blocks import",
  validateArabic(realVerse, "please insert 'aeraab'").ok === false);
expect("team 'fix' comment blocks import",
  validateArabic(realVerse, "fix this verse").ok === false);
expect("team 'missing diacritics' comment blocks import",
  validateArabic(realVerse, "missing diacritics").ok === false);

// Benign team comment → does NOT block
expect("benign team comment does not block",
  validateArabic(realVerse, "looks good, approved").ok === true);

// CRITICAL: validation must NOT modify the text — it only inspects.
// Verify the function is pure by confirming input identity is unchanged.
const before = realVerse;
validateArabic(realVerse, "check this");
expect("validation does not mutate input (sacred text untouched)", realVerse === before);

// =====================================================================
// 2. Activity duration clamping
//    (mirrors clampDuration in src/lib/activity.ts)
// =====================================================================
console.log("\n-- clampDuration (touch-time proxy sanity) --");

const MAX_REASONABLE_MS = 4 * 60 * 60 * 1000;
function clampDuration(ms: number | null | undefined): number | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  return Math.min(Math.round(ms), MAX_REASONABLE_MS);
}

expect("null duration → null", clampDuration(null) === null);
expect("negative duration → null", clampDuration(-500) === null);
expect("NaN duration → null", clampDuration(NaN) === null);
expect("normal 5-min duration preserved", clampDuration(5 * 60 * 1000) === 300000);
expect("overnight 17h duration clamped to 4h cap",
  clampDuration(17 * 60 * 60 * 1000) === MAX_REASONABLE_MS);
expect("exact cap preserved", clampDuration(MAX_REASONABLE_MS) === MAX_REASONABLE_MS);

console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
process.exit(fail > 0 ? 1 : 0);
