/**
 * PATCH /api/v1/projects/[slug]/questions/[displayId]/owner
 *
 * Body: { ownerId: number | null }
 *
 * Manually reassigns the current_owner on this question's answer.
 * Admin-only. Logged as a state_transitions audit row.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { AuthError, requireProjectAccess } from "@/lib/authz";
import { getQuestionByDisplayId } from "@/lib/questions";
import { setAnswerOwner, TransitionError, listProjectMembers } from "@/lib/transitions";

const Body = z.object({
  ownerId: z.number().int().nullable(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { slug: string; displayId: string } }
) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    // Admin-only
    if (access.role !== "admin") {
      throw new AuthError(403, "FORBIDDEN", "Only admins can reassign question owners");
    }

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

    const q = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!q) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }

    // If ownerId is non-null, verify they're a project member (or admin)
    if (parsed.data.ownerId !== null) {
      const members = await listProjectMembers(access.projectId);
      if (!members.some(m => m.userId === parsed.data.ownerId)) {
        return errorResponse(
          422,
          "VALIDATION",
          "Selected user is not a member of this project",
          { ownerId: "Not a project member" }
        );
      }
    }

    try {
      const result = await setAnswerOwner({
        projectId: access.projectId,
        questionId: q.id,
        answerId: q.answer.id,
        newOwnerUserId: parsed.data.ownerId,
        actingUserId: user.id,
      });
      return NextResponse.json({ ok: true, previousOwner: result.previousOwner });
    } catch (err) {
      if (err instanceof TransitionError) {
        const status = err.code === "NOT_FOUND" ? 404 : 400;
        return errorResponse(status, err.code, err.message);
      }
      throw err;
    }
  } catch (err) {
    return exceptionToResponse(err);
  }
}
