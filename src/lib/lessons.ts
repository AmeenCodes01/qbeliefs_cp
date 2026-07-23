/**
 * Lesson CRUD + workflow service (G1).
 *
 * Mirrors questions.ts in spirit: business logic here, routes stay thin.
 * Deliberately uses raw SQL via db.execute() so NO existing drizzle
 * schema files are touched — this whole feature is additive. Folding
 * lessons into @/db/schema later is optional tidy-up, not required.
 *
 * The workflow state machine is reused from ./workflow VERBATIM —
 * same states, same transitions, same role rules as answers.
 */

import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { ValidationError } from "@/lib/questions";
import {
  type WorkflowState,
  type TransitionAction,
  canTransition,
  listAvailableActions,
  type AvailableAction,
} from "@/lib/workflow";
import type { ProjectRole } from "@/lib/authz";

export interface Lesson {
  id: number;
  projectId: number;
  displayId: string;
  lessonNo: number;
  titleUr: string;
  notesHtmlUr: string | null;
  audioScriptUr: string | null;
  submissionTaskUr: string | null;
  glossaryJson: unknown;
  selfchecksJson: unknown;
  state: WorkflowState;
  createdBy: number;
  currentOwner: number | null;
  lastUpdatedAt: string;
}

function rowToLesson(r: any): Lesson {
  const j = (v: any) => (typeof v === "string" ? JSON.parse(v) : v);
  return {
    id: r.id,
    projectId: r.project_id,
    displayId: r.display_id,
    lessonNo: r.lesson_no,
    titleUr: r.title_ur,
    notesHtmlUr: r.notes_html_ur,
    audioScriptUr: r.audio_script_ur,
    submissionTaskUr: r.submission_task_ur,
    glossaryJson: j(r.glossary_json),
    selfchecksJson: j(r.selfchecks_json),
    state: r.state,
    createdBy: r.created_by,
    currentOwner: r.current_owner,
    lastUpdatedAt: r.last_updated_at,
  };
}

async function rows(q: ReturnType<typeof sql>): Promise<any[]> {
  const res: any = await db.execute(q);
  // drizzle mysql2 execute returns [rows, fields]
  return Array.isArray(res) ? res[0] : res.rows ?? res;
}

export async function listLessons(projectId: number): Promise<Lesson[]> {
  const r = await rows(
    sql`SELECT * FROM lessons WHERE project_id = ${projectId} AND deleted_at IS NULL ORDER BY lesson_no`
  );
  return r.map(rowToLesson);
}

export async function getLesson(projectId: number, displayId: string): Promise<Lesson | null> {
  const r = await rows(
    sql`SELECT * FROM lessons WHERE project_id = ${projectId} AND display_id = ${displayId} AND deleted_at IS NULL LIMIT 1`
  );
  return r.length ? rowToLesson(r[0]) : null;
}

export interface LessonInput {
  lessonNo: number;
  titleUr: string;
  notesHtmlUr?: string | null;
  audioScriptUr?: string | null;
  submissionTaskUr?: string | null;
  glossaryJson?: unknown;
  selfchecksJson?: unknown;
}

function validate(input: Partial<LessonInput>) {
  const fields: Record<string, string> = {};
  if (input.titleUr !== undefined && !String(input.titleUr).trim())
    fields.titleUr = "Title (Urdu) is required";
  if (input.lessonNo !== undefined && (!Number.isInteger(input.lessonNo) || input.lessonNo < 1))
    fields.lessonNo = "lessonNo must be a positive integer";
  if (Object.keys(fields).length) throw new ValidationError(fields);
}

export async function createLesson(
  projectId: number,
  userId: number,
  input: LessonInput
): Promise<Lesson> {
  validate(input);
  const displayId = `DN-L${String(input.lessonNo).padStart(3, "0")}`;
  await db.execute(sql`
    INSERT INTO lessons
      (project_id, display_id, lesson_no, title_ur, notes_html_ur, audio_script_ur,
       submission_task_ur, glossary_json, selfchecks_json, created_by)
    VALUES
      (${projectId}, ${displayId}, ${input.lessonNo}, ${input.titleUr},
       ${input.notesHtmlUr ?? null}, ${input.audioScriptUr ?? null},
       ${input.submissionTaskUr ?? null},
       ${input.glossaryJson ? JSON.stringify(input.glossaryJson) : null},
       ${input.selfchecksJson ? JSON.stringify(input.selfchecksJson) : null},
       ${userId})
  `);
  const created = await getLesson(projectId, displayId);
  if (!created) throw new Error("create failed");
  return created;
}

export async function updateLesson(
  projectId: number,
  displayId: string,
  patch: Partial<LessonInput>
): Promise<Lesson> {
  validate(patch);
  const existing = await getLesson(projectId, displayId);
  if (!existing) throw new ValidationError({ displayId: "Lesson not found" });
  await db.execute(sql`
    UPDATE lessons SET
      title_ur           = ${patch.titleUr ?? existing.titleUr},
      notes_html_ur      = ${patch.notesHtmlUr !== undefined ? patch.notesHtmlUr : existing.notesHtmlUr},
      audio_script_ur    = ${patch.audioScriptUr !== undefined ? patch.audioScriptUr : existing.audioScriptUr},
      submission_task_ur = ${patch.submissionTaskUr !== undefined ? patch.submissionTaskUr : existing.submissionTaskUr},
      glossary_json      = ${patch.glossaryJson !== undefined ? JSON.stringify(patch.glossaryJson) : (existing.glossaryJson ? JSON.stringify(existing.glossaryJson) : null)},
      selfchecks_json    = ${patch.selfchecksJson !== undefined ? JSON.stringify(patch.selfchecksJson) : (existing.selfchecksJson ? JSON.stringify(existing.selfchecksJson) : null)}
    WHERE project_id = ${projectId} AND display_id = ${displayId} AND deleted_at IS NULL
  `);
  return (await getLesson(projectId, displayId))!;
}

export function lessonAvailableActions(
  lesson: Lesson,
  userRole: ProjectRole,
  userId: number
): AvailableAction[] {
  return listAvailableActions({
    fromState: lesson.state,
    userRole,
    userId,
    questionCreatedBy: lesson.createdBy,
  });
}

export async function transitionLesson(args: {
  projectId: number;
  displayId: string;
  action: TransitionAction;
  userRole: ProjectRole;
  userId: number;
  note?: string;
}): Promise<Lesson> {
  const lesson = await getLesson(args.projectId, args.displayId);
  if (!lesson) throw new ValidationError({ displayId: "Lesson not found" });

  const check = canTransition({
    fromState: lesson.state,
    action: args.action,
    userRole: args.userRole,
    userId: args.userId,
    questionCreatedBy: lesson.createdBy,
  });
  if (!check.allowed || !check.rule) {
    throw new ValidationError({ action: check.reason || "Transition not allowed" });
  }
  const rule = check.rule;

  // Resolve new owner per rule (first active user with the role in project),
  // matching the answers-workflow convention.
  let ownerSql;
  if (rule.newOwnerRole === undefined) {
    ownerSql = sql`current_owner = current_owner`;
  } else if (rule.newOwnerRole === null) {
    ownerSql = sql`current_owner = NULL`;
  } else {
    const cand = await rows(sql`
      SELECT upr.user_id FROM user_project_roles upr
      JOIN users u ON u.id = upr.user_id
      WHERE upr.project_id = ${args.projectId} AND upr.role = ${rule.newOwnerRole}
      ORDER BY upr.user_id LIMIT 1
    `);
    ownerSql = cand.length
      ? sql`current_owner = ${cand[0].user_id}`
      : sql`current_owner = NULL`;
  }

  const stamps =
    rule.toState === "approved"
      ? sql`, approved_at = NOW(), approved_by = ${args.userId}`
      : rule.toState === "published"
      ? sql`, published_at = NOW()`
      : sql``;

  await db.execute(sql`
    UPDATE lessons SET state = ${rule.toState}, ${ownerSql} ${stamps}
    WHERE id = ${lesson.id}
  `);
  await db.execute(sql`
    INSERT INTO lesson_state_transitions (lesson_id, from_state, to_state, transitioned_by, note)
    VALUES (${lesson.id}, ${lesson.state}, ${rule.toState}, ${args.userId}, ${args.note ?? null})
  `);
  return (await getLesson(args.projectId, args.displayId))!;
}
