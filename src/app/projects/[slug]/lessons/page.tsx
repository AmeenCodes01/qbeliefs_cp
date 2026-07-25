import LessonsPanel from "@/components/LessonsPanel";

/**
 * /projects/[slug]/lessons — G1 review & compose screen.
 * Server shell only; all data flows through the v1 lessons API so the
 * page works identically for composer, scholar, senior_scholar, admin.
 */
export default function LessonsPage({ params }: { params: { slug: string } }) {
  return <LessonsPanel slug={params.slug} />;
}
