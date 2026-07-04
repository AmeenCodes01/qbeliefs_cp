/**
 * /change-password
 *
 * Two cases:
 *   - User just signed in with the shared temp password and has
 *     must_change_password = TRUE. They land here and must set a new
 *     password before doing anything else.
 *   - User chose to change their password voluntarily.
 *
 * Server-side: requires auth. Looks up current must_change_password
 * to decide whether to show the "you must change" banner.
 *
 * Client-side: the form itself, with current + new + confirm fields.
 */

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { users } from "@/db/schema";
import { getSessionUser } from "@/lib/session";
import ChangePasswordForm from "./ChangePasswordForm";

export default async function ChangePasswordPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const rows = await db
    .select({ mustChange: users.mustChangePassword })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);
  const mustChange = rows[0]?.mustChange ?? false;

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-10">
      <div className="max-w-md w-full">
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
              Account · {user.displayName}
            </div>
          </div>
        </div>

        <div className="bg-paper border border-rule rounded p-8 shadow-sm">
          <h1 className="font-serif text-xl font-semibold text-ink mb-1">Set a new password</h1>

          {mustChange ? (
            <div className="mt-3 mb-5 p-3 bg-paper-warm border-l-3 border-accent-gold text-sm text-ink-soft rounded-sm">
              You signed in with the shared temporary password. Please choose your own
              before continuing.
            </div>
          ) : (
            <p className="text-sm text-ink-soft mb-5">Change your sign-in password.</p>
          )}

          <ChangePasswordForm forced={mustChange} />
        </div>
      </div>
    </main>
  );
}
