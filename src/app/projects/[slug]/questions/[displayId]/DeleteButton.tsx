"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client/api-fetch";

export default function DeleteButton({
  projectSlug,
  displayId,
}: {
  projectSlug: string;
  displayId: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function doDelete() {
    setDeleting(true);
    try {
      const resp = await apiFetch(
        `/api/v1/projects/${projectSlug}/questions/${displayId}`,
        { method: "DELETE" }
      );
      if (resp.ok) {
        router.push(`/projects/${projectSlug}/questions`);
        router.refresh();
      } else {
        const data = await resp.json().catch(() => ({}));
        alert(data.error?.message || "Delete failed");
        setDeleting(false);
        setConfirming(false);
      }
    } catch {
      alert("Network error. Try again.");
      setDeleting(false);
      setConfirming(false);
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="border border-rule text-red-700 px-4 py-1.5 rounded text-sm font-medium hover:bg-red-50 transition-colors"
      >
        Delete
      </button>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <span className="text-sm text-red-700">Sure?</span>
      <button
        type="button"
        onClick={doDelete}
        disabled={deleting}
        className="bg-red-600 text-white px-3 py-1.5 rounded text-sm font-medium hover:bg-red-700 disabled:opacity-60"
      >
        {deleting ? "Deleting…" : "Yes, delete"}
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        disabled={deleting}
        className="text-sm text-ink-soft hover:text-accent px-2"
      >
        Cancel
      </button>
    </span>
  );
}
