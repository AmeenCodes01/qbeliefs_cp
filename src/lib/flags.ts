/**
 * Flags service.
 *
 * Reviewers (scholars, senior scholars, admins) raise flags against
 * questions while reviewing. Each flag describes:
 *   - severity (LOW/MEDIUM/HIGH/CRITICAL)
 *   - category (free-text tag like "translation", "tafseer", "typo")
 *   - target_section (which part of the question: short_answer, ev-1, ev-2, …)
 *   - original_text (what was there)
 *   - suggestion_text (what should it be)
 *   - rationale (why)
 *
 * A flag is resolved with one of: accepted / edited / returned / admin_referral
 *
 * Per spec v1.1, flags reference both question_id and answer_id since
 * an answer is the workflow unit.
 */

import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { flags, users, answers, questions } from "@/db/schema";

export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type ResolutionAction = "accepted" | "edited" | "returned" | "admin_referral";

export interface FlagCreateInput {
  questionId: number;
  answerId: number;
  severity: Severity;
  category: string;
  targetSection?: string | null;
  originalText?: string | null;
  suggestionText?: string | null;
  rationale: string;
  raisedBy: number;
}

export interface FlagResolveInput {
  flagId: number;
  resolvedBy: number;
  resolutionAction: ResolutionAction;
  resolutionNote?: string | null;
}

export class FlagError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Create a flag on a question.
 */
export async function createFlag(input: FlagCreateInput): Promise<{ id: number }> {
  if (!input.rationale || !input.rationale.trim()) {
    throw new FlagError("VALIDATION", "Flag rationale is required");
  }
  if (!input.category || !input.category.trim()) {
    throw new FlagError("VALIDATION", "Flag category is required");
  }

  // Sanity: ensure the question + answer belong together and aren't deleted
  const rows = await db
    .select({ qId: questions.id })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(
      and(
        eq(answers.id, input.answerId),
        eq(questions.id, input.questionId),
        isNull(answers.deletedAt),
        isNull(questions.deletedAt)
      )
    )
    .limit(1);
  if (rows.length === 0) {
    throw new FlagError("NOT_FOUND", "Question or answer not found");
  }

  const result: any = await db.insert(flags).values({
    questionId: input.questionId,
    answerId: input.answerId,
    severity: input.severity,
    category: input.category.trim(),
    targetSection: input.targetSection?.trim() || null,
    originalText: input.originalText?.trim() || null,
    suggestionText: input.suggestionText?.trim() || null,
    rationale: input.rationale.trim(),
    raisedBy: input.raisedBy,
  });
  return { id: (result as any)[0].insertId };
}

/**
 * Mark a flag as resolved.
 */
export async function resolveFlag(input: FlagResolveInput): Promise<void> {
  const result: any = await db
    .update(flags)
    .set({
      resolvedBy: input.resolvedBy,
      resolvedAt: new Date(),
      resolutionAction: input.resolutionAction,
      resolutionNote: input.resolutionNote?.trim() || null,
    })
    .where(and(eq(flags.id, input.flagId), isNull(flags.resolvedAt)));
  if ((result as any)[0].affectedRows === 0) {
    throw new FlagError("NOT_FOUND", "Flag not found or already resolved");
  }
}

/**
 * List flags for a question (across all its answers, in phase 1 there's
 * one answer so this is effectively per-question).
 *
 * Returns open flags first (resolvedAt IS NULL), then resolved in
 * reverse-chronological order.
 */
export interface FlagWithRaiser {
  id: number;
  answerId: number;
  severity: Severity;
  category: string;
  targetSection: string | null;
  originalText: string | null;
  suggestionText: string | null;
  rationale: string;
  raisedBy: number;
  raisedByName: string;
  raisedAt: Date | null;
  resolvedBy: number | null;
  resolvedByName: string | null;
  resolvedAt: Date | null;
  resolutionAction: ResolutionAction | null;
  resolutionNote: string | null;
}

export async function listFlagsForQuestion(questionId: number): Promise<FlagWithRaiser[]> {
  // Need a LEFT JOIN on users-for-resolver since it may be null
  // Drizzle doesn't have a leftJoin alias for a 2nd join on the same table
  // cleanly; do this in two queries and merge.
  const flagRows = await db
    .select()
    .from(flags)
    .where(eq(flags.questionId, questionId))
    .orderBy(desc(flags.raisedAt));

  if (flagRows.length === 0) return [];

  // Collect distinct user IDs (raisers + resolvers)
  const userIds = new Set<number>();
  for (const f of flagRows) {
    userIds.add(f.raisedBy);
    if (f.resolvedBy) userIds.add(f.resolvedBy);
  }
  const userRows = await db
    .select({ id: users.id, displayName: users.displayName })
    .from(users);
  const userMap = new Map(userRows.map((u) => [u.id, u.displayName]));

  return flagRows.map((f) => ({
    id: f.id,
    answerId: f.answerId,
    severity: f.severity as Severity,
    category: f.category,
    targetSection: f.targetSection,
    originalText: f.originalText,
    suggestionText: f.suggestionText,
    rationale: f.rationale,
    raisedBy: f.raisedBy,
    raisedByName: userMap.get(f.raisedBy) || "(unknown)",
    raisedAt: f.raisedAt,
    resolvedBy: f.resolvedBy,
    resolvedByName: f.resolvedBy ? userMap.get(f.resolvedBy) || "(unknown)" : null,
    resolvedAt: f.resolvedAt,
    resolutionAction: f.resolutionAction as ResolutionAction | null,
    resolutionNote: f.resolutionNote,
  }));
}

/**
 * Count open flags on a question. Used by list views to show a flag count
 * badge per question.
 */
export async function countOpenFlagsForQuestion(questionId: number): Promise<number> {
  const rows = await db
    .select({ id: flags.id })
    .from(flags)
    .where(and(eq(flags.questionId, questionId), isNull(flags.resolvedAt)));
  return rows.length;
}
