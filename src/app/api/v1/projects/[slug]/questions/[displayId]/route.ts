/**
 * /api/v1/projects/[slug]/questions/[displayId]
 *
 *   GET    → full question detail (with single answer + evidence blocks + variations)
 *   PATCH  → update fields (and/or replace evidence_blocks and variations)
 *   DELETE → soft-delete
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { requireProjectAccess, canEditQuestion, canDeleteQuestion, AuthError } from "@/lib/authz";
import { getQuestionByDisplayId, updateQuestion, softDeleteQuestion } from "@/lib/questions";

const EvidenceBlockSchema = z.object({
  arabicText: z.string().nullish(),
  ayahRefPretty: z.string().nullish(),
  surahNumber: z.number().nullish(),
  ayahNumber: z.number().nullish(),
  translationUr: z.string().nullish(),
  translationEn: z.string().nullish(),
  translationSource: z.string().nullish(),
  tafseerUr: z.string().nullish(),
  tafseerEn: z.string().nullish(),
  tafseerSourceUr: z.string().nullish(),
  tafseerSourceEn: z.string().nullish(),
});

const VariationSchema = z.object({
  variationType: z.string().nullish(),
  textUr: z.string().nullish(),
  textEn: z.string().nullish(),
});

const PatchBody = z.object({
  questionUr: z.string().min(1).max(2000).optional(),
  questionEn: z.string().max(2000).nullish(),
  shortAnswerUr: z.string().nullish(),
  shortAnswerEn: z.string().nullish(),
  categorySlug: z.string().max(64).nullish(),
  categoryUr: z.string().max(255).nullish(),
  categoryEn: z.string().max(255).nullish(),
  evidenceBlocks: z.array(EvidenceBlockSchema).optional(),
  variations: z.array(VariationSchema).optional(),
});

export async function GET(_req: NextRequest, { params }: { params: { slug: string; displayId: string } }) {
  try {
    const user = await requireUser();
    const access = await requireProjectAccess(user, params.slug);

    const q = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!q) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }
    return NextResponse.json({ question: q });
  } catch (err) {
    return exceptionToResponse(err);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: { slug: string; displayId: string } }) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    const existing = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!existing) {
      return errorResponse(404, "QUESTION_NOT_FOUND", `Question not found: ${params.displayId}`);
    }

    if (!canEditQuestion({ userRole: access.role!, userId: user.id, questionCreatedBy: existing.createdBy })) {
      throw new AuthError(403, "FORBIDDEN", "You don't have permission to edit this question");
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "BAD_JSON", "Invalid JSON body");
    }

    const parsed = PatchBody.safeParse(body);
    if (!parsed.success) {
      return errorResponse(422, "VALIDATION", "Invalid input", parsed.error.flatten().fieldErrors as any);
    }

    await updateQuestion(access.projectId, params.displayId, parsed.data);

    // Return the updated record
    const updated = await getQuestionByDisplayId(access.projectId, params.displayId);
    return NextResponse.json({ question: updated });
  } catch (err) {
    return exceptionToResponse(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { slug: string; displayId: string } }) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    const existing = await getQuestionByDisplayId(access.projectId, params.displayId);
    if (!existing) {
      // Idempotent — return 204 even if already gone
      return new NextResponse(null, { status: 204 });
    }

    if (!canDeleteQuestion({ userRole: access.role!, userId: user.id, questionCreatedBy: existing.createdBy })) {
      throw new AuthError(403, "FORBIDDEN", "You don't have permission to delete this question");
    }

    await softDeleteQuestion(access.projectId, params.displayId);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return exceptionToResponse(err);
  }
}
