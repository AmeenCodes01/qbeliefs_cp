/**
 * Transition service — performs a workflow state transition on an answer.
 *
 * Wraps the pure-logic `canTransition` check + DB writes:
 *   1. Verify the transition is allowed
 *   2. Determine the new current_owner (per the rule's newOwnerRole)
 *   3. Update the answer's state + current_owner + (for published) published_at
 *   4. Insert a state_transitions audit row
 *
 * All inside a single transaction so an abort leaves no partial state.
 */

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { answers, questions, users, userProjectRoles, stateTransitions } from "@/db/schema";
import { emitActivity } from "@/lib/activity";
import {
  canTransition,
  findTransition,
  type WorkflowState,
  type TransitionAction,
} from "./workflow";
import type { ProjectRole } from "./authz";

export class TransitionError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface PerformTransitionInput {
  projectId: number;
  questionId: number;
  answerId: number;
  action: TransitionAction;
  actingUserId: number;
  actingUserRole: ProjectRole;
  note?: string | null;
}

export interface PerformTransitionResult {
  fromState: WorkflowState;
  toState: WorkflowState;
  newOwnerUserId: number | null;
}

/**
 * Perform a workflow transition. Throws TransitionError on policy violation.
 */
export async function performTransition(
  input: PerformTransitionInput
): Promise<PerformTransitionResult> {
  const result = await db.transaction(async (tx) => {
    // Read the current state + the question's createdBy for the creator check
    const rows = await tx
      .select({
        answerId: answers.id,
        currentState: answers.state,
        questionId: questions.id,
        questionCreatedBy: questions.createdBy,
        questionProjectId: questions.projectId,
      })
      .from(answers)
      .innerJoin(questions, eq(questions.id, answers.questionId))
      .where(
        and(
          eq(answers.id, input.answerId),
          eq(questions.id, input.questionId),
          eq(questions.projectId, input.projectId),
          isNull(answers.deletedAt),
          isNull(questions.deletedAt)
        )
      )
      .limit(1);

    if (rows.length === 0) {
      throw new TransitionError("NOT_FOUND", "Question or answer not found");
    }
    const row = rows[0];
    const fromState = row.currentState as WorkflowState;

    // Authorisation
    const authCheck = canTransition({
      fromState,
      action: input.action,
      userRole: input.actingUserRole,
      userId: input.actingUserId,
      questionCreatedBy: row.questionCreatedBy,
    });
    if (!authCheck.allowed) {
      throw new TransitionError("FORBIDDEN", authCheck.reason || "Transition not allowed");
    }

    const rule = authCheck.rule!;
    const toState = rule.toState;

    // Determine new current_owner per the rule
    let newOwnerUserId: number | null = null;
    let setOwnerInUpdate = false;

    if (rule.newOwnerRole === null) {
      // Explicitly clear owner
      newOwnerUserId = null;
      setOwnerInUpdate = true;
    } else if (rule.newOwnerRole !== undefined) {
      // Pick the first active user with that role on this project.
      // Admins have implicit global role; we don't auto-assign to admins
      // for scholar/senior_scholar slots — we look up explicit project grants.
      //
      // Type narrowing: rule.newOwnerRole here is one of the user_project_roles
      // enum values (composer | scholar | senior_scholar | viewer). The
      // workflow rules never set newOwnerRole = "admin", but TypeScript can't
      // see that from the type alone — assert it.
      const targetRole = rule.newOwnerRole as "composer" | "scholar" | "senior_scholar" | "viewer";
      const candidates = await tx
        .select({
          userId: userProjectRoles.userId,
          email: users.email,
        })
        .from(userProjectRoles)
        .innerJoin(users, eq(users.id, userProjectRoles.userId))
        .where(
          and(
            eq(userProjectRoles.projectId, input.projectId),
            eq(userProjectRoles.role, targetRole),
            eq(users.isActive, true)
          )
        )
        .orderBy(userProjectRoles.userId) // deterministic — first user gets it
        .limit(1);

      if (candidates.length > 0) {
        newOwnerUserId = candidates[0].userId;
        setOwnerInUpdate = true;
      } else {
        // No-one with that role in this project → leave owner null, log warning
        // (Transition still succeeds; an admin will need to handle it.)
        console.warn(
          `[transition] No active user with role '${rule.newOwnerRole}' in project ${input.projectId}; ` +
            `transition to ${toState} leaves current_owner null.`
        );
        newOwnerUserId = null;
        setOwnerInUpdate = true;
      }
    }
    // (rule.newOwnerRole === undefined → don't touch current_owner)

    // Update the answer
    const answerUpdate: Record<string, any> = { state: toState };
    if (setOwnerInUpdate) {
      answerUpdate.currentOwner = newOwnerUserId;
    }
    if (toState === "approved" && fromState !== "published") {
      // Record approval metadata
      answerUpdate.approvedAt = new Date();
      answerUpdate.approvedBy = input.actingUserId;
    }
    if (toState === "published") {
      answerUpdate.publishedAt = new Date();
    }
    if (toState === "approved" && fromState === "published") {
      // Unpublish — clear publishedAt; keep approvedAt
      answerUpdate.publishedAt = null;
    }
    await tx.update(answers).set(answerUpdate).where(eq(answers.id, input.answerId));

    // Insert the audit row
    await tx.insert(stateTransitions).values({
      answerId: input.answerId,
      fromState,
      toState,
      transitionedBy: input.actingUserId,
      note: input.note?.trim() || null,
    });

    return { fromState, toState, newOwnerUserId };
  });

  // Fire-and-forget instrumentation AFTER the transaction commits.
  // A failed emit can never roll back the real transition.
  emitActivity({
    userId: input.actingUserId,
    eventType: "state_transition",
    projectId: input.projectId,
    answerId: input.answerId,
    fromState: result.fromState,
    toState: result.toState,
  });

  return result;
}

/**
 * Read the audit-log of state transitions for an answer.
 * Returns oldest-first; UI can reverse if desired.
 */
export async function getTransitionHistory(answerId: number) {
  const rows = await db
    .select({
      id: stateTransitions.id,
      fromState: stateTransitions.fromState,
      toState: stateTransitions.toState,
      transitionedAt: stateTransitions.transitionedAt,
      transitionedBy: stateTransitions.transitionedBy,
      transitionedByName: users.displayName,
      note: stateTransitions.note,
    })
    .from(stateTransitions)
    .innerJoin(users, eq(users.id, stateTransitions.transitionedBy))
    .where(eq(stateTransitions.answerId, answerId))
    .orderBy(stateTransitions.transitionedAt);
  return rows;
}

/**
 * Manually set the owner of an answer. Used by admins to override the
 * auto-assignment that happens during state transitions.
 *
 * Logged as a state_transitions row with from=to (no state change),
 * note describing the owner reassignment.
 */
export async function setAnswerOwner(input: {
  projectId: number;
  questionId: number;
  answerId: number;
  newOwnerUserId: number | null;
  actingUserId: number;
}): Promise<{ previousOwner: number | null }> {
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        currentOwner: answers.currentOwner,
        currentState: answers.state,
      })
      .from(answers)
      .innerJoin(questions, eq(questions.id, answers.questionId))
      .where(
        and(
          eq(answers.id, input.answerId),
          eq(questions.id, input.questionId),
          eq(questions.projectId, input.projectId),
          isNull(answers.deletedAt),
          isNull(questions.deletedAt),
        )
      )
      .limit(1);

    if (rows.length === 0) {
      throw new TransitionError("NOT_FOUND", "Question or answer not found");
    }
    const previousOwner = rows[0].currentOwner;
    const currentState = rows[0].currentState as WorkflowState;

    if (previousOwner === input.newOwnerUserId) {
      // No-op; don't write an audit row for a non-change
      return { previousOwner, changed: false };
    }

    await tx.update(answers)
      .set({ currentOwner: input.newOwnerUserId })
      .where(eq(answers.id, input.answerId));

    // Audit
    const noteParts = [];
    if (previousOwner) noteParts.push(`previous_owner=user#${previousOwner}`);
    else noteParts.push(`previous_owner=null`);
    if (input.newOwnerUserId) noteParts.push(`new_owner=user#${input.newOwnerUserId}`);
    else noteParts.push(`new_owner=null`);
    await tx.insert(stateTransitions).values({
      answerId: input.answerId,
      fromState: currentState,
      toState: currentState,
      transitionedBy: input.actingUserId,
      note: `Owner reassigned: ${noteParts.join(", ")}`,
    });

    return { previousOwner, changed: true };
  });

  // Fire-and-forget instrumentation, only when the owner actually changed.
  if (result.changed) {
    emitActivity({
      userId: input.actingUserId,
      eventType: "owner_changed",
      projectId: input.projectId,
      answerId: input.answerId,
      detail: {
        previousOwner: result.previousOwner,
        newOwner: input.newOwnerUserId,
      },
    });
  }

  return { previousOwner: result.previousOwner };
}

/**
 * List candidate owners for a project: all active users who have a role
 * on this project, plus all admins (admins can be owners of anything).
 */
export async function listProjectMembers(projectId: number): Promise<Array<{
  userId: number;
  displayName: string;
  email: string;
  role: string;
}>> {
  // Project-explicit members
  const explicit = await db
    .select({
      userId: userProjectRoles.userId,
      displayName: users.displayName,
      email: users.email,
      role: userProjectRoles.role,
    })
    .from(userProjectRoles)
    .innerJoin(users, eq(users.id, userProjectRoles.userId))
    .where(and(
      eq(userProjectRoles.projectId, projectId),
      eq(users.isActive, true),
    ));

  // Admins (global role)
  const admins = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(and(
      eq(users.role, "admin"),
      eq(users.isActive, true),
    ));

  // Merge (deduped by userId), admins first
  const seen = new Set<number>();
  const out: Array<{ userId: number; displayName: string; email: string; role: string }> = [];
  for (const a of admins) {
    seen.add(a.userId);
    out.push({ ...a, role: "admin" });
  }
  for (const e of explicit) {
    if (seen.has(e.userId)) continue;
    seen.add(e.userId);
    out.push(e);
  }
  return out;
}
