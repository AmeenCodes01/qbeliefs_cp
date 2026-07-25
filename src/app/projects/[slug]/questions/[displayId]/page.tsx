/**
 * /projects/[slug]/questions/[displayId]
 *
 * Layer 3 version: adds workflow actions, flags panel, transition history.
 */

import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { users } from "@/db/schema";
import { getSessionUser } from "@/lib/session";
import { getProjectAccess, canEditQuestion, canDeleteQuestion } from "@/lib/authz";
import { getQuestionByDisplayId } from "@/lib/questions";
import { listAvailableActions, type WorkflowState, STATE_LABELS } from "@/lib/workflow";
import { getTransitionHistory } from "@/lib/transitions";
import { listFlagsForQuestion } from "@/lib/flags";
import { AppHeader } from "@/components/AppHeader";
import DeleteButton from "./DeleteButton";
import WorkflowActions from "@/components/WorkflowActions";
import FlagsPanel from "@/components/FlagsPanel";
import OwnerControl from "@/components/OwnerControl";

export default async function QuestionDetailPage({
  params,
}: {
  params: { slug: string; displayId: string };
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

  const q = await getQuestionByDisplayId(access.projectId, params.displayId);
  if (!q) notFound();

  const canEdit = canEditQuestion({
    userRole: access.role,
    userId: user.id,
    questionCreatedBy: q.createdBy,
  });
  const canDelete = canDeleteQuestion({
    userRole: access.role,
    userId: user.id,
    questionCreatedBy: q.createdBy,
  });

  // Workflow actions available to this user from current state
  const availableActions = listAvailableActions({
    fromState: q.answer.state as WorkflowState,
    userRole: access.role,
    userId: user.id,
    questionCreatedBy: q.createdBy,
  });

  // Transition history
  const history = await getTransitionHistory(q.answer.id);

  // Flags
  const flagsList = await listFlagsForQuestion(q.id);
  const canRaiseFlag = access.role !== "viewer";
  const canResolveFlag = access.role !== "viewer";

  // Current owner display name (for OwnerControl)
  let currentOwnerName: string | null = null;
  if (q.answer.currentOwner) {
    const ownerRows = await db
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, q.answer.currentOwner))
      .limit(1);
    if (ownerRows.length > 0) currentOwnerName = ownerRows[0].displayName;
  }

  return (
    <div className="min-h-screen flex flex-col">
      <AppHeader user={user} />

      <main className="flex-1 max-w-4xl mx-auto px-6 py-8 w-full">
        <nav className="text-xs text-ink-faint uppercase tracking-widest mb-3">
          <Link href="/" className="text-ink-faint hover:text-accent no-underline">
            Home
          </Link>
          <span className="mx-2 opacity-50">/</span>
          <Link
            href={`/projects/${params.slug}/questions`}
            className="text-ink-faint hover:text-accent no-underline"
          >
            {access.projectName}
          </Link>
          <span className="mx-2 opacity-50">/</span>
          <span className="text-ink-soft">{q.displayId}</span>
        </nav>

        {/* Header */}
        <header className="pb-5 mb-6 border-b border-rule">
          <div className="flex items-baseline justify-between gap-3 mb-3 flex-wrap">
            <span className="font-mono text-xs text-accent-gold font-semibold tracking-widest">
              {q.displayId}
            </span>
            <span
              className="text-[10px] uppercase tracking-wider font-medium px-2 py-0.5 rounded"
              style={{
                background: "rgba(124, 74, 45, 0.1)",
                color: "var(--color-accent)",
              }}
            >
              {STATE_LABELS[q.answer.state as WorkflowState] || q.answer.state}
            </span>
          </div>
          {q.questionUr && (
            <h1 className="urdu text-[26px] text-ink leading-[1.7] mb-2">{q.questionUr}</h1>
          )}
          {q.questionEn && <p className="text-base text-ink-soft italic">{q.questionEn}</p>}

          {(q.categoryUr || q.categoryEn) && (
            <div className="mt-3 text-xs text-ink-faint">
              <span className="uppercase tracking-wider">Category:</span>{" "}
              {q.categoryUr && <span className="urdu inline">{q.categoryUr}</span>}
              {q.categoryEn && <span> · {q.categoryEn}</span>}
            </div>
          )}
        </header>

        {/* Edit / Delete buttons */}
        <div className="mb-6 flex gap-2 flex-wrap">
          {canEdit && (
            <Link
              href={`/projects/${params.slug}/questions/${q.displayId}/edit`}
              className="bg-accent text-paper px-4 py-1.5 rounded text-sm font-medium no-underline hover:bg-ink transition-colors"
            >
              Edit
            </Link>
          )}
          {canDelete && (
            <DeleteButton projectSlug={params.slug} displayId={q.displayId} />
          )}
        </div>

        {/* Workflow actions */}
        <WorkflowActions
          projectSlug={params.slug}
          displayId={q.displayId}
          currentState={q.answer.state as WorkflowState}
          availableActions={availableActions}
        />

        {/* Owner (read-only for non-admins; reassignable inline for admins) */}
        <div className="mb-6">
          {access.role === "admin" ? (
            <OwnerControl
              projectSlug={params.slug}
              displayId={q.displayId}
              currentOwnerId={q.answer.currentOwner}
              currentOwnerName={currentOwnerName}
            />
          ) : (
            <div className="text-sm text-ink-soft">
              <span className="text-ink-faint uppercase tracking-wider text-[10px] font-semibold mr-2">Owner:</span>
              {currentOwnerName || <em className="text-ink-faint">unassigned</em>}
            </div>
          )}
        </div>

        {/* Short answer */}
        {q.answer.shortAnswerUr && (
          <section
            className="p-5 mb-6 rounded border-r-4"
            style={{
              background: "var(--color-paper-warm)",
              borderColor: "var(--color-accent-gold)",
            }}
          >
            <h2 className="text-xs uppercase tracking-widest text-accent font-semibold mb-2 urdu">
              مختصر جواب
            </h2>
            <div className="urdu text-[18px] text-ink leading-loose">{q.answer.shortAnswerUr}</div>
            {q.answer.shortAnswerEn && (
              <div className="text-base text-ink-soft italic mt-3 pt-3 border-t border-dotted border-rule">
                {q.answer.shortAnswerEn}
              </div>
            )}
          </section>
        )}

        {/* Evidence blocks */}
        {q.evidenceBlocks.length > 0 && (
          <section className="mb-8">
            <h2 className="font-serif text-lg font-semibold text-ink mb-4">
              Evidence ({q.evidenceBlocks.length})
            </h2>
            {q.evidenceBlocks.map((eb, i) => (
              <div key={eb.id} className="mb-6 pb-6 border-b border-rule last:border-b-0">
                <div className="flex items-baseline gap-3 mb-3">
                  <div className="text-xs uppercase tracking-widest text-accent font-semibold">
                    Block {i + 1}
                  </div>
                  {eb.ayahRefPretty && (
                    <div className="text-xs text-ink-faint italic">{eb.ayahRefPretty}</div>
                  )}
                </div>

                {eb.arabicText && (
                  <div
                    className="p-5 mb-3 rounded"
                    style={{
                      background: "var(--color-paper-warm)",
                      borderTop: "1px solid var(--color-accent-gold)",
                    }}
                  >
                    <div className="urdu text-xl text-ink leading-loose">{eb.arabicText}</div>
                  </div>
                )}

                {eb.translationUr && (
                  <div className="p-3 mb-3 border border-dotted border-rule rounded">
                    <div className="text-[10px] uppercase tracking-wider text-ink-faint font-semibold mb-1.5">
                      Translation
                      {eb.translationSource && (
                        <span className="italic"> — {eb.translationSource}</span>
                      )}
                    </div>
                    <div className="urdu text-base text-ink leading-loose">{eb.translationUr}</div>
                  </div>
                )}

                {eb.tafseerUr && (
                  <div className="p-3">
                    <div className="text-[10px] uppercase tracking-wider text-accent font-semibold mb-2">
                      Tafseer
                      {eb.tafseerSourceUr && (
                        <span className="italic"> — {eb.tafseerSourceUr}</span>
                      )}
                    </div>
                    <div className="urdu text-base text-ink leading-loose whitespace-pre-wrap">
                      {eb.tafseerUr}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </section>
        )}

        {/* Variations */}
        {q.variations.length > 0 && (
          <section className="mb-8 pt-6 border-t border-rule">
            <h2 className="font-serif text-lg font-semibold text-ink mb-3">
              Variations ({q.variations.length})
            </h2>
            <ul className="space-y-2">
              {q.variations.map((v) => (
                <li key={v.id} className="p-3 bg-paper border border-rule rounded">
                  <div className="urdu text-base text-ink leading-loose">{v.textUr}</div>
                  {v.variationType && (
                    <div className="text-[10px] uppercase tracking-wider text-ink-faint mt-1">
                      {v.variationType}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Flags */}
        <FlagsPanel
          projectSlug={params.slug}
          displayId={q.displayId}
          flags={flagsList}
          canRaise={canRaiseFlag}
          canResolve={canResolveFlag}
        />

        {/* Transition history */}
        {history.length > 0 && (
          <section className="mb-8 pt-6 border-t border-rule">
            <h2 className="font-serif text-lg font-semibold text-ink mb-3">History</h2>
            <ul className="space-y-1.5">
              {history.map((h) => (
                <li
                  key={h.id}
                  className="text-xs text-ink-soft flex flex-wrap gap-2 items-center"
                >
                  <span className="text-ink-faint min-w-[140px]">
                    {h.transitionedAt && new Date(h.transitionedAt).toLocaleString()}
                  </span>
                  <span className="font-mono">
                    {h.fromState ? `${h.fromState} → ` : ""}
                    <strong>{h.toState}</strong>
                  </span>
                  <span>by {h.transitionedByName}</span>
                  {h.note && <span className="italic text-ink-faint">— {h.note}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Metadata footer */}
        <footer className="text-xs text-ink-faint border-t border-rule pt-4 flex flex-wrap gap-x-4 gap-y-1">
          {q.createdAt && <span>Created {new Date(q.createdAt).toLocaleString()}</span>}
          {q.lastUpdatedAt && <span>Updated {new Date(q.lastUpdatedAt).toLocaleString()}</span>}
        </footer>
      </main>
    </div>
  );
}
