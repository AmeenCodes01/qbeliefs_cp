"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/lib/client/api-fetch";

// ============================================================
// Types — matches the API contract for create/update
// ============================================================

export interface EvidenceBlockInput {
  arabicText: string;
  ayahRefPretty: string;
  surahNumber: string; // text in form, parsed before submit
  ayahNumber: string;
  translationUr: string;
  translationEn: string;
  translationSource: string;
  tafseerUr: string;
  tafseerEn: string;
  tafseerSourceUr: string;
  tafseerSourceEn: string;
}

export interface VariationInput {
  variationType: string;
  textUr: string;
  textEn: string;
}

export interface QuestionFormInitial {
  questionUr: string;
  questionEn: string;
  shortAnswerUr: string;
  shortAnswerEn: string;
  categorySlug: string;
  categoryUr: string;
  categoryEn: string;
  evidenceBlocks: EvidenceBlockInput[];
  variations: VariationInput[];
}

const emptyEB: EvidenceBlockInput = {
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
};

const emptyVar: VariationInput = {
  variationType: "phrasing",
  textUr: "",
  textEn: "",
};

export const blankInitial: QuestionFormInitial = {
  questionUr: "",
  questionEn: "",
  shortAnswerUr: "",
  shortAnswerEn: "",
  categorySlug: "",
  categoryUr: "",
  categoryEn: "",
  evidenceBlocks: [{ ...emptyEB }],
  variations: [],
};

// ============================================================
// Component
// ============================================================

interface Props {
  mode: "create" | "edit";
  projectSlug: string;
  displayId?: string; // required when mode === "edit"
  initial: QuestionFormInitial;
}

export default function QuestionEditor({ mode, projectSlug, displayId, initial }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<QuestionFormInitial>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function updateField<K extends keyof QuestionFormInitial>(key: K, value: QuestionFormInitial[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function updateEB(idx: number, patch: Partial<EvidenceBlockInput>) {
    setForm((f) => ({
      ...f,
      evidenceBlocks: f.evidenceBlocks.map((eb, i) => (i === idx ? { ...eb, ...patch } : eb)),
    }));
  }

  function addEB() {
    setForm((f) => ({ ...f, evidenceBlocks: [...f.evidenceBlocks, { ...emptyEB }] }));
  }

  function removeEB(idx: number) {
    setForm((f) => ({
      ...f,
      evidenceBlocks: f.evidenceBlocks.filter((_, i) => i !== idx),
    }));
  }

  function updateVar(idx: number, patch: Partial<VariationInput>) {
    setForm((f) => ({
      ...f,
      variations: f.variations.map((v, i) => (i === idx ? { ...v, ...patch } : v)),
    }));
  }

  function addVar() {
    setForm((f) => ({ ...f, variations: [...f.variations, { ...emptyVar }] }));
  }

  function removeVar(idx: number) {
    setForm((f) => ({ ...f, variations: f.variations.filter((_, i) => i !== idx) }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    // Build payload — drop empty evidence blocks, parse numbers
    const evidenceBlocks = form.evidenceBlocks
      .filter(
        (eb) =>
          eb.arabicText.trim() ||
          eb.translationUr.trim() ||
          eb.translationEn.trim() ||
          eb.tafseerUr.trim() ||
          eb.tafseerEn.trim()
      )
      .map((eb) => ({
        arabicText: eb.arabicText.trim() || null,
        ayahRefPretty: eb.ayahRefPretty.trim() || null,
        surahNumber: eb.surahNumber.trim() ? Number(eb.surahNumber) : null,
        ayahNumber: eb.ayahNumber.trim() ? Number(eb.ayahNumber) : null,
        translationUr: eb.translationUr.trim() || null,
        translationEn: eb.translationEn.trim() || null,
        translationSource: eb.translationSource.trim() || null,
        tafseerUr: eb.tafseerUr.trim() || null,
        tafseerEn: eb.tafseerEn.trim() || null,
        tafseerSourceUr: eb.tafseerSourceUr.trim() || null,
        tafseerSourceEn: eb.tafseerSourceEn.trim() || null,
      }));

    const variations = form.variations
      .filter((v) => v.textUr.trim() || v.textEn.trim())
      .map((v) => ({
        variationType: v.variationType.trim() || null,
        textUr: v.textUr.trim() || null,
        textEn: v.textEn.trim() || null,
      }));

    const payload = {
      questionUr: form.questionUr.trim(),
      questionEn: form.questionEn.trim() || null,
      shortAnswerUr: form.shortAnswerUr.trim() || null,
      shortAnswerEn: form.shortAnswerEn.trim() || null,
      categorySlug: form.categorySlug.trim() || null,
      categoryUr: form.categoryUr.trim() || null,
      categoryEn: form.categoryEn.trim() || null,
      evidenceBlocks,
      variations,
    };

    try {
      const url =
        mode === "create"
          ? `/api/v1/projects/${projectSlug}/questions`
          : `/api/v1/projects/${projectSlug}/questions/${displayId}`;
      const method = mode === "create" ? "POST" : "PATCH";

      const resp = await apiFetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));

      if (resp.ok) {
        const targetId = mode === "create" ? data.displayId : displayId;
        router.push(`/projects/${projectSlug}/questions/${targetId}`);
        router.refresh();
      } else {
        setError(data.error?.message || "Save failed");
        if (data.error?.fields) {
          setFieldErrors(data.error.fields);
        }
      }
    } catch (err: any) {
      setError(err?.message || "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded text-sm">{error}</div>
      )}

      {/* ============ Question text ============ */}
      <section className="bg-paper border border-rule rounded p-5">
        <h2 className="font-serif text-lg font-semibold text-ink mb-4">Question</h2>
        <div className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              Urdu text <span className="text-red-600">*</span>
            </label>
            <textarea
              required
              value={form.questionUr}
              onChange={(e) => updateField("questionUr", e.target.value)}
              dir="rtl"
              className="urdu w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none min-h-[80px]"
              placeholder="…سوال درج کریں"
            />
            {fieldErrors.questionUr && (
              <div className="text-xs text-red-600 mt-1">{fieldErrors.questionUr}</div>
            )}
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              English text <span className="text-ink-faint">(optional)</span>
            </label>
            <textarea
              value={form.questionEn}
              onChange={(e) => updateField("questionEn", e.target.value)}
              className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none min-h-[60px]"
              placeholder="Enter English translation of the question…"
            />
          </div>
        </div>
      </section>

      {/* ============ Short answer ============ */}
      <section className="bg-paper border border-rule rounded p-5">
        <h2 className="font-serif text-lg font-semibold text-ink mb-4">Short answer</h2>
        <div className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              Urdu
            </label>
            <textarea
              value={form.shortAnswerUr}
              onChange={(e) => updateField("shortAnswerUr", e.target.value)}
              dir="rtl"
              className="urdu w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none min-h-[80px]"
              placeholder="…مختصر جواب درج کریں"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              English <span className="text-ink-faint">(optional)</span>
            </label>
            <textarea
              value={form.shortAnswerEn}
              onChange={(e) => updateField("shortAnswerEn", e.target.value)}
              className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none min-h-[60px]"
              placeholder="Enter English translation of the short answer…"
            />
          </div>
        </div>
      </section>

      {/* ============ Category ============ */}
      <section className="bg-paper border border-rule rounded p-5">
        <h2 className="font-serif text-lg font-semibold text-ink mb-4">Category</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              Urdu name
            </label>
            <input
              type="text"
              value={form.categoryUr}
              onChange={(e) => updateField("categoryUr", e.target.value)}
              dir="rtl"
              className="urdu w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              English name
            </label>
            <input
              type="text"
              value={form.categoryEn}
              onChange={(e) => updateField("categoryEn", e.target.value)}
              className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
              Slug
            </label>
            <input
              type="text"
              value={form.categorySlug}
              onChange={(e) => updateField("categorySlug", e.target.value)}
              placeholder="e.g. isti-anat"
              className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none font-mono text-sm"
            />
          </div>
        </div>
      </section>

      {/* ============ Evidence blocks ============ */}
      <section className="bg-paper border border-rule rounded p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-serif text-lg font-semibold text-ink">
            Evidence blocks ({form.evidenceBlocks.length})
          </h2>
          <button
            type="button"
            onClick={addEB}
            className="text-xs px-3 py-1.5 border border-rule text-accent rounded hover:bg-paper-warm"
          >
            + Add evidence block
          </button>
        </div>
        <p className="text-xs text-ink-faint mb-4 italic">
          Each block holds one Qur'anic verse (Arabic), its Urdu translation, and the tafseer
          commentary on it. Empty blocks are dropped on save.
        </p>

        {form.evidenceBlocks.map((eb, i) => (
          <div key={i} className="border-t border-rule pt-4 mt-4 first:border-t-0 first:pt-0 first:mt-0">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-accent uppercase tracking-wider">
                Block {i + 1}
              </h3>
              {form.evidenceBlocks.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeEB(i)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Remove block
                </button>
              )}
            </div>

            {fieldErrors[`evidenceBlocks[${i}]`] && (
              <div className="text-xs text-red-600 mb-2">{fieldErrors[`evidenceBlocks[${i}]`]}</div>
            )}

            {/* Ayah reference */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_100px_100px] gap-3 mb-3">
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Ayah ref (pretty)</label>
                <input
                  type="text"
                  value={eb.ayahRefPretty}
                  onChange={(e) => updateEB(i, { ayahRefPretty: e.target.value })}
                  placeholder="البقرة 2:255"
                  className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Surah #</label>
                <input
                  type="number"
                  value={eb.surahNumber}
                  onChange={(e) => updateEB(i, { surahNumber: e.target.value })}
                  className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Ayah #</label>
                <input
                  type="number"
                  value={eb.ayahNumber}
                  onChange={(e) => updateEB(i, { ayahNumber: e.target.value })}
                  className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
            </div>

            {/* Arabic */}
            <div className="mb-3">
              <label className="block text-xs text-ink-faint font-medium mb-1">Arabic verse text</label>
              <textarea
                value={eb.arabicText}
                onChange={(e) => updateEB(i, { arabicText: e.target.value })}
                dir="rtl"
                className="urdu w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-base min-h-[60px]"
                placeholder="…آیتِ قرآنی کا متن"
              />
            </div>

            {/* Translation */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Translation (Urdu)</label>
                <textarea
                  value={eb.translationUr}
                  onChange={(e) => updateEB(i, { translationUr: e.target.value })}
                  dir="rtl"
                  className="urdu w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-sm min-h-[60px]"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Translation source</label>
                <input
                  type="text"
                  value={eb.translationSource}
                  onChange={(e) => updateEB(i, { translationSource: e.target.value })}
                  placeholder="e.g. کنزالایمان"
                  className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
            </div>

            {/* Tafseer */}
            <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-3">
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Tafseer (Urdu)</label>
                <textarea
                  value={eb.tafseerUr}
                  onChange={(e) => updateEB(i, { tafseerUr: e.target.value })}
                  dir="rtl"
                  className="urdu w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none text-sm min-h-[80px]"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Tafseer source (Urdu)</label>
                <input
                  type="text"
                  value={eb.tafseerSourceUr}
                  onChange={(e) => updateEB(i, { tafseerSourceUr: e.target.value })}
                  placeholder="e.g. تفسیر نعیمی"
                  className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* ============ Variations ============ */}
      <section className="bg-paper border border-rule rounded p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-serif text-lg font-semibold text-ink">
            Variations ({form.variations.length})
          </h2>
          <button
            type="button"
            onClick={addVar}
            className="text-xs px-3 py-1.5 border border-rule text-accent rounded hover:bg-paper-warm"
          >
            + Add variation
          </button>
        </div>
        <p className="text-xs text-ink-faint mb-4 italic">
          Alternative phrasings of the same question. Useful for SEO and discoverability.
        </p>

        {form.variations.length === 0 && (
          <div className="text-center text-ink-faint italic text-sm py-4">No variations yet.</div>
        )}

        {form.variations.map((v, i) => (
          <div key={i} className="border-t border-rule pt-3 mt-3 first:border-t-0 first:pt-0 first:mt-0">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-accent uppercase tracking-wider">
                Variation {i + 1}
              </h3>
              <button
                type="button"
                onClick={() => removeVar(i)}
                className="text-xs text-red-600 hover:underline"
              >
                Remove
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_120px] gap-3 mb-2">
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Urdu text</label>
                <input
                  type="text"
                  value={v.textUr}
                  onChange={(e) => updateVar(i, { textUr: e.target.value })}
                  dir="rtl"
                  className="urdu w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-faint font-medium mb-1">Type</label>
                <select
                  value={v.variationType}
                  onChange={(e) => updateVar(i, { variationType: e.target.value })}
                  className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
                >
                  <option value="phrasing">Phrasing</option>
                  <option value="seo">SEO</option>
                  <option value="educational">Educational</option>
                  <option value="simplified">Simplified</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-ink-faint font-medium mb-1">English (optional)</label>
              <input
                type="text"
                value={v.textEn}
                onChange={(e) => updateVar(i, { textEn: e.target.value })}
                className="w-full px-3 py-1.5 border border-rule rounded bg-white focus:border-accent outline-none text-sm"
              />
            </div>
          </div>
        ))}
      </section>

      {/* ============ Actions ============ */}
      <div className="flex items-center justify-between bg-paper-warm border border-rule rounded p-4">
        <Link
          href={mode === "edit" && displayId
            ? `/projects/${projectSlug}/questions/${displayId}`
            : `/projects/${projectSlug}/questions`}
          className="text-sm text-ink-soft hover:text-accent no-underline"
        >
          Cancel
        </Link>
        <button
          type="submit"
          disabled={submitting}
          className="bg-accent text-paper px-5 py-2 rounded text-sm font-medium hover:bg-ink transition-colors disabled:opacity-60"
        >
          {submitting
            ? mode === "create"
              ? "Creating…"
              : "Saving…"
            : mode === "create"
              ? "Create question"
              : "Save changes"}
        </button>
      </div>
    </form>
  );
}
