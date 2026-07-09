/**
 * Question CRUD service.
 *
 * The "business logic" layer for questions. HTTP route handlers are
 * thin wrappers around these functions. Keeps the logic testable
 * independently of Next.js and easy to reuse from CLI scripts.
 *
 * Phase-1 multi-answer invariant per spec v1.1: every question has
 * exactly one answer. Create-question auto-creates an answer.
 * Update-question writes question fields + the single answer's fields.
 */

import { and, eq, sql, like, desc, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  questions,
  answers,
  evidenceBlocks,
  variations,
} from "@/db/schema";
import { nextDisplayId } from "./display-id";

// ============================================================
// Types
// ============================================================

export interface QuestionCreateInput {
  projectId: number;
  createdBy: number;
  questionUr: string;
  questionEn?: string | null;
  shortAnswerUr?: string | null;
  shortAnswerEn?: string | null;
  categorySlug?: string | null;
  categoryUr?: string | null;
  categoryEn?: string | null;
  evidenceBlocks?: EvidenceBlockInput[];
  variations?: VariationInput[];
}

export interface EvidenceBlockInput {
  arabicText?: string | null;
  ayahRefPretty?: string | null;
  surahNumber?: number | null;
  ayahNumber?: number | null;
  translationUr?: string | null;
  translationEn?: string | null;
  translationSource?: string | null;
  tafseerUr?: string | null;
  tafseerEn?: string | null;
  tafseerSourceUr?: string | null;
  tafseerSourceEn?: string | null;
}

export interface VariationInput {
  variationType?: string | null;
  textUr?: string | null;
  textEn?: string | null;
}

export interface QuestionUpdateInput {
  questionUr?: string;
  questionEn?: string | null;
  shortAnswerUr?: string | null;
  shortAnswerEn?: string | null;
  categorySlug?: string | null;
  categoryUr?: string | null;
  categoryEn?: string | null;
  evidenceBlocks?: EvidenceBlockInput[];
  variations?: VariationInput[];
}

export interface QuestionFull {
  id: number;
  displayId: string;
  projectId: number;
  questionUr: string | null;
  questionEn: string | null;
  categorySlug: string | null;
  categoryUr: string | null;
  categoryEn: string | null;
  createdBy: number;
  createdAt: Date | null;
  lastUpdatedAt: Date | null;
  answer: {
    id: number;
    state: string;
    sourceDiscipline: string;
    primarySource: string | null;
    shortAnswerUr: string | null;
    shortAnswerEn: string | null;
    currentOwner: number | null;
    createdBy: number;
    createdAt: Date | null;
  };
  evidenceBlocks: Array<{
    id: number;
    position: number;
    arabicText: string | null;
    ayahRefPretty: string | null;
    surahNumber: number | null;
    ayahNumber: number | null;
    translationUr: string | null;
    translationEn: string | null;
    translationSource: string | null;
    tafseerUr: string | null;
    tafseerEn: string | null;
    tafseerSourceUr: string | null;
    tafseerSourceEn: string | null;
  }>;
  variations: Array<{
    id: number;
    position: number;
    variationType: string | null;
    textUr: string | null;
    textEn: string | null;
  }>;
}

export interface QuestionSummary {
  id: number;
  displayId: string;
  questionUr: string | null;
  questionEn: string | null;
  categoryUr: string | null;
  categoryEn: string | null;
  answerState: string;
  createdAt: Date | null;
  lastUpdatedAt: Date | null;
  createdBy: number;
}

// ============================================================
// Validation
// ============================================================

export class ValidationError extends Error {
  fields: Record<string, string>;
  constructor(fields: Record<string, string>) {
    super("Validation failed");
    this.fields = fields;
  }
}

function validateForCreate(input: QuestionCreateInput) {
  const errors: Record<string, string> = {};
  if (!input.questionUr || !input.questionUr.trim()) {
    errors.questionUr = "Urdu question text is required";
  }
  if (input.questionUr && input.questionUr.length > 2000) {
    errors.questionUr = "Urdu question text is too long (max 2000 chars)";
  }
  if (input.questionEn && input.questionEn.length > 2000) {
    errors.questionEn = "English question text is too long (max 2000 chars)";
  }
  // Evidence blocks: each block must have AT LEAST ONE non-empty field
  // (we don't require all three of arabic/translation/tafseer — draft is fine).
  (input.evidenceBlocks || []).forEach((eb, i) => {
    const hasAny =
      (eb.arabicText && eb.arabicText.trim()) ||
      (eb.translationUr && eb.translationUr.trim()) ||
      (eb.translationEn && eb.translationEn.trim()) ||
      (eb.tafseerUr && eb.tafseerUr.trim()) ||
      (eb.tafseerEn && eb.tafseerEn.trim());
    if (!hasAny) {
      errors[`evidenceBlocks[${i}]`] = "Evidence block must have at least one non-empty field";
    }
  });
  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors);
  }
}

// ============================================================
// Create
// ============================================================

/**
 * Create a new question with exactly one auto-generated answer (phase-1).
 * Optionally accepts initial evidence blocks and variations.
 *
 * Wrapped in a transaction so all rows commit atomically, and so the
 * display_id allocation is race-safe.
 *
 * Returns the new question's display_id and internal ID.
 */
export async function createQuestion(
  input: QuestionCreateInput
): Promise<{ id: number; displayId: string; answerId: number }> {
  validateForCreate(input);

  return await db.transaction(async (tx) => {
    const displayId = await nextDisplayId(tx, input.projectId);

    const insertQ = await tx.insert(questions).values({
      projectId: input.projectId,
      displayId,
      questionUr: input.questionUr.trim(),
      questionEn: input.questionEn?.trim() || null,
      categorySlug: input.categorySlug || null,
      categoryUr: input.categoryUr?.trim() || null,
      categoryEn: input.categoryEn?.trim() || null,
      createdBy: input.createdBy,
    });
    const questionId = (insertQ as any)[0].insertId;

    const insertA = await tx.insert(answers).values({
      questionId,
      position: 0,
      displaySuffix: null, // null = single-answer (phase 1)
      sourceDiscipline: "general",
      primarySource: null,
      state: "draft",
      shortAnswerUr: input.shortAnswerUr?.trim() || null,
      shortAnswerEn: input.shortAnswerEn?.trim() || null,
      createdBy: input.createdBy,
    });
    const answerId = (insertA as any)[0].insertId;

    // Insert evidence blocks
    if (input.evidenceBlocks && input.evidenceBlocks.length > 0) {
      const rows = input.evidenceBlocks.map((eb, i) => ({
        answerId,
        position: i,
        arabicText: eb.arabicText?.trim() || null,
        ayahRefPretty: eb.ayahRefPretty?.trim() || null,
        surahNumber: eb.surahNumber ?? null,
        ayahNumber: eb.ayahNumber ?? null,
        translationUr: eb.translationUr?.trim() || null,
        translationEn: eb.translationEn?.trim() || null,
        translationSource: eb.translationSource?.trim() || null,
        tafseerUr: eb.tafseerUr?.trim() || null,
        tafseerEn: eb.tafseerEn?.trim() || null,
        tafseerSourceUr: eb.tafseerSourceUr?.trim() || null,
        tafseerSourceEn: eb.tafseerSourceEn?.trim() || null,
      }));
      await tx.insert(evidenceBlocks).values(rows);
    }

    // Insert variations
    if (input.variations && input.variations.length > 0) {
      const rows = input.variations.map((v, i) => ({
        answerId,
        position: i,
        variationType: v.variationType?.trim() || null,
        textUr: v.textUr?.trim() || null,
        textEn: v.textEn?.trim() || null,
      }));
      await tx.insert(variations).values(rows);
    }

    return { id: questionId, displayId, answerId };
  });
}

// ============================================================
// Read
// ============================================================

/**
 * Fetch one question by display ID, scoped to a project.
 * Returns the full question + its single answer + evidence blocks + variations.
 * Returns null if not found OR if soft-deleted.
 */
export async function getQuestionByDisplayId(
  projectId: number,
  displayId: string
): Promise<QuestionFull | null> {
  const qRows = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.projectId, projectId),
        eq(questions.displayId, displayId),
        isNull(questions.deletedAt)
      )
    )
    .limit(1);
  if (qRows.length === 0) return null;
  const q = qRows[0];

  // Get the (single, phase-1) answer
  const aRows = await db
    .select()
    .from(answers)
    .where(and(eq(answers.questionId, q.id), isNull(answers.deletedAt)))
    .orderBy(answers.position)
    .limit(1);
  if (aRows.length === 0) {
    // Data anomaly — question without answer. Shouldn't happen since we
    // auto-create on insert. Log and return null so caller can surface it.
    console.error(`[questions] question ${q.displayId} has no answer`);
    return null;
  }
  const a = aRows[0];

  // Get evidence blocks for this answer
  const ebRows = await db
    .select()
    .from(evidenceBlocks)
    .where(eq(evidenceBlocks.answerId, a.id))
    .orderBy(evidenceBlocks.position);

  // Get variations for this answer
  const vRows = await db
    .select()
    .from(variations)
    .where(eq(variations.answerId, a.id))
    .orderBy(variations.position);

  return {
    id: q.id,
    displayId: q.displayId,
    projectId: q.projectId,
    questionUr: q.questionUr,
    questionEn: q.questionEn,
    categorySlug: q.categorySlug,
    categoryUr: q.categoryUr,
    categoryEn: q.categoryEn,
    createdBy: q.createdBy,
    createdAt: q.createdAt,
    lastUpdatedAt: q.lastUpdatedAt,
    answer: {
      id: a.id,
      state: a.state,
      sourceDiscipline: a.sourceDiscipline,
      primarySource: a.primarySource,
      shortAnswerUr: a.shortAnswerUr,
      shortAnswerEn: a.shortAnswerEn,
      currentOwner: a.currentOwner,
      createdBy: a.createdBy,
      createdAt: a.createdAt,
    },
    evidenceBlocks: ebRows.map((r) => ({
      id: r.id,
      position: r.position,
      arabicText: r.arabicText,
      ayahRefPretty: r.ayahRefPretty,
      surahNumber: r.surahNumber,
      ayahNumber: r.ayahNumber,
      translationUr: r.translationUr,
      translationEn: r.translationEn,
      translationSource: r.translationSource,
      tafseerUr: r.tafseerUr,
      tafseerEn: r.tafseerEn,
      tafseerSourceUr: r.tafseerSourceUr,
      tafseerSourceEn: r.tafseerSourceEn,
    })),
    variations: vRows.map((r) => ({
      id: r.id,
      position: r.position,
      variationType: r.variationType,
      textUr: r.textUr,
      textEn: r.textEn,
    })),
  };
}

export interface ListQuestionsFilters {
  projectId: number;
  state?: string;
  categorySlug?: string;
  searchText?: string;
  ownerId?: number;
  /** Match questions whose answer was last updated on or after this date */
  updatedAfter?: Date;
  /** Match questions whose answer was last updated on or before this date */
  updatedBefore?: Date;
  /** Convenience flag: only show questions owned by this user (typically the viewer) */
  mineOnlyForUserId?: number;
  page?: number;
  perPage?: number;
}

export interface ListQuestionsResult {
  items: QuestionSummary[];
  total: number;
  page: number;
  perPage: number;
}

/**
 * List questions in a project, with optional filters.
 *
 * Joins to the single answer per phase-1 invariant. State filter targets
 * the answer's state (since that's where state lives per spec v1.1).
 */
export async function listQuestions(
  filters: ListQuestionsFilters
): Promise<ListQuestionsResult> {
  const page = Math.max(1, filters.page || 1);
  const perPage = Math.min(100, Math.max(10, filters.perPage || 20));
  const offset = (page - 1) * perPage;

  // Build WHERE conditions
  const conds = [
    eq(questions.projectId, filters.projectId),
    isNull(questions.deletedAt),
    isNull(answers.deletedAt),
  ];
  if (filters.state) {
    conds.push(eq(answers.state, filters.state as any));
  }
  if (filters.categorySlug) {
    conds.push(eq(questions.categorySlug, filters.categorySlug));
  }
  if (filters.ownerId !== undefined) {
    if (filters.ownerId === 0) {
      // Special sentinel: owner = 0 means "unassigned"
      conds.push(isNull(answers.currentOwner));
    } else {
      conds.push(eq(answers.currentOwner, filters.ownerId));
    }
  }
  if (filters.mineOnlyForUserId) {
    conds.push(eq(answers.currentOwner, filters.mineOnlyForUserId));
  }
  if (filters.updatedAfter) {
    conds.push(sql`${answers.lastUpdatedAt} >= ${filters.updatedAfter}`);
  }
  if (filters.updatedBefore) {
    conds.push(sql`${answers.lastUpdatedAt} <= ${filters.updatedBefore}`);
  }
  if (filters.searchText && filters.searchText.trim()) {
    const term = `%${filters.searchText.trim()}%`;
    // Search question text + short answer (Urdu and English)
    conds.push(
      sql`(${questions.questionUr} LIKE ${term} OR ${questions.questionEn} LIKE ${term} OR ${answers.shortAnswerUr} LIKE ${term} OR ${answers.shortAnswerEn} LIKE ${term} OR ${questions.displayId} LIKE ${term})`
    );
  }

  // Count first (for pagination)
  const countResult: any = await db
    .select({ count: sql<number>`count(*)` })
    .from(questions)
    .innerJoin(answers, eq(answers.questionId, questions.id))
    .where(and(...conds));
  const total = Number(countResult[0]?.count || 0);

  // Then the paginated rows
  const rows = await db
    .select({
      qid: questions.id,
      displayId: questions.displayId,
      questionUr: questions.questionUr,
      questionEn: questions.questionEn,
      categoryUr: questions.categoryUr,
      categoryEn: questions.categoryEn,
      answerState: answers.state,
      createdAt: questions.createdAt,
      lastUpdatedAt: questions.lastUpdatedAt,
      createdBy: questions.createdBy,
    })
    .from(questions)
    .innerJoin(answers, eq(answers.questionId, questions.id))
    .where(and(...conds))
    .orderBy(desc(questions.lastUpdatedAt))
    .limit(perPage)
    .offset(offset);

  return {
    items: rows.map((r) => ({
      id: r.qid,
      displayId: r.displayId,
      questionUr: r.questionUr,
      questionEn: r.questionEn,
      categoryUr: r.categoryUr,
      categoryEn: r.categoryEn,
      answerState: r.answerState,
      createdAt: r.createdAt,
      lastUpdatedAt: r.lastUpdatedAt,
      createdBy: r.createdBy,
    })),
    total,
    page,
    perPage,
  };
}

// ============================================================
// Update
// ============================================================

/**
 * Update an existing question. Replaces the entire content shape
 * (evidence blocks, variations) when those arrays are provided — this is
 * simpler than diffing and matches typical CMS UX (composer edits the
 * whole question, submits whole, server re-saves).
 *
 * Run inside a transaction.
 *
 * Doesn't touch workflow state — that's Layer 3's domain.
 */
export async function updateQuestion(
  projectId: number,
  displayId: string,
  input: QuestionUpdateInput
): Promise<void> {
  return await db.transaction(async (tx) => {
    // Look up the question + its answer
    const qRows = await tx
      .select({ id: questions.id })
      .from(questions)
      .where(
        and(
          eq(questions.projectId, projectId),
          eq(questions.displayId, displayId),
          isNull(questions.deletedAt)
        )
      )
      .limit(1);
    if (qRows.length === 0) {
      throw new Error(`Question not found: ${displayId} in project ${projectId}`);
    }
    const questionId = qRows[0].id;

    const aRows = await tx
      .select({ id: answers.id })
      .from(answers)
      .where(and(eq(answers.questionId, questionId), isNull(answers.deletedAt)))
      .orderBy(answers.position)
      .limit(1);
    if (aRows.length === 0) {
      throw new Error(`Question ${displayId} has no answer to update`);
    }
    const answerId = aRows[0].id;

    // Build question-level updates
    const qUpdate: Record<string, any> = {};
    if (input.questionUr !== undefined) qUpdate.questionUr = input.questionUr?.trim() || null;
    if (input.questionEn !== undefined) qUpdate.questionEn = input.questionEn?.trim() || null;
    if (input.categorySlug !== undefined) qUpdate.categorySlug = input.categorySlug || null;
    if (input.categoryUr !== undefined) qUpdate.categoryUr = input.categoryUr?.trim() || null;
    if (input.categoryEn !== undefined) qUpdate.categoryEn = input.categoryEn?.trim() || null;
    if (Object.keys(qUpdate).length > 0) {
      await tx.update(questions).set(qUpdate).where(eq(questions.id, questionId));
    }

    // Answer-level updates (short answers — answer's identity fields)
    const aUpdate: Record<string, any> = {};
    if (input.shortAnswerUr !== undefined) aUpdate.shortAnswerUr = input.shortAnswerUr?.trim() || null;
    if (input.shortAnswerEn !== undefined) aUpdate.shortAnswerEn = input.shortAnswerEn?.trim() || null;
    if (Object.keys(aUpdate).length > 0) {
      await tx.update(answers).set(aUpdate).where(eq(answers.id, answerId));
    }

    // Replace evidence blocks if provided
    if (input.evidenceBlocks !== undefined) {
      await tx.delete(evidenceBlocks).where(eq(evidenceBlocks.answerId, answerId));
      if (input.evidenceBlocks.length > 0) {
        const rows = input.evidenceBlocks.map((eb, i) => ({
          answerId,
          position: i,
          arabicText: eb.arabicText?.trim() || null,
          ayahRefPretty: eb.ayahRefPretty?.trim() || null,
          surahNumber: eb.surahNumber ?? null,
          ayahNumber: eb.ayahNumber ?? null,
          translationUr: eb.translationUr?.trim() || null,
          translationEn: eb.translationEn?.trim() || null,
          translationSource: eb.translationSource?.trim() || null,
          tafseerUr: eb.tafseerUr?.trim() || null,
          tafseerEn: eb.tafseerEn?.trim() || null,
          tafseerSourceUr: eb.tafseerSourceUr?.trim() || null,
          tafseerSourceEn: eb.tafseerSourceEn?.trim() || null,
        }));
        await tx.insert(evidenceBlocks).values(rows);
      }
    }

    // Replace variations if provided
    if (input.variations !== undefined) {
      await tx.delete(variations).where(eq(variations.answerId, answerId));
      if (input.variations.length > 0) {
        const rows = input.variations.map((v, i) => ({
          answerId,
          position: i,
          variationType: v.variationType?.trim() || null,
          textUr: v.textUr?.trim() || null,
          textEn: v.textEn?.trim() || null,
        }));
        await tx.insert(variations).values(rows);
      }
    }
  });
}

// ============================================================
// Soft delete
// ============================================================

/**
 * Soft-delete a question. Marks the question's deletedAt; the related
 * answer is left untouched (it'll be inaccessible because the parent
 * question is hidden, but its audit trail remains).
 *
 * Idempotent.
 */
export async function softDeleteQuestion(
  projectId: number,
  displayId: string
): Promise<boolean> {
  const result: any = await db
    .update(questions)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(questions.projectId, projectId),
        eq(questions.displayId, displayId),
        isNull(questions.deletedAt)
      )
    );
  return (result as any)[0]?.affectedRows > 0;
}
