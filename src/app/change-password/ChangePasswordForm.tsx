"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client/api-fetch";

export default function ChangePasswordForm({ forced }: { forced: boolean }) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirm) {
      setError("New password and confirmation don't match.");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      const resp = await apiFetch("/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (resp.ok) {
        router.push("/");
        router.refresh();
      } else {
        const data = await resp.json().catch(() => ({}));
        setError(data.error?.message || "Couldn't change password");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
          Current password
        </label>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none"
        />
      </div>
      <div>
        <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
          New password
        </label>
        <input
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none"
        />
        <p className="text-[11px] text-ink-faint mt-1">At least 8 characters.</p>
      </div>
      <div>
        <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
          Confirm new password
        </label>
        <input
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none"
        />
      </div>
      {error && (
        <div className="text-sm text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded">
          {error}
        </div>
      )}
      <button
        type="submit"
        disabled={loading}
        className="w-full py-2.5 bg-accent text-paper font-medium rounded hover:bg-ink transition-colors disabled:opacity-60"
      >
        {loading ? "Saving…" : "Set new password"}
      </button>
      {!forced && (
        <a href="/" className="block text-center text-sm text-ink-soft hover:text-accent no-underline">
          Cancel
        </a>
      )}
    </form>
  );
}
