/**
 * GET  /api/v1/projects/[slug]/questions/[displayId]/flags
 *   → list all flags on this question
 *
 * POST /api/v1/projects/[slug]/questions/[displayId]/flags
 *   → raise a new flag
 *
 * Body for POST: {
 *   severity: "LOW"|"MEDIUM"|"HIGH"|"CRITICAL",
 *   category: string,
 *   targetSection?: string,
 *   originalText?: string,
 *   suggestionText?: string,
 *   rationale: string
 * }
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { AuthError, requireProjectAccess } from "@/lib/authz";
import { getQuestionByDisplayId } from "@/lib/questions";
import { createFlag, listFlagsForQuestion, FlagError } from "@/lib/flags";

const CreateBody = z.object({
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  category: z.string().min(1).max(64),
  targetSection: z.string().max(32).nullish(),
  originalText: z.string().max(8000).nullish(),
  suggestionText: z.string().max(8000).nullish(),
  rationale: z.string().min(1).max(8000),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: { slug: string; displayId: string } }
) {
  try {
    const user = await requireUser();
    const access = await requireProjectAccess(user, params.slug);

    const q = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!q) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }
    const items = await listFlagsForQuestion(q.id);
    return NextResponse.json({ items });
  } catch (err) {
    return exceptionToResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { slug: string; displayId: string } }
) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    if (access.role === "viewer") {
      throw new AuthError(403, "FORBIDDEN", "Viewers cannot raise flags");
    }

    const q = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!q) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "BAD_JSON", "Invalid JSON body");
    }
    const parsed = CreateBody.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        422,
        "VALIDATION",
        "Invalid input",
        parsed.error.flatten().fieldErrors as any
      );
    }

    try {
      const result = await createFlag({
        questionId: q.id,
        answerId: q.answer.id,
        ...parsed.data,
        raisedBy: user.id,
      });
      return NextResponse.json({ id: result.id }, { status: 201 });
    } catch (err) {
      if (err instanceof FlagError) {
        const status = err.code === "VALIDATION" ? 422 : err.code === "NOT_FOUND" ? 404 : 400;
        return errorResponse(status, err.code, err.message);
      }
      throw err;
    }
  } catch (err) {
    return exceptionToResponse(err);
  }
}
