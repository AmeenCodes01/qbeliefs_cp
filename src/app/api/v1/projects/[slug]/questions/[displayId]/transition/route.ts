/**
 * POST /api/v1/projects/[slug]/questions/[displayId]/transition
 *
 * Body: { action, note? }
 *
 * Performs a workflow state transition on the question's (single) answer.
 * Authorisation is enforced by the workflow rule set + project access.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { requireProjectAccess } from "@/lib/authz";
import { getQuestionByDisplayId } from "@/lib/questions";
import { performTransition, TransitionError } from "@/lib/transitions";

const Body = z.object({
  action: z.enum([
    "submit_for_scholar_review",
    "approve_to_senior",
    "approve",
    "refer_to_admin",
    "return",
    "resubmit",
    "publish",
    "unapprove",
    "unpublish",
  ]),
  note: z.string().max(2000).nullish(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { slug: string; displayId: string } }
) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    let body;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "BAD_JSON", "Invalid JSON body");
    }
    const parsed = Body.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        422,
        "VALIDATION",
        "Invalid input",
        parsed.error.flatten().fieldErrors as any
      );
    }

    // Look up the question + its single answer
    const q = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!q) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }

    try {
      const result = await performTransition({
        projectId: access.projectId,
        questionId: q.id,
        answerId: q.answer.id,
        action: parsed.data.action,
        actingUserId: user.id,
        actingUserRole: access.role!,
        note: parsed.data.note,
      });
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof TransitionError) {
        const status = err.code === "FORBIDDEN" ? 403 : err.code === "NOT_FOUND" ? 404 : 400;
        return errorResponse(status, err.code, err.message);
      }
      throw err;
    }
  } catch (err) {
    return exceptionToResponse(err);
  }
}
