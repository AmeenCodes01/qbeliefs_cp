/**
 * /projects/[slug]/questions
 *
 * Layer 4: state quick-filter buttons (with counts), removable filter chips,
 * "mine only" toggle, date range. Still server-rendered with GET form
 * submissions for filters (no extra JS overhead).
 */

import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { getProjectAccess, canCreateQuestion } from "@/lib/authz";
import { listQuestions } from "@/lib/questions";
import { getStateCountsForProject } from "@/lib/inbox";
import { STATE_LABELS, ALL_STATES, type WorkflowState } from "@/lib/workflow";
import { AppHeader } from "@/components/AppHeader";

type SearchParams = {
  q?: string;
  state?: string;
  category?: string;
  owner?: string;
  mine?: string;
  updated_after?: string;
  updated_before?: string;
  page?: string;
};

export default async function QuestionsListPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: SearchParams;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const access = await getProjectAccess(user, params.slug);
  if (!access) notFound();
  if (access.role === null) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader user={user} />
        <main className="flex-1 max-w-2xl mx-auto px-6 py-10 text-center">
          <h1 className="font-serif text-2xl text-ink mb-2">No access</h1>
          <p className="text-ink-soft">You don't have access to this project.</p>
        </main>
      </div>
    );
  }

  const page = Math.max(1, Number(searchParams.page || 1));
  const mineFlag = searchParams.mine === "1" || searchParams.mine === "true";

  const parseDate = (s: string | undefined) => {
    if (!s) return undefined;
    const d = new Date(s);
    return isNaN(d.getTime()) ? undefined : d;
  };

  const result = await listQuestions({
    projectId: access.projectId,
    state: searchParams.state,
    categorySlug: searchParams.category,
    searchText: searchParams.q,
    ownerId: searchParams.owner ? Number(searchParams.owner) : undefined,
    mineOnlyForUserId: mineFlag ? user.id : undefined,
    updatedAfter: parseDate(searchParams.updated_after),
    updatedBefore: parseDate(searchParams.updated_before),
    page,
    perPage: 20,
  });

  // For quick-filter chips with counts
  const stateCounts = await getStateCountsForProject(access.projectId);
  const totalCount = Object.values(stateCounts).reduce((a, b) => a + b, 0);

  const totalPages = Math.max(1, Math.ceil(result.total / result.perPage));
  const baseHref = `/projects/${params.slug}/questions`;
  const qsFor = (overrides: Record<string, string | undefined>) => {
    const sp = new URLSearchParams();
    const merged = {
      q: searchParams.q,
      state: searchParams.state,
      category: searchParams.category,
      owner: searchParams.owner,
      mine: searchParams.mine,
      updated_after: searchParams.updated_after,
      updated_before: searchParams.updated_before,
      page: String(page),
      ...overrides,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v) sp.set(k, v);
    }
    const s = sp.toString();
    return s ? `${baseHref}?${s}` : baseHref;
  };

  // Active filters → "chip" representation for the UI
  type Chip = { label: string; clearHref: string };
  const activeFilters: Chip[] = [];
  if (searchParams.q) {
    activeFilters.push({
      label: `search: "${searchParams.q}"`,
      clearHref: qsFor({ q: undefined, page: "1" }),
    });
  }
  if (searchParams.state) {
    activeFilters.push({
      label: `state: ${STATE_LABELS[searchParams.state as WorkflowState] || searchParams.state}`,
      clearHref: qsFor({ state: undefined, page: "1" }),
    });
  }
  if (searchParams.category) {
    activeFilters.push({
      label: `category: ${searchParams.category}`,
      clearHref: qsFor({ category: undefined, page: "1" }),
    });
  }
  if (mineFlag) {
    activeFilters.push({
      label: `assigned to me`,
      clearHref: qsFor({ mine: undefined, page: "1" }),
    });
  }
  if (searchParams.owner) {
    activeFilters.push({
      label: searchParams.owner === "0" ? "unassigned" : `owner: user#${searchParams.owner}`,
      clearHref: qsFor({ owner: undefined, page: "1" }),
    });
  }
  if (searchParams.updated_after) {
    activeFilters.push({
      label: `updated after ${searchParams.updated_after}`,
      clearHref: qsFor({ updated_after: undefined, page: "1" }),
    });
  }
  if (searchParams.updated_before) {
    activeFilters.push({
      label: `updated before ${searchParams.updated_before}`,
      clearHref: qsFor({ updated_before: undefined, page: "1" }),
    });
  }

  return (
    <div className="min-h-screen flex flex-col">
      <AppHeader user={user} />

      <main className="flex-1 max-w-6xl mx-auto px-6 py-8 w-full">
        {/* Breadcrumb */}
        <nav className="text-xs text-ink-faint uppercase tracking-widest mb-3">
          <Link href="/" className="text-ink-faint hover:text-accent no-underline">
            Home
          </Link>
          <span className="mx-2 opacity-50">/</span>
          <span className="text-ink-soft">{access.projectName}</span>
        </nav>

        <div className="flex items-baseline justify-between gap-4 mb-6 pb-4 border-b border-rule">
          <div>
            <h1 className="font-serif text-3xl font-semibold text-ink leading-tight">
              {access.projectName}
            </h1>
            <p className="text-xs text-ink-faint uppercase tracking-widest mt-1">
              {result.total === totalCount
                ? `${totalCount} questions`
                : `${result.total} of ${totalCount} questions (filtered)`}
            </p>
          </div>
          {canCreateQuestion(access.role) && (
            <Link
              href={`/projects/${params.slug}/questions/new`}
              className="bg-accent text-paper px-4 py-2 rounded text-sm font-medium no-underline hover:bg-ink transition-colors"
            >
              + New question
            </Link>
          )}
        </div>

        {/* State quick-filter buttons */}
        <div className="mb-4 flex flex-wrap gap-1.5">
          <Link
            href={qsFor({ state: undefined, page: "1" })}
            className={`px-2.5 py-1 text-xs rounded border no-underline ${
              !searchParams.state
                ? "bg-accent text-paper border-accent"
                : "bg-paper text-ink-soft border-rule hover:border-accent"
            }`}
          >
            All <span className="opacity-70">({totalCount})</span>
          </Link>
          {ALL_STATES.map((s) => {
            const n = stateCounts[s] || 0;
            if (n === 0 && searchParams.state !== s) return null;
            const isActive = searchParams.state === s;
            return (
              <Link
                key={s}
                href={qsFor({ state: s, page: "1" })}
                className={`px-2.5 py-1 text-xs rounded border no-underline ${
                  isActive
                    ? "bg-accent text-paper border-accent"
                    : "bg-paper text-ink-soft border-rule hover:border-accent"
                }`}
              >
                {STATE_LABELS[s]} <span className="opacity-70">({n})</span>
              </Link>
            );
          })}
        </div>

        {/* "Mine only" toggle (only if user could plausibly own things) */}
        {access.role !== "viewer" && (
          <div className="mb-4">
            <Link
              href={qsFor({ mine: mineFlag ? undefined : "1", page: "1" })}
              className={`inline-block px-2.5 py-1 text-xs rounded border no-underline ${
                mineFlag
                  ? "bg-accent text-paper border-accent"
                  : "bg-paper text-ink-soft border-rule hover:border-accent"
              }`}
            >
              {mineFlag ? "✓ " : ""}Only items assigned to me
            </Link>
          </div>
        )}

        {/* Active filter chips */}
        {activeFilters.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-ink-faint font-semibold">
              Filters:
            </span>
            {activeFilters.map((chip, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-paper-warm border border-rule rounded"
              >
                {chip.label}
                <Link
                  href={chip.clearHref}
                  className="text-ink-faint hover:text-red-700 no-underline ml-1"
                  aria-label={`Clear ${chip.label}`}
                >
                  ✕
                </Link>
              </span>
            ))}
            <Link
              href={baseHref}
              className="text-xs text-ink-soft hover:text-accent no-underline ml-2"
            >
              Clear all
            </Link>
          </div>
        )}

        {/* Advanced filters (collapsible) — search + category + date range */}
        <details className="mb-6 p-4 bg-paper-warm border border-rule rounded">
          <summary className="cursor-pointer text-xs uppercase tracking-wider text-ink-soft font-semibold">
            Advanced search & date range
          </summary>
          <form method="get" className="mt-3">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ink-faint font-semibold mb-1">
                  Text search
                </label>
                <input
                  type="text"
                  name="q"
                  placeholder="Search Urdu/English text or QB-XXXXX…"
                  defaultValue={searchParams.q || ""}
                  className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ink-faint font-semibold mb-1">
                  Category slug
                </label>
                <input
                  type="text"
                  name="category"
                  placeholder="e.g. ilm-al-ghayb"
                  defaultValue={searchParams.category || ""}
                  className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ink-faint font-semibold mb-1">
                  Updated after
                </label>
                <input
                  type="date"
                  name="updated_after"
                  defaultValue={searchParams.updated_after || ""}
                  className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-ink-faint font-semibold mb-1">
                  Updated before
                </label>
                <input
                  type="date"
                  name="updated_before"
                  defaultValue={searchParams.updated_before || ""}
                  className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
            </div>
            {/* Preserve state/mine/owner across form submission */}
            {searchParams.state && (
              <input type="hidden" name="state" value={searchParams.state} />
            )}
            {searchParams.mine && (
              <input type="hidden" name="mine" value={searchParams.mine} />
            )}
            {searchParams.owner && (
              <input type="hidden" name="owner" value={searchParams.owner} />
            )}
            <div className="mt-3 flex gap-2">
              <button
                type="submit"
                className="px-4 py-2 bg-ink text-paper text-sm rounded hover:bg-accent transition-colors"
              >
                Apply
              </button>
            </div>
          </form>
        </details>

        {/* List */}
        {result.items.length === 0 ? (
          <div className="p-8 bg-paper-warm border border-dashed border-rule rounded text-center text-ink-faint italic">
            {activeFilters.length > 0
              ? "No questions match your filters."
              : "No questions yet. Click \"New question\" to create the first one."}
          </div>
        ) : (
          <ul className="flex flex-col">
            {result.items.map((q, i) => {
              const firstClass = i === 0 ? "rounded-t" : "";
              const lastClass = i === result.items.length - 1 ? "border-b rounded-b" : "";
              return (
                <li key={q.id}>
                  <Link
                    href={`/projects/${params.slug}/questions/${q.displayId}`}
                    className={`flex items-start gap-4 p-4 bg-paper border border-rule border-b-0 no-underline hover:bg-paper-warm hover:border-accent transition-colors ${firstClass} ${lastClass}`}
                  >
                    <div className="font-mono text-xs text-accent-gold font-semibold tracking-wider min-w-[80px] flex-shrink-0 pt-1">
                      {q.displayId}
                    </div>
                    <div className="flex-1 min-w-0">
                      {q.questionUr && (
                        <div className="urdu text-[17px] text-ink leading-[1.85] mb-1">
                          {q.questionUr}
                        </div>
                      )}
                      {q.questionEn && (
                        <div className="text-sm text-ink-soft italic line-clamp-1">
                          {q.questionEn}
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
                          {STATE_LABELS[q.answerState as WorkflowState] || q.answerState}
                        </span>
                        {q.categoryUr && <span>· {q.categoryUr}</span>}
                        {q.lastUpdatedAt && (
                          <span>
                            · updated {new Date(q.lastUpdatedAt).toLocaleDateString()}
                          </span>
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

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="mt-6 flex items-center justify-center gap-2 text-sm">
            {page > 1 && (
              <Link
                href={qsFor({ page: String(page - 1) })}
                className="px-3 py-1.5 border border-rule rounded text-ink-soft hover:border-accent hover:text-accent no-underline"
              >
                ← Previous
              </Link>
            )}
            <span className="text-ink-faint px-2">
              Page {page} of {totalPages}
            </span>
            {page < totalPages && (
              <Link
                href={qsFor({ page: String(page + 1) })}
                className="px-3 py-1.5 border border-rule rounded text-ink-soft hover:border-accent hover:text-accent no-underline"
              >
                Next →
              </Link>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
