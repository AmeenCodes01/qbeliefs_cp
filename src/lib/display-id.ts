/**
 * Display ID generation for questions.
 *
 * Per spec: questions have a human-readable display ID like "QB-00050".
 * The QB prefix is per-project (other projects might use different prefixes
 * — out of Layer 2 scope, hardcoded for now).
 *
 * Generation is atomic per call within a transaction. The pattern:
 *   1. SELECT MAX(display_id matching prefix) WHERE project_id = ? FOR UPDATE
 *   2. parse the numeric suffix, add 1
 *   3. INSERT the new question with that display_id
 *
 * Race condition note: MySQL's `FOR UPDATE` row lock prevents concurrent
 * MAX+INSERT pairs from picking the same number. Two concurrent creates
 * serialise; second one sees the first's new max.
 */

import { sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";

const QB_PREFIX = "QB-";
const QB_PAD = 5; // QB-00050 has 5-digit suffix

/**
 * Allocate the next display_id for a project. Must be called inside a
 * transaction; the caller is responsible for inserting a question with
 * this ID before the transaction commits.
 *
 * Returns a string like "QB-00097".
 */
export async function nextDisplayId(
  tx: MySql2Database<any>,
  projectId: number
): Promise<string> {
  // Look up the highest existing display_id matching our prefix in this project.
  // Using raw SQL because we need FOR UPDATE plus a substring extraction that's
  // cleaner inline than via Drizzle's expression builder.
  const result: any = await tx.execute(sql`
    SELECT
      COALESCE(
        MAX(CAST(SUBSTRING(display_id, ${QB_PREFIX.length + 1}) AS UNSIGNED)),
        0
      ) AS max_num
    FROM questions
    WHERE project_id = ${projectId}
      AND display_id LIKE ${QB_PREFIX + "%"}
    FOR UPDATE
  `);

  // mysql2 returns rows in result[0]; Drizzle wraps it slightly
  const rows = Array.isArray(result) ? result[0] : (result as any).rows || result;
  const row = Array.isArray(rows) ? rows[0] : rows;
  const maxNum = Number(row?.max_num || 0);

  const nextNum = maxNum + 1;
  return QB_PREFIX + String(nextNum).padStart(QB_PAD, "0");
}
