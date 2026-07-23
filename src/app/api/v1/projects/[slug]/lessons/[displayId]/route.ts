/**
 * /api/v1/projects/[slug]/lessons/[displayId]     (G1)
 *
 *   GET   → single lesson + availableActions
 *   PATCH → edit lesson fields (composer/scholar/senior_scholar/admin).
 *           Scholars editing directly IS the design: the reviewing
 *           teacher's wording wins — "درستی applied verbatim".
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, requireUserAndCsrf, exceptionToResponse, errorResponse } from "@/lib/api-helpers";
import { requireProjectAccess } from "@/lib/authz";
import { getLesson, updateLesson, lessonAvailableActions } from "@/lib/lessons";

const PatchSchema = z.object({
  titleUr: z.string().min(1).optional(),
  notesHtmlUr: z.string().nullish(),
  audioScriptUr: z.string().nullish(),
  submissionTaskUr: z.string().nullish(),
  glossaryJson: z.unknown().optional(),
  selfchecksJson: z.unknown().optional(),
});

const EDIT_ROLES = ["composer", "scholar", "senior_scholar", "admin"];

export async function GET(_req: NextRequest, { params }: { params: { slug: string; displayId: string } }) {
  try {
    const user = await requireUser();
    const access = await requireProjectAccess(user, params.slug);
    const lesson = await getLesson(access.projectId, params.displayId);
    if (!lesson) return errorResponse(404, "NOT_FOUND", "Lesson not found");
    return NextResponse.json({
      lesson: { ...lesson, availableActions: lessonAvailableActions(lesson, access.role!, user.id) },
      role: access.role,
    });
  } catch (err) {
    return exceptionToResponse(err);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: { slug: string; displayId: string } }) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);
    if (!EDIT_ROLES.includes(access.role ?? "")) {
      return errorResponse(403, "FORBIDDEN", "Role cannot edit lessons");
    }
    const patch = PatchSchema.parse(await req.json());
    const lesson = await updateLesson(access.projectId, params.displayId, patch);
    return NextResponse.json({ lesson });
  } catch (err) {
    return exceptionToResponse(err);
  }
}
