/**
 * /api/v1/projects/[slug]/lessons/[displayId]/transition   (G1)
 *
 *   POST { action, note? } → move the lesson through the SAME state
 *   machine answers use (src/lib/workflow.ts, unchanged).
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUserAndCsrf, exceptionToResponse } from "@/lib/api-helpers";
import { requireProjectAccess } from "@/lib/authz";
import { emitActivity } from "@/lib/activity";
import { transitionLesson } from "@/lib/lessons";
import type { TransitionAction } from "@/lib/workflow";

const Body = z.object({
  action: z.string(),
  note: z.string().optional(),
});

export async function POST(req: NextRequest, { params }: { params: { slug: string; displayId: string } }) {
  try {
    const user = await requireUserAndCsrf(req);
    const access = await requireProjectAccess(user, params.slug);
    const body = Body.parse(await req.json());
    const before = params.displayId;
    const lesson = await transitionLesson({
      projectId: access.projectId,
      displayId: before,
      action: body.action as TransitionAction,
      userRole: access.role!,
      userId: user.id,
      note: body.note,
    });
    emitActivity({
      userId: user.id,
      eventType: "state_transition",
      projectId: access.projectId,
      toState: lesson.state,
      detail: { kind: "lesson", displayId: lesson.displayId, action: body.action },
    });
    return NextResponse.json({ lesson });
  } catch (err) {
    return exceptionToResponse(err);
  }
}
