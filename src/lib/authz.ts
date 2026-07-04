/**
 * Authorisation helpers.
 *
 * The permission model per CMS Design Spec v1.1:
 *
 *   - `admin` role (global): full access across all projects, all actions
 *   - All other roles: per-project via `user_project_roles` table
 *
 * Roles within a project:
 *   - `composer`: create/edit own drafts; can submit for review
 *   - `scholar` (junior): review/edit content in scholar_review state
 *   - `senior_scholar`: review/edit content in senior_review state;
 *     auto-granted on every new project
 *   - `viewer`: read-only
 *
 * Layer 2 only enforces the "can access this project" gate. Per-action
 * authorisation (e.g. "scholar can edit when state=scholar_review") lands
 * in Layer 3 when state transitions exist.
 */

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { projects, userProjectRoles, type users } from "@/db/schema";
import type { AuthenticatedUser } from "./session";

export type ProjectRole = "admin" | "composer" | "scholar" | "senior_scholar" | "viewer";

export interface ProjectAccess {
  projectId: number;
  projectSlug: string;
  projectName: string;
  /**
   * Effective role inside this project.
   * - If user.role === "admin", this is "admin" (global)
   * - Otherwise it's the user_project_roles.role value for this user+project
   * - null if no access
   */
  role: ProjectRole | null;
}

/**
 * Check what access (if any) a user has to a project (by slug).
 * Returns null if the project doesn't exist OR user has no access.
 */
export async function getProjectAccess(
  user: AuthenticatedUser,
  projectSlug: string
): Promise<ProjectAccess | null> {
  // Look up the project
  const projRows = await db
    .select({ id: projects.id, name: projects.nameEn, slug: projects.slug, isActive: projects.isActive })
    .from(projects)
    .where(eq(projects.slug, projectSlug))
    .limit(1);

  if (projRows.length === 0) return null;
  const proj = projRows[0];
  if (!proj.isActive) return null;

  // Admins always have access
  if (user.role === "admin") {
    return {
      projectId: proj.id,
      projectSlug: proj.slug,
      projectName: proj.name,
      role: "admin",
    };
  }

  // Look up explicit grant
  const grantRows = await db
    .select({ role: userProjectRoles.role })
    .from(userProjectRoles)
    .where(and(eq(userProjectRoles.userId, user.id), eq(userProjectRoles.projectId, proj.id)))
    .limit(1);

  if (grantRows.length === 0) {
    return {
      projectId: proj.id,
      projectSlug: proj.slug,
      projectName: proj.name,
      role: null,
    };
  }

  return {
    projectId: proj.id,
    projectSlug: proj.slug,
    projectName: proj.name,
    role: grantRows[0].role as ProjectRole,
  };
}

/**
 * Convenience: load access AND throw if the user can't access this project.
 * Use in API route handlers — call after getSessionUser().
 *
 * Throws an AuthError that route handlers should catch and return 403/404.
 */
export class AuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function requireProjectAccess(
  user: AuthenticatedUser,
  projectSlug: string
): Promise<ProjectAccess> {
  const access = await getProjectAccess(user, projectSlug);
  if (!access) {
    throw new AuthError(404, "PROJECT_NOT_FOUND", `Project not found: ${projectSlug}`);
  }
  if (access.role === null) {
    throw new AuthError(403, "NO_PROJECT_ACCESS", `No access to project ${projectSlug}`);
  }
  return access;
}

/**
 * For Layer 2: who can CREATE questions in this project?
 *
 * Per spec v1.1: admin, composer, scholar, senior_scholar all can
 * create draft questions. Viewer cannot.
 *
 * (In Layer 3 we tighten this — e.g., a scholar shouldn't normally
 * compose, but for now we keep it permissive while the org figures out
 * who actually composes.)
 */
export function canCreateQuestion(role: ProjectRole): boolean {
  return role !== "viewer";
}

/**
 * For Layer 2: who can EDIT a draft question?
 *
 * Permissive in Layer 2:
 *   - Admins: anything
 *   - The question's creator (any role): their own draft
 *   - Scholars and senior_scholars: any draft in their project
 *
 * Layer 3 tightens this based on workflow state.
 */
export function canEditQuestion(args: {
  userRole: ProjectRole;
  userId: number;
  questionCreatedBy: number;
}): boolean {
  if (args.userRole === "admin") return true;
  if (args.userRole === "viewer") return false;
  if (args.questionCreatedBy === args.userId) return true;
  if (args.userRole === "scholar" || args.userRole === "senior_scholar") return true;
  return false;
}

/**
 * For Layer 2: who can SOFT-DELETE a question?
 *
 * Conservative: only admins and the creator.
 */
export function canDeleteQuestion(args: {
  userRole: ProjectRole;
  userId: number;
  questionCreatedBy: number;
}): boolean {
  if (args.userRole === "admin") return true;
  if (args.questionCreatedBy === args.userId) return true;
  return false;
}
