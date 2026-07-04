/**
 * /projects/[slug]/questions/new
 *
 * Compose a brand new question. Renders the QuestionEditor in "create" mode.
 */

import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { getProjectAccess, canCreateQuestion } from "@/lib/authz";
import { AppHeader } from "@/components/AppHeader";
import QuestionEditor, { blankInitial } from "@/components/QuestionEditor";

export default async function NewQuestionPage({ params }: { params: { slug: string } }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const access = await getProjectAccess(user, params.slug);
  if (!access) notFound();
  if (access.role === null || !canCreateQuestion(access.role)) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader user={user} />
        <main className="flex-1 max-w-2xl mx-auto px-6 py-10 text-center">
          <h1 className="font-serif text-2xl text-ink mb-2">No permission</h1>
          <p className="text-ink-soft">You can't create questions in this project.</p>
        </main>
      </div>
    );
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
          <span className="text-ink-soft">New question</span>
        </nav>

        <h1 className="font-serif text-3xl font-semibold text-ink mb-1">New question</h1>
        <p className="text-sm text-ink-faint mb-6">
          Will be created in <strong>draft</strong> state. A QB-XXXXX ID is assigned
          automatically.
        </p>

        <QuestionEditor mode="create" projectSlug={params.slug} initial={blankInitial} />
      </main>
    </div>
  );
}
