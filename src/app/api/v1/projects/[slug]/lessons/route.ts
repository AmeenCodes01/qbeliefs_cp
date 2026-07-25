/**
 * /api/v1/projects/[slug]/lessons          (G1)
 *
 *   GET  → list lessons with per-lesson availableActions for this user
 *   POST → create a lesson (composer/admin)
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { requireProjectAccess, canCreateQuestion } from "@/lib/authz";
import { emitActivity } from "@/lib/activity";
import { listLessons, createLesson, lessonAvailableActions } from "@/lib/lessons";

const CreateSchema = z.object({
  lessonNo: z.number().int().min(1),
  titleUr: z.string().min(1),
  notesHtmlUr: z.string().nullish(),
  audioScriptUr: z.string().nullish(),
  submissionTaskUr: z.string().nullish(),
  glossaryJson: z.unknown().optional(),
  selfchecksJson: z.unknown().optional(),
});

export async function GET(_req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const user = await requireUser();
    const access = await requireProjectAccess(user, params.slug);
    const lessons = await listLessons(access.projectId);
    return NextResponse.json({
      lessons: lessons.map((l) => ({
        ...l,
        availableActions: lessonAvailableActions(l, access.role!, user.id),
      })),
      role: access.role,
    });
  } catch (err) {
    return exceptionToResponse(err);
  }
}

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);
    if (!canCreateQuestion(access.role!)) {
      return errorResponse(403, "FORBIDDEN", "Role cannot create lessons");
    }
    const body = CreateSchema.parse(await req.json());
    const lesson = await createLesson(access.projectId, user.id, body);
    emitActivity({
      userId: user.id,
      eventType: "question_created",
      projectId: access.projectId,
      detail: { kind: "lesson", displayId: lesson.displayId, lessonNo: lesson.lessonNo },
    });
    return NextResponse.json({ lesson }, { status: 201 });
  } catch (err) {
    return exceptionToResponse(err);
  }
}
