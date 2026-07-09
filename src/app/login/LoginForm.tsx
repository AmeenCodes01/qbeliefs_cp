"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const resp = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (resp.ok) {
        const data = await resp.json();
        // If they're on the shared temp password, send them to /change-password first.
        if (data.mustChangePassword) {
          router.push("/change-password");
        } else {
          router.push("/");
        }
        router.refresh();
      } else {
        const data = await resp.json().catch(() => ({}));
        setError(data.error?.message || "Sign in failed");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-10">
      <div className="max-w-md w-full">
        {/* Brand */}
        <div className="flex items-center gap-3 justify-center mb-8">
          <div
            className="w-10 h-10 grid place-items-center text-paper font-bold text-xl rounded-sm shadow"
            style={{
              background:
                "linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-gold) 100%)",
              fontFamily: "serif",
            }}
          >
            ق
          </div>
          <div>
            <div className="font-serif text-xl font-semibold text-ink leading-tight">
              QuranicBeliefs CMS
            </div>
            <div className="text-xs text-ink-faint uppercase tracking-widest">
              Editorial workspace
            </div>
          </div>
        </div>

        <div className="bg-paper border border-rule rounded p-8 shadow-sm">
          <h1 className="font-serif text-xl font-semibold text-ink mb-4">Sign in</h1>
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
                Email
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 border border-rule rounded bg-white focus:border-accent outline-none"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-wider text-ink-faint font-medium mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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
              {loading ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <p className="text-xs text-ink-faint mt-4">
            Forgot your password? Contact an admin to reset it.
          </p>
        </div>

        <p className="text-center text-xs text-ink-faint mt-6">Access by invitation only.</p>
      </div>
    </main>
  );
}
