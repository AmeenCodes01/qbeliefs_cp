"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client/api-fetch";

/**
 * Interactive header actions: change-password link + sign-out button.
 * Sign-out POSTs via apiFetch so the CSRF token is included.
 */
export function HeaderActions() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      const resp = await apiFetch("/api/auth/logout", { method: "POST" });
      // Even if CSRF check fails server-side, the server still clears cookies.
      // Treat any 204 or 403 (CSRF) as "user is now signed out" and redirect.
      if (resp.status === 204 || resp.status === 403 || resp.ok) {
        router.push("/login");
        router.refresh();
      } else {
        alert("Sign out failed — please try again.");
        setSigningOut(false);
      }
    } catch {
      alert("Network error during sign-out.");
      setSigningOut(false);
    }
  }

  return (
    <>
      <Link
        href="/change-password"
        className="text-xs text-ink-soft hover:text-accent no-underline"
      >
        Change password
      </Link>
      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        className="text-xs text-ink-soft hover:text-accent border border-rule px-2.5 py-1 rounded disabled:opacity-60"
      >
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </>
  );
}
