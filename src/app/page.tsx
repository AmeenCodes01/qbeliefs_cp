/**
 * Home / dashboard page (Layer 3).
 *
 * Shows:
 *   - Inbox: questions waiting on this user
 *   - Projects: list of accessible projects with per-state counts
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { projects, userProjectRoles } from "@/db/schema";
import { getSessionUser } from "@/lib/session";
import { getInboxForUser, getStateCountsForProject } from "@/lib/inbox";
import { STATE_LABELS, type WorkflowState } from "@/lib/workflow";
import { AppHeader } from "@/components/AppHeader";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  // Look up projects this user can access
  let userProjects: Array<{ id: number; slug: string; name: string; role: string }> = [];

  if (user.role === "admin") {
    const rows = await db
      .select({ id: projects.id, slug: projects.slug, name: projects.nameEn })
      .from(projects)
      .where(eq(projects.isActive, true));
    userProjects = rows.map((r) => ({ ...r, role: "admin" }));
  } else {
    const rows = await db
      .select({
        id: projects.id,
        slug: projects.slug,
        name: projects.nameEn,
        role: userProjectRoles.role,
      })
      .from(userProjectRoles)
      .innerJoin(projects, eq(projects.id, userProjectRoles.projectId))
      .where(and(eq(userProjectRoles.userId, user.id), eq(projects.isActive, true)));
    userProjects = rows.map((r) => ({ ...r, role: r.role }));
  }

  // Inbox + per-project counts (only for first project for now; UI can later
  // show counts per-project if there are multiple)
  const inbox = await getInboxForUser(user.id, user.role, 20);
  const projectCounts: Record<number, Record<WorkflowState, number>> = {};
  for (const p of userProjects) {
    projectCounts[p.id] = await getStateCountsForProject(p.id);
  }

  return (
    <div className="min-h-screen flex flex-col">
      <AppHeader user={user} />

      <main className="flex-1 max-w-6xl mx-auto px-6 py-10 w-full">
        <h1 className="font-serif text-3xl font-semibold text-ink mb-2">
          Welcome, {user.displayName}
        </h1>
        <p className="text-ink-soft mb-8">Editorial workspace</p>

        {/* Inbox */}
        <section className="mb-10">
          <h2 className="font-serif text-xl font-semibold text-ink mb-4">
            Inbox{" "}
            <span className="text-sm text-ink-faint font-normal">
              ({inbox.length} {inbox.length === 1 ? "item" : "items"} awaiting your action)
            </span>
          </h2>
          {inbox.length === 0 ? (
            <div className="p-5 bg-paper-warm border border-dashed border-rule rounded text-center italic text-ink-faint">
              Nothing waiting on you. ✓
            </div>
          ) : (
            <ul className="flex flex-col">
              {inbox.map((item, i) => {
                const firstClass = i === 0 ? "rounded-t" : "";
                const lastClass = i === inbox.length - 1 ? "border-b rounded-b" : "";
                return (
                  <li key={`${item.questionId}-${item.answerId}`}>
                    <Link
                      href={`/projects/${item.projectSlug}/questions/${item.displayId}`}
                      className={`flex items-start gap-4 p-4 bg-paper border border-rule border-b-0 no-underline hover:bg-paper-warm hover:border-accent transition-colors ${firstClass} ${lastClass}`}
                    >
                      <div className="font-mono text-xs text-accent-gold font-semibold tracking-wider min-w-[80px] flex-shrink-0 pt-1">
                        {item.displayId}
                      </div>
                      <div className="flex-1 min-w-0">
                        {item.questionUr && (
                          <div className="urdu text-[16px] text-ink leading-[1.85] mb-1 line-clamp-2">
                            {item.questionUr}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] uppercase tracking-wider text-ink-faint">
                          <span
                            className="px-1.5 py-0.5 rounded font-semibold"
                            style={{
                              background: "rgba(124, 74, 45, 0.1)",
                              color: "var(--color-accent)",
                            }}
                          >
                            {STATE_LABELS[item.state]}
                          </span>
                          {/* Only show project name if user has access to more than one — single-project users don't need this clutter */}
                          {userProjects.length > 1 && (
                            <span className="text-ink-soft">{item.projectName}</span>
                          )}
                          {item.lastUpdatedAt && (
                            <span>updated {new Date(item.lastUpdatedAt).toLocaleDateString()}</span>
                          )}
                        </div>
                      </div>
                      <span className="text-accent flex-shrink-0">→</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Projects */}
        <section>
          <h2 className="font-serif text-xl font-semibold text-ink mb-4">Your projects</h2>
          {userProjects.length === 0 ? (
            <div className="p-5 bg-paper-warm border border-dashed border-rule rounded text-center italic text-ink-faint">
              No projects assigned. Contact an admin.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {userProjects.map((p) => {
                const counts = projectCounts[p.id] || ({} as Record<WorkflowState, number>);
                const total = Object.values(counts).reduce((a, b) => a + b, 0);
                return (
                  <li key={p.id}>
                    <Link
                      href={`/projects/${p.slug}/questions`}
                      className="block p-4 bg-paper border border-rule rounded-sm no-underline hover:border-accent hover:bg-paper-warm transition-colors"
                    >
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <div className="font-serif text-lg font-semibold text-ink">{p.name}</div>
                        <span
                          className="inline-block px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wider font-medium"
                          style={{
                            background: "rgba(124, 74, 45, 0.1)",
                            color: "var(--color-accent)",
                          }}
                        >
                          {p.role}
                        </span>
                      </div>
                      <div className="text-xs text-ink-faint flex flex-wrap gap-x-3 gap-y-1">
                        <span className="font-semibold text-ink">{total} questions</span>
                        {(Object.keys(counts) as WorkflowState[])
                          .filter((s) => counts[s] > 0)
                          .map((s) => (
                            <span key={s}>
                              {STATE_LABELS[s]}: <strong>{counts[s]}</strong>
                            </span>
                          ))}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
