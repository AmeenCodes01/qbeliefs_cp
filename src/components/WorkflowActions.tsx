"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AvailableAction, WorkflowState } from "@/lib/workflow";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  projectSlug: string;
  displayId: string;
  currentState: WorkflowState;
  availableActions: AvailableAction[];
}

export default function WorkflowActions({
  projectSlug,
  displayId,
  availableActions,
}: Props) {
  const router = useRouter();
  const [submittingAction, setSubmittingAction] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (availableActions.length === 0) return null;

  async function performAction(action: string, note: string | null) {
    setSubmittingAction(action);
    setError(null);
    try {
      const resp = await apiFetch(
        `/api/v1/projects/${projectSlug}/questions/${displayId}/transition`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, note }),
        }
      );
      if (resp.ok) {
        setNoteFor(null);
        setNoteText("");
        router.refresh();
      } else {
        const data = await resp.json().catch(() => ({}));
        setError(data.error?.message || "Transition failed");
      }
    } catch {
      setError("Network error. Try again.");
    } finally {
      setSubmittingAction(null);
    }
  }

  // Actions that should prompt for a note: anything that sends to rework
  // (the recipient benefits from knowing why)
  const needsNote = (action: string) => action === "return" || action === "unapprove";

  return (
    <div className="mb-6 p-4 bg-paper border border-rule rounded">
      <div className="text-xs uppercase tracking-wider text-ink-faint font-semibold mb-3">
        Workflow actions
      </div>

      {error && (
        <div className="mb-3 p-2 bg-red-50 border border-red-200 text-red-800 text-sm rounded">
          {error}
        </div>
      )}

      {noteFor ? (
        <div>
          <textarea
            autoFocus
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Brief note explaining the reason (optional but appreciated)"
            className="w-full px-3 py-2 border border-rule rounded bg-white text-sm focus:border-accent outline-none mb-2 min-h-[60px]"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => performAction(noteFor, noteText.trim() || null)}
              disabled={submittingAction !== null}
              className="bg-accent text-paper px-3 py-1.5 rounded text-sm font-medium hover:bg-ink transition-colors disabled:opacity-60"
            >
              {submittingAction ? "Working…" : "Confirm"}
            </button>
            <button
              type="button"
              onClick={() => {
                setNoteFor(null);
                setNoteText("");
              }}
              disabled={submittingAction !== null}
              className="text-sm text-ink-soft hover:text-accent px-2"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {availableActions.map((a) => {
            const isReturn = a.action === "return" || a.action === "unapprove";
            return (
              <button
                key={a.action}
                type="button"
                onClick={() => {
                  if (needsNote(a.action)) {
                    setNoteFor(a.action);
                  } else {
                    performAction(a.action, null);
                  }
                }}
                disabled={submittingAction !== null}
                className={
                  isReturn
                    ? "border border-rule px-3 py-1.5 rounded text-sm text-red-700 hover:bg-red-50 disabled:opacity-60"
                    : "bg-accent text-paper px-3 py-1.5 rounded text-sm font-medium hover:bg-ink transition-colors disabled:opacity-60"
                }
              >
                {submittingAction === a.action ? "Working…" : a.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
