"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client/api-fetch";

interface Member {
  userId: number;
  displayName: string;
  email: string;
  role: string;
}

interface Props {
  projectSlug: string;
  displayId: string;
  currentOwnerId: number | null;
  currentOwnerName: string | null;
}

export default function OwnerControl({ projectSlug, displayId, currentOwnerId, currentOwnerName }: Props) {
  const router = useRouter();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [selected, setSelected] = useState<string>(currentOwnerId !== null ? String(currentOwnerId) : "");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Lazy-load members the first time the user opens the editor
  useEffect(() => {
    if (!editing || members !== null) return;
    let cancelled = false;
    apiFetch(`/api/v1/projects/${projectSlug}/members`)
      .then(r => r.json())
      .then(d => { if (!cancelled) setMembers(d.members || []); })
      .catch(() => { if (!cancelled) setMembers([]); });
    return () => { cancelled = true; };
  }, [editing, members, projectSlug]);

  async function save() {
    setSaving(true);
    setError(null);
    const ownerId = selected === "" ? null : Number(selected);
    try {
      const resp = await apiFetch(`/api/v1/projects/${projectSlug}/questions/${displayId}/owner`, {
        method: "PATCH",
        body: JSON.stringify({ ownerId }),
      });
      if (resp.ok) {
        setEditing(false);
        router.refresh();
      } else {
        const d = await resp.json().catch(() => ({}));
        setError(d.error?.message || "Couldn't update owner");
      }
    } catch {
      setError("Network error");
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-ink-faint uppercase tracking-wider text-[10px] font-semibold">Owner:</span>
        <span className="text-ink">
          {currentOwnerName || <em className="text-ink-faint">unassigned</em>}
        </span>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-xs text-accent hover:underline"
        >
          (reassign)
        </button>
      </div>
    );
  }

  return (
    <div className="p-3 bg-paper-warm border border-rule rounded">
      <div className="text-[10px] uppercase tracking-wider text-ink-faint font-semibold mb-2">Assign owner</div>
      {members === null ? (
        <div className="text-xs text-ink-faint italic">Loading project members…</div>
      ) : (
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selected}
            onChange={e => setSelected(e.target.value)}
            className="px-3 py-1.5 border border-rule rounded bg-white text-sm focus:border-accent outline-none"
          >
            <option value="">— unassigned —</option>
            {members.map(m => (
              <option key={m.userId} value={String(m.userId)}>
                {m.displayName} ({m.role})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="bg-accent text-paper px-3 py-1.5 rounded text-sm font-medium hover:bg-ink disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => { setEditing(false); setSelected(currentOwnerId !== null ? String(currentOwnerId) : ""); setError(null); }}
            disabled={saving}
            className="text-xs text-ink-soft hover:text-accent px-2"
          >
            Cancel
          </button>
        </div>
      )}
      {error && (
        <div className="text-xs text-red-700 mt-2">{error}</div>
      )}
    </div>
  );
}
