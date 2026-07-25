/**
 * PATCH /api/v1/projects/[slug]/questions/[displayId]/flags/[flagId]
 *
 * Body: {
 *   resolutionAction: "accepted"|"edited"|"returned"|"admin_referral",
 *   resolutionNote?: string
 * }
 *
 * Resolves an open flag. Idempotent only for already-resolved flags
 * (returns 404 if the flag is already resolved).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { AuthError, requireProjectAccess } from "@/lib/authz";
import { getQuestionByDisplayId } from "@/lib/questions";
import { resolveFlag, FlagError } from "@/lib/flags";

const Body = z.object({
  resolutionAction: z.enum(["accepted", "edited", "returned", "admin_referral"]),
  resolutionNote: z.string().max(8000).nullish(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { slug: string; displayId: string; flagId: string } }
) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    if (access.role === "viewer") {
      throw new AuthError(403, "FORBIDDEN", "Viewers cannot resolve flags");
    }

    // Verify the question exists in this project (defensive)
    const q = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!q) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }

    const flagId = Number(params.flagId);
    if (!Number.isFinite(flagId)) {
      return errorResponse(404, "FLAG_NOT_FOUND", `Flag not found: ${params.flagId}`);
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

    try {
      await resolveFlag({
        flagId,
        resolvedBy: user.id,
        resolutionAction: parsed.data.resolutionAction,
        resolutionNote: parsed.data.resolutionNote,
      });
      return NextResponse.json({ ok: true });
    } catch (err) {
      if (err instanceof FlagError) {
        const status = err.code === "NOT_FOUND" ? 404 : 400;
        return errorResponse(status, err.code, err.message);
      }
      throw err;
    }
  } catch (err) {
    return exceptionToResponse(err);
  }
}
