/**
 * App header — shown on all authenticated pages.
 * Server component; takes the current user as a prop and delegates
 * the interactive sign-out button to a small client component.
 */

import Link from "next/link";
import type { AuthenticatedUser } from "@/lib/session";
import { HeaderActions } from "./HeaderActions";

export function AppHeader({ user }: { user: AuthenticatedUser }) {
  return (
    <header className="border-b border-rule bg-paper/95 sticky top-0 z-10 backdrop-blur-sm">
      <div className="max-w-6xl mx-auto px-6 py-3 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3 no-underline hover:opacity-90">
          <div
            className="w-9 h-9 grid place-items-center text-paper font-bold text-lg rounded-sm shadow-sm"
            style={{
              background:
                "linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-gold) 100%)",
              fontFamily: "serif",
            }}
          >
            ق
          </div>
          <div className="leading-tight">
            <div className="font-serif text-base font-semibold text-ink">QuranicBeliefs CMS</div>
            <div className="text-[10px] text-ink-faint uppercase tracking-widest">Editorial workspace</div>
          </div>
        </Link>

        <div className="flex items-center gap-3 text-sm">
          <span className="text-ink-soft">
            {user.displayName}
            <span
              className="ml-2 inline-block px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wider font-medium"
              style={{
                background: "rgba(124, 74, 45, 0.1)",
                color: "var(--color-accent)",
              }}
            >
              {user.role}
            </span>
          </span>
          <HeaderActions />
        </div>
      </div>
    </header>
  );
}
