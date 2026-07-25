/**
 * /api/v1/projects/[slug]/questions
 *
 *   GET  → list questions with filters + pagination
 *   POST → create a new question (auto-creates one answer per phase-1 invariant)
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { requireProjectAccess, canCreateQuestion, AuthError } from "@/lib/authz";
import { listQuestions, createQuestion } from "@/lib/questions";
import { emitActivity } from "@/lib/activity";

const ListQuery = z.object({
  state: z.string().optional(),
  category: z.string().optional(),
  q: z.string().optional(),
  owner: z.coerce.number().optional(),
  mine: z.coerce.boolean().optional(),
  updated_after: z.string().optional(),
  updated_before: z.string().optional(),
  page: z.coerce.number().min(1).optional(),
  per_page: z.coerce.number().min(10).max(100).optional(),
});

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

const CreateBody = z.object({
  questionUr: z.string().min(1).max(2000),
  questionEn: z.string().max(2000).nullish(),
  shortAnswerUr: z.string().nullish(),
  shortAnswerEn: z.string().nullish(),
  categorySlug: z.string().max(64).nullish(),
  categoryUr: z.string().max(255).nullish(),
  categoryEn: z.string().max(255).nullish(),
  evidenceBlocks: z.array(EvidenceBlockSchema).optional(),
  variations: z.array(VariationSchema).optional(),
});

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const user = await requireUser();
    const access = await requireProjectAccess(user, params.slug);

    const qp = ListQuery.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!qp.success) {
      return errorResponse(422, "VALIDATION", "Invalid query parameters", qp.error.flatten().fieldErrors as any);
    }

    const parseDate = (s: string | undefined) => {
      if (!s) return undefined;
      const d = new Date(s);
      return isNaN(d.getTime()) ? undefined : d;
    };

    const result = await listQuestions({
      projectId: access.projectId,
      state: qp.data.state,
      categorySlug: qp.data.category,
      searchText: qp.data.q,
      ownerId: qp.data.owner,
      mineOnlyForUserId: qp.data.mine ? user.id : undefined,
      updatedAfter: parseDate(qp.data.updated_after),
      updatedBefore: parseDate(qp.data.updated_before),
      page: qp.data.page,
      perPage: qp.data.per_page,
    });

    return NextResponse.json(result);
  } catch (err) {
    return exceptionToResponse(err);
  }
}

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);

    if (!canCreateQuestion(access.role!)) {
      throw new AuthError(403, "FORBIDDEN", "You don't have permission to create questions in this project");
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "BAD_JSON", "Invalid JSON body");
    }

    const parsed = CreateBody.safeParse(body);
    if (!parsed.success) {
      return errorResponse(422, "VALIDATION", "Invalid input", parsed.error.flatten().fieldErrors as any);
    }

    const result = await createQuestion({
      projectId: access.projectId,
      createdBy: user.id,
      ...parsed.data,
    });

    emitActivity({
      userId: user.id,
      eventType: "question_created",
      projectId: access.projectId,
      answerId: result.answerId,
    });

    return NextResponse.json(
      {
        id: result.id,
        displayId: result.displayId,
        answerId: result.answerId,
      },
      { status: 201 }
    );
  } catch (err) {
    return exceptionToResponse(err);
  }
}
