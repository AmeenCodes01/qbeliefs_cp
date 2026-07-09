/**
 * Inbox queries — what questions need this user's attention?
 *
 * For each role, the "inbox" is:
 *   - admin: everything in admin_review, plus admin can see all
 *   - senior_scholar: answers in senior_review (assigned to them or unassigned)
 *   - scholar: answers in scholar_review (assigned to them or unassigned)
 *   - composer: answers in rework state that they created (need resubmit)
 *
 * Plus we provide per-state counts for a dashboard view.
 */

import { and, eq, isNull, or, sql, desc } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { answers, questions, userProjectRoles, projects } from "@/db/schema";
import type { ProjectRole } from "./authz";
import type { WorkflowState } from "./workflow";

export interface InboxItem {
  questionId: number;
  displayId: string;
  questionUr: string | null;
  questionEn: string | null;
  state: WorkflowState;
  answerId: number;
  currentOwner: number | null;
  lastUpdatedAt: Date | null;
  projectSlug: string;
  projectName: string;
}

/**
 * Get questions that need this user's attention.
 *
 * For non-admins, considers their project access (only questions in
 * projects they have a role on).
 *
 * Returns at most `limit` items, sorted by lastUpdatedAt desc.
 */
export async function getInboxForUser(
  userId: number,
  userRole: ProjectRole | "admin",
  limit = 50
): Promise<InboxItem[]> {
  // Determine which states this user can act on
  const actionableStates: WorkflowState[] = [];
  if (userRole === "admin") {
    actionableStates.push("admin_review", "approved");
  } else if (userRole === "senior_scholar") {
    actionableStates.push("senior_review");
  } else if (userRole === "scholar") {
    actionableStates.push("scholar_review");
  } else if (userRole === "composer") {
    actionableStates.push("rework");
  }
  // viewer: nothing

  if (actionableStates.length === 0) return [];

  // Build the where: state IN (...) AND not deleted
  // For non-admins, also limit to project they have access to.
  const conditions = [
    isNull(questions.deletedAt),
    isNull(answers.deletedAt),
    sql`${answers.state} IN (${sql.join(actionableStates.map((s) => sql`${s}`), sql`, `)})`,
  ];

  if (userRole !== "admin") {
    // Limit to projects the user has a role on
    const grantedProjects = await db
      .select({ projectId: userProjectRoles.projectId })
      .from(userProjectRoles)
      .where(eq(userProjectRoles.userId, userId));
    const grantedIds = grantedProjects.map((p) => p.projectId);
    if (grantedIds.length === 0) return [];
    conditions.push(
      sql`${questions.projectId} IN (${sql.join(grantedIds.map((i) => sql`${i}`), sql`, `)})`
    );

    // For composer-rework specifically, only their own questions
    if (userRole === "composer") {
      conditions.push(eq(questions.createdBy, userId));
    }
  }

  const rows = await db
    .select({
      questionId: questions.id,
      displayId: questions.displayId,
      questionUr: questions.questionUr,
      questionEn: questions.questionEn,
      state: answers.state,
      answerId: answers.id,
      currentOwner: answers.currentOwner,
      lastUpdatedAt: answers.lastUpdatedAt,
      projectSlug: projects.slug,
      projectName: projects.nameEn,
    })
    .from(questions)
    .innerJoin(answers, eq(answers.questionId, questions.id))
    .innerJoin(projects, eq(projects.id, questions.projectId))
    .where(and(...conditions))
    .orderBy(desc(answers.lastUpdatedAt))
    .limit(limit);

  return rows.map((r) => ({
    questionId: r.questionId,
    displayId: r.displayId,
    questionUr: r.questionUr,
    questionEn: r.questionEn,
    state: r.state as WorkflowState,
    answerId: r.answerId,
    currentOwner: r.currentOwner,
    lastUpdatedAt: r.lastUpdatedAt,
    projectSlug: r.projectSlug,
    projectName: r.projectName,
  }));
}

/**
 * Count questions per state for a project. Used by the project page header
 * to show e.g. "draft: 12  ·  scholar_review: 3  ·  …"
 */
export async function getStateCountsForProject(
  projectId: number
): Promise<Record<WorkflowState, number>> {
  const rows = await db
    .select({
      state: answers.state,
      count: sql<number>`count(*)`,
    })
    .from(answers)
    .innerJoin(questions, eq(questions.id, answers.questionId))
    .where(
      and(
        eq(questions.projectId, projectId),
        isNull(questions.deletedAt),
        isNull(answers.deletedAt)
      )
    )
    .groupBy(answers.state);

  const out: Record<WorkflowState, number> = {
    draft: 0,
    scholar_review: 0,
    senior_review: 0,
    admin_review: 0,
    rework: 0,
    approved: 0,
    published: 0,
  };
  for (const r of rows) {
    const k = r.state as WorkflowState;
    out[k] = Number(r.count);
  }
  return out;
}
