# QuranicBeliefs CMS — Layer 5

**Content importer + pilot instrumentation + teardown.** This layer turns the empty CMS into a pilot-ready system: it loads real Aqeedah content, silently records timing data for later performance analysis, and gives you a clean one-command reset so you can run "import → 1-week pilot → wipe → re-import" cycles.

## What's new in Layer 5

### 1. v6.2 content importer (`scripts/import-v62.js`)
Reads the team's XLSX source files directly and loads questions into the CMS.

**Sacred-text discipline is the core of this tool.** Arabic Qur'anic verse text is copied byte-for-byte — never normalized, trimmed, cleaned, or transformed. Any verse that looks doubtful (empty, too short, contains a placeholder marker, or the team's own comment flags it e.g. "please insert aeraab") causes the **entire question to be set aside** and listed in a validation report for human review. The importer never guesses or imports a questionable verse.

```bash
# Dry run — parse, validate, write a report, touch nothing:
node scripts/import-v62.js --file <path.xlsx> --dry-run

# Pilot import — a deliberately MIXED subset (FULL / partial / short_only /
# question_only) so every action owner sees variety during the pilot:
node scripts/import-v62.js --file <path.xlsx> --pilot

# Full import (all importable questions):
node scripts/import-v62.js --file <path.xlsx>

# Limit count:
node scripts/import-v62.js --file <path.xlsx> --pilot --limit 24
```

Every run writes `import-report-<timestamp>.json` and `.txt` listing:
- Which questions were imported
- **Which were blocked and why** (the sacred-text review queue)
- Completeness classification per question

Imported content lands in `draft` state — the pilot team moves it through the workflow themselves. Idempotent: re-running skips questions whose `legacy_id` already exists.

### 2. Silent instrumentation (`activity_events` table + `src/lib/activity.ts`)
An append-only event log capturing workflow actions and touch-time proxies. **No dashboard, no visible scores** — this is deliberately silent during the pilot so measurement doesn't contaminate how people naturally use the tool.

- Migration `0004_add_activity_events.sql` adds the table
- `emitActivity()` is fire-and-forget: a failed write NEVER blocks or fails a user's action
- Wired into: state transitions, owner changes, question creation (more emitters can be added trivially)
- `duration_ms` is a touch-time **PROXY** (edit-session window), clamped to a 4-hour ceiling so an overnight open tab doesn't poison later medians. **It is directional, not a precise stopwatch** — important when this data later informs man-hour/compensation decisions.

### 3. Teardown script (`scripts/teardown-project-content.js`)
One command to wipe all content for a project (questions/answers/evidence/variations/transitions/flags) while keeping users, roles, the project row, and — by default — the `activity_events` analytics.

```bash
# See what would be deleted:
node scripts/teardown-project-content.js --project quranicbeliefs --dry-run

# Actually wipe (requires --confirm):
node scripts/teardown-project-content.js --project quranicbeliefs --confirm

# Also clear pilot analytics:
node scripts/teardown-project-content.js --project quranicbeliefs --confirm --wipe-activity
```

## The pilot workflow this enables

1. `node scripts/import-v62.js --file <xlsx> --pilot` → ~24 mixed questions in `draft`
2. Review the import report; hand the blocked-questions list to whoever fixes sacred-text issues
3. Run the 1-week pilot — all four action owners (composer, scholar, senior_scholar, admin) work questions through the workflow
4. `activity_events` silently accumulates real timing data
5. Gather feedback; refine team rules
6. `node scripts/teardown-project-content.js --confirm` → clean slate (analytics preserved)
7. Re-import with a disciplined team for production

## Deploy / upgrade from Layer 4

```bash
npm install
npm run db:migrate        # applies 0004 (activity_events)
npm run build
npm run start
```

No forced re-login; no changes to existing content or auth. Migration 0004 only ADDs a table.

## Tests

```bash
npx tsx scripts/layer2-smoke-tests.ts   # 10
npx tsx scripts/layer3-smoke-tests.ts   # 37
npx tsx scripts/layer4-smoke-tests.ts   # 14
npx tsx scripts/layer5-smoke-tests.ts   # 17  (sacred-text validation + duration clamp)
```
**Total: 78/78 passing.**

## Honest caveats

1. **No real MySQL in my sandbox.** The importer's DB path and teardown were verified with dry-runs + a mocked mysql2 (confirmed correct row counts: N questions → N answers → M evidence_blocks → N state_transitions). First real-MySQL run is your son's machine. Run the importer with `--dry-run` first, read the report, THEN run live.

2. **The touch-time proxy is genuinely imperfect.** `duration_ms` measures form-open-to-save, which includes thinking time but also idle time (tab left open). I clamp to 4h to remove obvious outliers, but this is directional evidence, not a precise work-hours stopwatch. **For compensation decisions later, treat it as one input among several, not gospel.** True touch-time would need explicit start/stop signals (deferred — you chose the proxy approach).

3. **The importer's sacred-text validation is deliberately conservative.** It will sometimes block a question that's actually fine (false positive) — e.g. if a benign comment happens to contain the word "check". That's the correct bias: a human glancing at the blocked list costs minutes; importing a bad verse costs trust. Review the blocked list rather than assuming it's all genuinely broken.

4. **Import reads XLSX directly, not an intermediate JSON.** This keeps the team's XLSX as the single source of truth, but means the importer depends on the exact column layout (Q.No, Question, Answer No., Text Type, Answer Description, Reference, Comments, Category, Sub-Category). If the team restructures the spreadsheet columns, the parser needs updating. Confirmed working against the current V2-formatted layout.

5. **Evidence-unit parsing depends on the Answer No. encoding** (`B{4}{unit}{Q|N}{surah}{ayah}`). Rows whose Answer No. doesn't match this pattern are skipped for evidence grouping. The report's per-question evidence-unit count lets you sanity-check nothing was silently dropped.

6. **`activity_events` writes are fire-and-forget.** If the DB is briefly unavailable, some events may be lost — that's an acceptable trade for never blocking a user's action. Pilot analytics are "best effort," not audit-grade. (The `state_transitions` table remains the audit-grade record of workflow moves.)

7. **Teardown deletes are cascade-based.** Deleting a `questions` row cascades to answers → evidence/variations/state_transitions and to flags/tags. Verified against the schema's ON DELETE CASCADE definitions. `activity_events` is intentionally NOT cascaded (kept by default) so analytics survive a wipe.

## What's deferred (not in Layer 5)

- **Performance dashboard** — the visible KPI/scoreboard. Deliberately deferred until after the pilot and the KPI conversation with the team, so measurement doesn't contaminate the pilot.
- **CMS → canonical JSON export** — closing the loop to the live site. Next major piece.
- **Word document upload** — still pending clarity on the team's Word doc structure.

## Suggested KPIs for the eventual dashboard (for when you're ready)

Recorded here so the thinking isn't lost. Industry-standard for editorial/review pipelines:
- **Cycle time** — created → published (headline)
- **Dwell time per state** — finds the bottleneck stage
- **Touch time vs wait time** — pay for touch, not wait (the fair basis for man-hours)
- **Throughput** — completed per person per week
- **Rework rate** — % sent back to `rework` (quality signal)
- **First-pass yield** — % approved without rework

Lead with **touch time**, not "average time taken" — the latter punishes careful work on hard tafseer questions, which is the opposite of what this project values.
