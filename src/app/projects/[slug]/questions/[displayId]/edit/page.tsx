/**
 * /projects/[slug]/questions/[displayId]/edit
 *
 * Edit an existing question. Loads from DB server-side, hands off to
 * the QuestionEditor client component pre-filled.
 */

import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { getProjectAccess, canEditQuestion } from "@/lib/authz";
import { getQuestionByDisplayId } from "@/lib/questions";
import { AppHeader } from "@/components/AppHeader";
import QuestionEditor, { type QuestionFormInitial } from "@/components/QuestionEditor";

export default async function EditQuestionPage({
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

  if (!canEditQuestion({ userRole: access.role, userId: user.id, questionCreatedBy: q.createdBy })) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppHeader user={user} />
        <main className="flex-1 max-w-2xl mx-auto px-6 py-10 text-center">
          <h1 className="font-serif text-2xl text-ink mb-2">No permission</h1>
          <p className="text-ink-soft">You can't edit this question.</p>
          <Link
            href={`/projects/${params.slug}/questions/${q.displayId}`}
            className="inline-block mt-4 text-accent underline"
          >
            ← Back to question
          </Link>
        </main>
      </div>
    );
  }

  // Map DB shape → form shape (string-y for form fields)
  const initial: QuestionFormInitial = {
    questionUr: q.questionUr || "",
    questionEn: q.questionEn || "",
    shortAnswerUr: q.answer.shortAnswerUr || "",
    shortAnswerEn: q.answer.shortAnswerEn || "",
    categorySlug: q.categorySlug || "",
    categoryUr: q.categoryUr || "",
    categoryEn: q.categoryEn || "",
    evidenceBlocks: q.evidenceBlocks.length > 0
      ? q.evidenceBlocks.map((eb) => ({
          arabicText: eb.arabicText || "",
          ayahRefPretty: eb.ayahRefPretty || "",
          surahNumber: eb.surahNumber != null ? String(eb.surahNumber) : "",
          ayahNumber: eb.ayahNumber != null ? String(eb.ayahNumber) : "",
          translationUr: eb.translationUr || "",
          translationEn: eb.translationEn || "",
          translationSource: eb.translationSource || "",
          tafseerUr: eb.tafseerUr || "",
          tafseerEn: eb.tafseerEn || "",
          tafseerSourceUr: eb.tafseerSourceUr || "",
          tafseerSourceEn: eb.tafseerSourceEn || "",
        }))
      : [
          // Even an empty question gets one blank block
          {
            arabicText: "",
            ayahRefPretty: "",
            surahNumber: "",
            ayahNumber: "",
            translationUr: "",
            translationEn: "",
            translationSource: "",
            tafseerUr: "",
            tafseerEn: "",
            tafseerSourceUr: "",
            tafseerSourceEn: "",
          },
        ],
    variations: q.variations.map((v) => ({
      variationType: v.variationType || "phrasing",
      textUr: v.textUr || "",
      textEn: v.textEn || "",
    })),
  };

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
          <Link
            href={`/projects/${params.slug}/questions/${q.displayId}`}
            className="text-ink-faint hover:text-accent no-underline"
          >
            {q.displayId}
          </Link>
          <span className="mx-2 opacity-50">/</span>
          <span className="text-ink-soft">Edit</span>
        </nav>

        <h1 className="font-serif text-3xl font-semibold text-ink mb-1">
          Edit {q.displayId}
        </h1>
        <p className="text-sm text-ink-faint mb-6">
          Current state: <strong>{q.answer.state}</strong>. State transitions arrive in Layer 3.
        </p>

        <QuestionEditor
          mode="edit"
          projectSlug={params.slug}
          displayId={q.displayId}
          initial={initial}
        />
      </main>
    </div>
  );
}
