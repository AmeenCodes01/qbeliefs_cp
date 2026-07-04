/**
 * Layer 3 workflow smoke tests.
 *
 * Pure-logic tests of the state machine + authorisation. No DB required.
 * Run: npx tsx scripts/layer3-smoke-tests.ts
 */

import {
  canTransition,
  findTransition,
  availableActionsFrom,
  listAvailableActions,
  TRANSITIONS,
  type WorkflowState,
  type TransitionAction,
} from "../src/lib/workflow";

let pass = 0;
let fail = 0;

function expect(name: string, cond: boolean, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${name}`);
    pass++;
  } else {
    console.log(`  ✗ FAIL: ${name}${detail ? " — " + detail : ""}`);
    fail++;
  }
}

console.log("\n=== Layer 3 workflow state machine tests ===\n");

// ============ Structural sanity ============
console.log("\n-- Structural sanity --");
expect("Has at least 10 transition rules", TRANSITIONS.length >= 10);
expect(
  "All transitions have valid fromState",
  TRANSITIONS.every((t) =>
    ["draft", "scholar_review", "senior_review", "admin_review", "rework", "approved", "published"].includes(
      t.fromState
    )
  )
);
expect(
  "All transitions have valid toState",
  TRANSITIONS.every((t) =>
    ["draft", "scholar_review", "senior_review", "admin_review", "rework", "approved", "published"].includes(
      t.toState
    )
  )
);

// ============ Specific transition paths ============
console.log("\n-- Specific transitions exist --");
const specificPaths: Array<[WorkflowState, TransitionAction, WorkflowState]> = [
  ["draft", "submit_for_scholar_review", "scholar_review"],
  ["scholar_review", "approve_to_senior", "senior_review"],
  ["scholar_review", "return", "rework"],
  ["senior_review", "approve", "approved"],
  ["senior_review", "refer_to_admin", "admin_review"],
  ["senior_review", "return", "rework"],
  ["admin_review", "approve", "approved"],
  ["admin_review", "return", "rework"],
  ["rework", "resubmit", "scholar_review"],
  ["approved", "publish", "published"],
  ["approved", "unapprove", "rework"],
  ["published", "unpublish", "approved"],
];

for (const [from, action, to] of specificPaths) {
  const rule = findTransition(from, action);
  expect(
    `${from} --${action}--> ${to}`,
    rule !== null && rule.toState === to,
    rule ? `actual toState=${rule.toState}` : "rule not found"
  );
}

// ============ Authorization ============
console.log("\n-- Authorization --");

// admin can do anything
expect(
  "admin can submit draft",
  canTransition({
    fromState: "draft",
    action: "submit_for_scholar_review",
    userRole: "admin",
    userId: 1,
    questionCreatedBy: 2,
  }).allowed
);
expect(
  "admin can publish",
  canTransition({
    fromState: "approved",
    action: "publish",
    userRole: "admin",
    userId: 1,
    questionCreatedBy: 2,
  }).allowed
);
expect(
  "admin can unpublish",
  canTransition({
    fromState: "published",
    action: "unpublish",
    userRole: "admin",
    userId: 1,
    questionCreatedBy: 2,
  }).allowed
);

// viewer cannot do anything
expect(
  "viewer cannot submit draft",
  !canTransition({
    fromState: "draft",
    action: "submit_for_scholar_review",
    userRole: "viewer",
    userId: 1,
    questionCreatedBy: 2,
  }).allowed
);

// composer can submit own draft
expect(
  "composer can submit their own draft",
  canTransition({
    fromState: "draft",
    action: "submit_for_scholar_review",
    userRole: "composer",
    userId: 5,
    questionCreatedBy: 5,
  }).allowed
);

// composer can resubmit own rework
expect(
  "composer can resubmit own rework",
  canTransition({
    fromState: "rework",
    action: "resubmit",
    userRole: "composer",
    userId: 5,
    questionCreatedBy: 5,
  }).allowed
);

// scholar (not creator) can approve_to_senior in scholar_review
expect(
  "scholar approves in scholar_review even if not creator",
  canTransition({
    fromState: "scholar_review",
    action: "approve_to_senior",
    userRole: "scholar",
    userId: 9,
    questionCreatedBy: 5,
  }).allowed
);

// scholar cannot approve in senior_review
expect(
  "scholar cannot approve in senior_review",
  !canTransition({
    fromState: "senior_review",
    action: "approve",
    userRole: "scholar",
    userId: 9,
    questionCreatedBy: 5,
  }).allowed
);

// senior_scholar can approve in senior_review
expect(
  "senior_scholar approves in senior_review",
  canTransition({
    fromState: "senior_review",
    action: "approve",
    userRole: "senior_scholar",
    userId: 10,
    questionCreatedBy: 5,
  }).allowed
);

// senior_scholar cannot publish (admin only)
expect(
  "senior_scholar cannot publish (admin only)",
  !canTransition({
    fromState: "approved",
    action: "publish",
    userRole: "senior_scholar",
    userId: 10,
    questionCreatedBy: 5,
  }).allowed
);

// scholar can return from scholar_review
expect(
  "scholar can return from scholar_review",
  canTransition({
    fromState: "scholar_review",
    action: "return",
    userRole: "scholar",
    userId: 9,
    questionCreatedBy: 5,
  }).allowed
);

// composer cannot approve their own question
expect(
  "composer cannot approve their own draft",
  !canTransition({
    fromState: "scholar_review",
    action: "approve_to_senior",
    userRole: "composer",
    userId: 5,
    questionCreatedBy: 5,
  }).allowed
);

// ============ listAvailableActions ============
console.log("\n-- listAvailableActions for typical roles --");

const draftActionsForComposer = listAvailableActions({
  fromState: "draft",
  userRole: "composer",
  userId: 5,
  questionCreatedBy: 5,
});
expect(
  "composer sees submit_for_scholar_review action from draft",
  draftActionsForComposer.some((a) => a.action === "submit_for_scholar_review")
);

const scholarReviewForScholar = listAvailableActions({
  fromState: "scholar_review",
  userRole: "scholar",
  userId: 9,
  questionCreatedBy: 5,
});
expect(
  "scholar sees both approve_to_senior + return in scholar_review",
  scholarReviewForScholar.length === 2
);

const seniorReviewForAdmin = listAvailableActions({
  fromState: "senior_review",
  userRole: "admin",
  userId: 1,
  questionCreatedBy: 5,
});
expect(
  "admin sees all 3 actions in senior_review",
  seniorReviewForAdmin.length === 3
);

const publishedForScholar = listAvailableActions({
  fromState: "published",
  userRole: "scholar",
  userId: 9,
  questionCreatedBy: 5,
});
expect("scholar sees no actions on published", publishedForScholar.length === 0);

// ============ availableActionsFrom ============
console.log("\n-- availableActionsFrom --");
expect("draft has exactly 1 outgoing action", availableActionsFrom("draft").length === 1);
expect("scholar_review has exactly 2", availableActionsFrom("scholar_review").length === 2);
expect("senior_review has exactly 3", availableActionsFrom("senior_review").length === 3);
expect("published has exactly 1", availableActionsFrom("published").length === 1);

// ============ Bad inputs ============
console.log("\n-- Bad inputs --");
expect(
  "invalid action returns null",
  findTransition("draft", "publish" as TransitionAction) === null,
  "publish from draft should not exist"
);
expect(
  "viewer is denied with reason",
  canTransition({
    fromState: "draft",
    action: "submit_for_scholar_review",
    userRole: "viewer",
    userId: 1,
    questionCreatedBy: 1,
  }).reason !== undefined
);

console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
process.exit(fail > 0 ? 1 : 0);
