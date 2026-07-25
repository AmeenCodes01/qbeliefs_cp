-- ============================================================
-- QuranicBeliefs CMS — Migration 0003
--
-- Adds a per-session CSRF token. Generated at session creation,
-- exposed to the client via a non-httpOnly cookie, and required
-- on every state-changing request (POST/PATCH/DELETE) via the
-- X-CSRF-Token header.
--
-- Existing sessions get a token automatically by the application
-- on first use after deploy (no need to invalidate them).
-- ============================================================

ALTER TABLE sessions
  ADD COLUMN csrf_token VARCHAR(64) NULL
  AFTER user_agent;
