/**
 * Workflow state machine for question answers.
 *
 * Per CMS Design Spec v1.1: states live on the `answers` row, not on
 * the question (a question's answer is its workflow unit). Phase 1
 * has a single answer per question, but the schema and code already
 * handle multi-answer.
 *
 * This file is pure logic — no DB, no Next.js. Easy to unit test.
 *
 * The state machine:
 *
 *   draft
 *     │ submit_for_scholar_review   (composer, admin)
 *     ▼
 *   scholar_review
 *     │ approve_to_senior  ──────────► senior_review
 *     │ return                      ────► rework
 *     ▼
 *   senior_review
 *     │ approve            ──────────► approved
 *     │ refer_to_admin     ──────────► admin_review
 *     │ return                      ────► rework
 *     ▼
 *   admin_review
 *     │ approve            ──────────► approved
 *     │ return                      ────► rework
 *     ▼
 *   rework
 *     │ resubmit           ──────────► scholar_review
 *     ▼
 *   approved
 *     │ publish            ──────────► published
 *     │ unapprove                    ────► rework  (rare)
 *     ▼
 *   published
 *     │ unpublish                    ────► approved
 *     ▼
 */

import type { ProjectRole } from "./authz";

// ============================================================
// Types
// ============================================================

export type WorkflowState =
  | "draft"
  | "scholar_review"
  | "senior_review"
  | "admin_review"
  | "rework"
  | "approved"
  | "published";

export type TransitionAction =
  | "submit_for_scholar_review"
  | "approve_to_senior"
  | "approve"
  | "refer_to_admin"
  | "return"
  | "resubmit"
  | "publish"
  | "unapprove"
  | "unpublish";

export interface TransitionRule {
  fromState: WorkflowState;
  action: TransitionAction;
  toState: WorkflowState;
  /**
   * Roles allowed to perform this transition. "admin" is implicit-everywhere
   * and not listed (handled by canTransition).
   */
  allowedRoles: ProjectRole[];
  /**
   * Whether the question's creator can perform this transition even if
   * they don't have one of the allowedRoles. Used for "composer
   * resubmits their own rework".
   */
  allowCreator?: boolean;
  /**
   * If the destination state assigns a new current_owner automatically,
   * specify which role to assign to (the first active user with that
   * role in the project).
   *
   * "null" means the destination clears current_owner (free-for-all).
   * Omitted means current_owner stays unchanged.
   */
  newOwnerRole?: ProjectRole | null;
}

// ============================================================
// The transitions table — single source of truth
// ============================================================

export const TRANSITIONS: TransitionRule[] = [
  {
    fromState: "draft",
    action: "submit_for_scholar_review",
    toState: "scholar_review",
    allowedRoles: ["composer"],
    allowCreator: true,
    newOwnerRole: "scholar",
  },
  {
    fromState: "scholar_review",
    action: "approve_to_senior",
    toState: "senior_review",
    allowedRoles: ["scholar"],
    newOwnerRole: "senior_scholar",
  },
  {
    fromState: "scholar_review",
    action: "return",
    toState: "rework",
    allowedRoles: ["scholar"],
    newOwnerRole: null, // clears owner — back to composer's queue
  },
  {
    fromState: "senior_review",
    action: "approve",
    toState: "approved",
    allowedRoles: ["senior_scholar"],
    newOwnerRole: null,
  },
  {
    fromState: "senior_review",
    action: "refer_to_admin",
    toState: "admin_review",
    allowedRoles: ["senior_scholar"],
    newOwnerRole: null,
  },
  {
    fromState: "senior_review",
    action: "return",
    toState: "rework",
    allowedRoles: ["senior_scholar"],
    newOwnerRole: null,
  },
  {
    fromState: "admin_review",
    action: "approve",
    toState: "approved",
    allowedRoles: [], // admin-only (always allowed below)
    newOwnerRole: null,
  },
  {
    fromState: "admin_review",
    action: "return",
    toState: "rework",
    allowedRoles: [], // admin-only
    newOwnerRole: null,
  },
  {
    fromState: "rework",
    action: "resubmit",
    toState: "scholar_review",
    allowedRoles: ["composer", "scholar"],
    allowCreator: true,
    newOwnerRole: "scholar",
  },
  {
    fromState: "approved",
    action: "publish",
    toState: "published",
    allowedRoles: [], // admin-only
    newOwnerRole: null,
  },
  {
    fromState: "approved",
    action: "unapprove",
    toState: "rework",
    allowedRoles: [], // admin-only
    newOwnerRole: null,
  },
  {
    fromState: "published",
    action: "unpublish",
    toState: "approved",
    allowedRoles: [], // admin-only
    newOwnerRole: null,
  },
];

// ============================================================
// Lookups
// ============================================================

/**
 * All actions available from a given state (regardless of who can do them).
 */
export function availableActionsFrom(state: WorkflowState): TransitionRule[] {
  return TRANSITIONS.filter((t) => t.fromState === state);
}

/**
 * Find a specific transition rule. Returns null if no such rule exists.
 */
export function findTransition(
  fromState: WorkflowState,
  action: TransitionAction
): TransitionRule | null {
  return (
    TRANSITIONS.find((t) => t.fromState === fromState && t.action === action) || null
  );
}

// ============================================================
// Authorisation
// ============================================================

export interface CanTransitionInput {
  fromState: WorkflowState;
  action: TransitionAction;
  userRole: ProjectRole;
  userId: number;
  questionCreatedBy: number;
}

export interface CanTransitionResult {
  allowed: boolean;
  reason?: string;
  rule?: TransitionRule;
}

/**
 * Decide whether a user can perform a transition.
 *
 * Logic:
 *   - Admins can do everything
 *   - Viewers can do nothing
 *   - Otherwise check the rule's allowedRoles, plus optional allowCreator
 */
export function canTransition(input: CanTransitionInput): CanTransitionResult {
  const rule = findTransition(input.fromState, input.action);
  if (!rule) {
    return { allowed: false, reason: `No transition '${input.action}' from state '${input.fromState}'` };
  }

  if (input.userRole === "admin") {
    return { allowed: true, rule };
  }

  if (input.userRole === "viewer") {
    return { allowed: false, reason: "Viewers cannot transition questions", rule };
  }

  if (rule.allowedRoles.includes(input.userRole)) {
    return { allowed: true, rule };
  }

  if (rule.allowCreator && input.userId === input.questionCreatedBy) {
    return { allowed: true, rule };
  }

  return {
    allowed: false,
    reason: `Role '${input.userRole}' cannot perform action '${input.action}' from state '${input.fromState}'`,
    rule,
  };
}

/**
 * For UI: return the list of actions this user is allowed to do from
 * the current state, with their human-readable labels.
 */
export interface AvailableAction {
  action: TransitionAction;
  toState: WorkflowState;
  label: string;
}

export function listAvailableActions(input: {
  fromState: WorkflowState;
  userRole: ProjectRole;
  userId: number;
  questionCreatedBy: number;
}): AvailableAction[] {
  const out: AvailableAction[] = [];
  for (const rule of availableActionsFrom(input.fromState)) {
    const result = canTransition({
      fromState: input.fromState,
      action: rule.action,
      userRole: input.userRole,
      userId: input.userId,
      questionCreatedBy: input.questionCreatedBy,
    });
    if (result.allowed) {
      out.push({
        action: rule.action,
        toState: rule.toState,
        label: ACTION_LABELS[rule.action],
      });
    }
  }
  return out;
}

// Human-readable button labels for each action
export const ACTION_LABELS: Record<TransitionAction, string> = {
  submit_for_scholar_review: "Submit for scholar review",
  approve_to_senior: "Approve → senior review",
  approve: "Approve",
  refer_to_admin: "Refer to admin",
  return: "Return for rework",
  resubmit: "Resubmit",
  publish: "Publish",
  unapprove: "Unapprove",
  unpublish: "Unpublish",
};

// Human-readable state labels (for UI display)
export const STATE_LABELS: Record<WorkflowState, string> = {
  draft: "Draft",
  scholar_review: "Scholar review",
  senior_review: "Senior review",
  admin_review: "Admin review",
  rework: "Rework",
  approved: "Approved",
  published: "Published",
};

export const ALL_STATES: WorkflowState[] = [
  "draft",
  "scholar_review",
  "senior_review",
  "admin_review",
  "rework",
  "approved",
  "published",
];
