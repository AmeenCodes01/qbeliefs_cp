"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FlagWithRaiser, Severity, ResolutionAction } from "@/lib/flags";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  projectSlug: string;
  displayId: string;
  flags: FlagWithRaiser[];
  canRaise: boolean;
  canResolve: boolean;
}

const SEVERITY_COLOR: Record<Severity, string> = {
  LOW: "#7d7361",
  MEDIUM: "#b8944a",
  HIGH: "#c2410c",
  CRITICAL: "#991b1b",
};

const SEVERITY_BG: Record<Severity, string> = {
  LOW: "rgba(125, 115, 97, 0.08)",
  MEDIUM: "rgba(184, 148, 74, 0.12)",
  HIGH: "rgba(194, 65, 12, 0.10)",
  CRITICAL: "rgba(153, 27, 27, 0.10)",
};

export default function FlagsPanel({
  projectSlug,
  displayId,
  flags,
  canRaise,
  canResolve,
}: Props) {
  const router = useRouter();
  const [showRaiseForm, setShowRaiseForm] = useState(false);
  const [raiseError, setRaiseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [severity, setSeverity] = useState<Severity>("MEDIUM");
  const [category, setCategory] = useState("");
  const [targetSection, setTargetSection] = useState("");
  const [originalText, setOriginalText] = useState("");
  const [suggestionText, setSuggestionText] = useState("");
  const [rationale, setRationale] = useState("");

  const [resolvingFlag, setResolvingFlag] = useState<number | null>(null);
  const [resolveAction, setResolveAction] = useState<ResolutionAction>("accepted");
  const [resolveNote, setResolveNote] = useState("");
  const [resolveError, setResolveError] = useState<string | null>(null);

  const openFlags = flags.filter((f) => !f.resolvedAt);
  const resolvedFlags = flags.filter((f) => f.resolvedAt);

  async function submitFlag(e: React.FormEvent) {
    e.preventDefault();
    setRaiseError(null);
    if (!category.trim() || !rationale.trim()) {
      setRaiseError("Category and rationale are required");
      return;
    }
    setSubmitting(true);
    try {
      const resp = await apiFetch(
        `/api/v1/projects/${projectSlug}/questions/${displayId}/flags`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            severity,
            category: category.trim(),
            targetSection: targetSection.trim() || null,
            originalText: originalText.trim() || null,
            suggestionText: suggestionText.trim() || null,
            rationale: rationale.trim(),
          }),
        }
      );
      if (resp.ok) {
        setShowRaiseForm(false);
        setSeverity("MEDIUM");
        setCategory("");
        setTargetSection("");
        setOriginalText("");
        setSuggestionText("");
        setRationale("");
        router.refresh();
      } else {
        const data = await resp.json().catch(() => ({}));
        setRaiseError(data.error?.message || "Couldn't create flag");
      }
    } catch {
      setRaiseError("Network error");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitResolve(flagId: number) {
    setResolveError(null);
    setSubmitting(true);
    try {
      const resp = await apiFetch(
        `/api/v1/projects/${projectSlug}/questions/${displayId}/flags/${flagId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            resolutionAction: resolveAction,
            resolutionNote: resolveNote.trim() || null,
          }),
        }
      );
      if (resp.ok) {
        setResolvingFlag(null);
        setResolveNote("");
        router.refresh();
      } else {
        const data = await resp.json().catch(() => ({}));
        setResolveError(data.error?.message || "Couldn't resolve");
      }
    } catch {
      setResolveError("Network error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mb-8 pt-6 border-t border-rule">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="font-serif text-lg font-semibold text-ink">
          Flags{" "}
          <span className="text-sm text-ink-faint font-normal">
            ({openFlags.length} open
            {resolvedFlags.length > 0 ? `, ${resolvedFlags.length} resolved` : ""})
          </span>
        </h2>
        {canRaise && (
          <button
            type="button"
            onClick={() => setShowRaiseForm(!showRaiseForm)}
            className="text-xs px-3 py-1.5 border border-rule text-accent rounded hover:bg-paper-warm"
          >
            {showRaiseForm ? "Cancel" : "+ Raise flag"}
          </button>
        )}
      </div>

      {showRaiseForm && (
        <form
          onSubmit={submitFlag}
          className="mb-5 p-4 bg-paper-warm border border-rule rounded space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1">
                Severity
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as Severity)}
                className="w-full px-3 py-1.5 border border-rule rounded bg-white outline-none text-sm"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1">
                Category <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. translation, tafseer, typo, source"
                className="w-full px-3 py-1.5 border border-rule rounded bg-white outline-none text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1">
              Target section <span className="text-ink-faint">(optional)</span>
            </label>
            <input
              type="text"
              value={targetSection}
              onChange={(e) => setTargetSection(e.target.value)}
              placeholder="e.g. short_answer, ev-1, ev-2"
              className="w-full px-3 py-1.5 border border-rule rounded bg-white outline-none text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1">
              Original text <span className="text-ink-faint">(optional)</span>
            </label>
            <textarea
              value={originalText}
              onChange={(e) => setOriginalText(e.target.value)}
              className="urdu w-full px-3 py-2 border border-rule rounded bg-white outline-none text-sm min-h-[60px]"
              dir="rtl"
              placeholder="…موجودہ متن (اگر متعلقہ ہو)"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1">
              Suggested replacement <span className="text-ink-faint">(optional)</span>
            </label>
            <textarea
              value={suggestionText}
              onChange={(e) => setSuggestionText(e.target.value)}
              className="urdu w-full px-3 py-2 border border-rule rounded bg-white outline-none text-sm min-h-[60px]"
              dir="rtl"
              placeholder="…تجویز کردہ متن"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1">
              Rationale <span className="text-red-600">*</span>
            </label>
            <textarea
              required
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              className="w-full px-3 py-2 border border-rule rounded bg-white outline-none text-sm min-h-[60px]"
              placeholder="Why does this need attention?"
            />
          </div>
          {raiseError && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded">
              {raiseError}
            </div>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="bg-accent text-paper px-4 py-2 rounded text-sm font-medium hover:bg-ink transition-colors disabled:opacity-60"
          >
            {submitting ? "Submitting…" : "Submit flag"}
          </button>
        </form>
      )}

      {flags.length === 0 ? (
        <div className="text-center text-ink-faint italic py-4 text-sm">No flags raised on this question.</div>
      ) : (
        <ul className="space-y-3">
          {[...openFlags, ...resolvedFlags].map((f) => (
            <li
              key={f.id}
              className="p-3 border border-rule rounded"
              style={{ background: f.resolvedAt ? "transparent" : SEVERITY_BG[f.severity] }}
            >
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span
                  className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded"
                  style={{
                    color: "#fff",
                    background: SEVERITY_COLOR[f.severity],
                  }}
                >
                  {f.severity}
                </span>
                <span className="text-xs font-semibold text-ink">{f.category}</span>
                {f.targetSection && (
                  <span className="font-mono text-xs text-ink-faint">@ {f.targetSection}</span>
                )}
                {f.resolvedAt && (
                  <span className="text-[10px] uppercase tracking-wider text-ink-faint italic ml-auto">
                    Resolved · {f.resolutionAction}
                  </span>
                )}
              </div>

              <div className="text-sm text-ink-soft mb-2 whitespace-pre-wrap">{f.rationale}</div>

              {f.originalText && (
                <div className="mb-1">
                  <span className="text-[10px] uppercase tracking-wider text-ink-faint">Was:</span>{" "}
                  <span className="urdu inline text-sm">{f.originalText}</span>
                </div>
              )}
              {f.suggestionText && (
                <div className="mb-2">
                  <span className="text-[10px] uppercase tracking-wider text-ink-faint">Suggest:</span>{" "}
                  <span className="urdu inline text-sm">{f.suggestionText}</span>
                </div>
              )}

              {f.resolutionNote && (
                <div className="mt-2 text-xs text-ink-soft italic">
                  Resolution note: {f.resolutionNote}
                </div>
              )}

              <div className="mt-2 text-[11px] text-ink-faint">
                Raised by {f.raisedByName}
                {f.raisedAt && ` · ${new Date(f.raisedAt).toLocaleString()}`}
                {f.resolvedAt && f.resolvedByName && (
                  <span>
                    {" · "}Resolved by {f.resolvedByName} ·{" "}
                    {new Date(f.resolvedAt).toLocaleString()}
                  </span>
                )}
              </div>

              {/* Resolve action */}
              {!f.resolvedAt && canResolve && (
                <div className="mt-3">
                  {resolvingFlag === f.id ? (
                    <div className="space-y-2 pt-2 border-t border-dotted border-rule">
                      <select
                        value={resolveAction}
                        onChange={(e) => setResolveAction(e.target.value as ResolutionAction)}
                        className="px-3 py-1 border border-rule rounded bg-white text-sm"
                      >
                        <option value="accepted">Accepted (suggestion applied)</option>
                        <option value="edited">Edited (own correction made)</option>
                        <option value="returned">Returned (sent back upstream)</option>
                        <option value="admin_referral">Refer to admin</option>
                      </select>
                      <textarea
                        value={resolveNote}
                        onChange={(e) => setResolveNote(e.target.value)}
                        placeholder="Resolution note (optional)"
                        className="w-full px-3 py-1.5 border border-rule rounded bg-white text-sm min-h-[40px]"
                      />
                      {resolveError && (
                        <div className="text-xs text-red-700">{resolveError}</div>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => submitResolve(f.id)}
                          disabled={submitting}
                          className="bg-accent text-paper px-3 py-1 rounded text-xs font-medium hover:bg-ink disabled:opacity-60"
                        >
                          {submitting ? "Resolving…" : "Resolve"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingFlag(null);
                            setResolveNote("");
                          }}
                          className="text-xs text-ink-soft hover:text-accent px-2"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setResolvingFlag(f.id)}
                      className="text-xs px-3 py-1 border border-rule text-accent rounded hover:bg-paper-warm"
                    >
                      Resolve…
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
