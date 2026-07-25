# QuranicBeliefs CMS — Layer 4

Editorial CMS for QuranicBeliefs.com. **Layer 4: CSRF protection, owner reassignment, filter improvements, cross-project inbox fix.**

## Status

What works now after Layers 1 + 2 + 3 + 4:

### Carried over from L1-L3
- Auth (password-only with force-change-on-first-login)
- v1.1 schema (14 tables) + migrations 0001, 0002
- Question CRUD (list, detail, create, edit, soft-delete)
- 7-state workflow with full audit log (`state_transitions` table)
- Per-action role-based authorization
- Auto-owner assignment on state transitions
- Flags CRUD with severity/category/resolution
- Inbox + per-state dashboard counts

### New in Layer 4

**Security**
- **CSRF tokens** on all state-changing endpoints. Generated per-session, stored server-side, exposed via a non-httpOnly cookie, validated via `X-CSRF-Token` header. Constant-time comparison.
- **Migration 0003** adds `csrf_token` column to `sessions`. Backfills for pre-existing sessions on first read after deploy.

**Operational quality of life**
- **Assign owner UI** for admins — reassign question ownership inline on the detail page. Logged to audit trail.
- **"Change password" link** in header (non-forced flow). Previously users could only change password during the forced-on-first-login flow.
- **Improved filters** on question list:
  - State quick-filter buttons with counts (click "Draft (12)" to filter)
  - "Only items assigned to me" toggle
  - Date range filter (updated after / before)
  - Active-filter chips with one-click clear
  - Advanced search collapsible (search text, category slug, date range)
  - "Unassigned" filter (owner=0 sentinel)
- **Cross-project inbox fix** — inbox query now joins to projects, returns project slug per item. Links work correctly when a user has access to multiple projects.

### What this layer does NOT do (deferred)
- **Autosave on the editor** — discussed and intentionally deferred; current "save on submit" works for Asma's editing style
- **Word document upload + parser (mammoth.js)** — deferred to Layer 5 alongside v6.2 importer (don't want to build Word upload speculatively)
- **CMS → static-site export** — deferred to Layer 5
- **WhatsApp notifications** — deferred indefinitely; inbox handles work discovery

## Prerequisites

Same as Layer 3: Node.js 18.17+, MySQL 8.x. No new external services.

## First-time setup (or upgrade from L3)

```bash
npm install
npm run db:migrate                # picks up migration 0003 (adds csrf_token column)
npm run db:seed                   # only if Layer 3 wasn't already seeded
npm run dev
```

**Important on upgrade from L3:** Existing logged-in sessions stay valid. The CSRF token is backfilled lazily on first request after deploy. No forced re-login.

## Running tests

```bash
npx tsx scripts/layer2-smoke-tests.ts     # 10 validation tests
npx tsx scripts/layer3-smoke-tests.ts     # 37 workflow tests
npx tsx scripts/layer4-smoke-tests.ts     # 14 CSRF + apiFetch tests
```

**Total: 61/61 passing.**

## Layer 4 acceptance test

Picking up from a working Layer 3 deployment with at least one question already in the system:

### 1. CSRF — verify protection is live
1. Sign in. Open browser DevTools → Application → Cookies. You should see `qb_cms_session` (httpOnly) **and** `qb_cms_csrf` (non-httpOnly).
2. Open Network tab. Click any state-change button (e.g. "Submit for scholar review"). The POST request should have an `X-CSRF-Token` header matching the cookie value.
3. **Negative test:** In DevTools console, run `document.cookie = "qb_cms_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";`. Try to do any state change. Expect 403 with `{ error: { code: "CSRF_INVALID" } }`. Refresh the page — cookie is restored automatically on next GET (via `getSessionUser` backfill).

### 2. Sign-out and password change
4. Click "Sign out" in header — works (uses apiFetch + CSRF).
5. Sign back in. Click "Change password" in header. Set a new password. Sign in with the new password.

### 3. Owner reassignment (admin only)
6. As admin, open any question. Below the workflow actions you should see "Owner: [name] (reassign)".
7. Click "(reassign)" → dropdown loads project members. Select "Asma Asghar" → Save.
8. Page refreshes; new owner is displayed. The transition history shows a new audit row: "Owner reassigned: previous_owner=user#X, new_owner=user#Y".
9. As a non-admin, open the same question. You see "Owner: Asma Asghar" but no reassign control.

### 4. Filter improvements
10. Go to project question list. Above the question list you should see colored state buttons: "All (N)" + one per state with non-zero count.
11. Click "Draft (N)" — list filters to drafts; URL shows `?state=draft`; an active-filter chip appears.
12. Click the ✕ on the chip — filter clears.
13. Click "Only items assigned to me" — list filters to questions you own; chip appears.
14. Click "Advanced search & date range" → date pickers appear. Pick "updated after = today minus 7 days". Apply.
15. Combine: state=draft + mine only + updated_after=2026-06-01. All three chips appear; "Clear all" link removes them.

### 5. Cross-project inbox (only relevant when 2+ projects exist)
16. (Only if you have multiple projects.) Items in the inbox link to the correct project URL based on each item's actual project, not the first project in the user's list.

If all 16 tick, Layer 4 acceptance passes.

## API surface (Layer 4 changes)

| Method | Path | Purpose | CSRF |
|---|---|---|---|
| GET    | `/api/v1/projects/:slug/members` | List active project members + admins | no |
| PATCH  | `/api/v1/projects/:slug/questions/:displayId/owner` | Reassign question owner (admin only); body `{ ownerId: number \| null }` | yes |
| GET    | `/api/v1/projects/:slug/questions` | Extended with `?mine=1&updated_after=YYYY-MM-DD&updated_before=YYYY-MM-DD&owner=N` (owner=0 = unassigned) | no |

All previously-existing state-changing endpoints (POST/PATCH/DELETE) now require the `X-CSRF-Token` header. Frontend uses the new `apiFetch` helper which adds it automatically.

## Project structure (Layer 4 additions)

```
src/
├── db/migrations/
│   └── 0003_add_csrf_token.sql           # NEW migration
├── lib/
│   ├── client/
│   │   └── api-fetch.ts                  # NEW: CSRF-aware fetch wrapper
│   ├── session.ts                        # UPDATED: CSRF generation + validation
│   ├── api-helpers.ts                    # UPDATED: requireUserAndCsrf()
│   ├── questions.ts                      # UPDATED: more filter options
│   ├── inbox.ts                          # UPDATED: returns projectSlug/projectName
│   └── transitions.ts                    # UPDATED: setAnswerOwner, listProjectMembers
├── app/
│   ├── api/v1/projects/[slug]/
│   │   ├── members/route.ts              # NEW
│   │   └── questions/[displayId]/owner/route.ts  # NEW
│   ├── api/auth/                         # UPDATED: CSRF on logout + change-password
│   ├── projects/[slug]/questions/
│   │   └── page.tsx                      # UPDATED: new filter UI
│   └── page.tsx                          # UPDATED: cross-project inbox links
└── components/
    ├── AppHeader.tsx                     # UPDATED: uses HeaderActions
    ├── HeaderActions.tsx                 # NEW: change-password link + sign-out button
    ├── OwnerControl.tsx                  # NEW: assign-owner UI for admins
    └── (existing components updated to use apiFetch instead of raw fetch)

scripts/
└── layer4-smoke-tests.ts                 # NEW: 14 tests
```

## Honest caveats

1. **Sandbox testing limitations.** I have TypeScript strict + Next.js build + 61 smoke tests passing, but no MySQL in my sandbox. The DB-touching paths (CSRF column read/write, owner-reassign transactions, new filter SQL) need real MySQL verification. The smoke tests cover pure-logic CSRF comparison + apiFetch header behaviour, not DB.

2. **CSRF on logout has a fail-safe behaviour.** If the CSRF token is missing or invalid on the logout endpoint, the server *still* destroys the session and clears cookies (because forcing a user to stay logged in due to a CSRF failure is worse than allowing a forced-logout attack — which is annoying, not data-loss). The response is 403 in that case, but cookies are cleared regardless.

3. **The "qb_cms_csrf" cookie is non-httpOnly by design.** Client-side JS reads it to put in the X-CSRF-Token header — that's the whole point of the double-submit pattern. SameSite=lax + Secure (in production) are the actual CSRF defences; the token in the cookie is just plumbing.

4. **CSRF cookie longevity matches session expiry (30 days).** If a user's session is still alive but the CSRF cookie was wiped, `getSessionUser` re-sets it on the next page load. This means transient cookie loss is recoverable.

5. **Owner reassignment writes a no-state-change audit row.** When admin changes the owner from user#3 to user#5, a `state_transitions` row is inserted with `from_state == to_state` and a descriptive note. This means the transition history grows with owner changes too — not just state changes. If the team finds this noisy, we can add a separate `owner_changes` table later.

6. **Owner field shows numeric user IDs in the audit-log notes** (e.g. "previous_owner=user#3, new_owner=user#5"). The UI side then joins those to display names when rendering history. Slight extra query work but keeps the audit log stable across user-name changes.

7. **Filter UI hides empty states by default.** A state with zero questions doesn't get a quick-filter button unless it's the currently-active filter. Keeps the bar uncluttered.

8. **No JS-only fancy elements.** Date pickers use native `<input type="date">` — works without polyfills, RTL-friendly. May look different across browsers; that's intentional.

9. **CSRF defence is per-session.** If the same user has two browser tabs open and signs in from a third tab, all share the same CSRF token (session-scoped). If they sign out from one tab, all three lose access.

10. **No CSRF on `/api/auth/login`.** Login is the bootstrap step where the user has no session yet, hence no CSRF token. Login is protected by rate-limiting (none yet — flagged for Layer 6) and the password check itself.

## Outstanding for Layer 5

The Layer 5 priorities, when this layer lands cleanly:

1. **v6.2 source-card importer** — bulk-load `source_cards_v621*.json` into the CMS, mapping Schema A → Schema D. See `SchemaMapping_v1.md` (already delivered) for the field-by-field rules.
2. **CMS → canonical JSON export** — close the loop so questions worked in the CMS produce `content/questions/QB-XXXXX.json` for the static site.
3. **Word document upload** (mammoth.js) — possibly. Only worth building once we know how the team's Word docs are actually structured.

Layer 6 will then be backup automation, monitoring, deploy scripts.
