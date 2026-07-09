/**
 * GET /api/v1/projects/[slug]/members
 *
 * Returns the list of active users with access to this project,
 * suitable for populating an "assign owner" dropdown.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireUser, exceptionToResponse } from "@/lib/api-helpers";
import { requireProjectAccess } from "@/lib/authz";
import { listProjectMembers } from "@/lib/transitions";

export async function GET(_req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const user = await requireUser();
    const access = await requireProjectAccess(user, params.slug);

    const members = await listProjectMembers(access.projectId);
    return NextResponse.json({ members });
  } catch (err) {
    return exceptionToResponse(err);
  }
}
