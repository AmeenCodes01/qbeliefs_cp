-- ============================================================
-- QuranicBeliefs CMS — Migration 0002
--
-- Adds `must_change_password` flag to users table. When TRUE, the
-- session redirects to /change-password until the user picks a new
-- password.
--
-- Used for: initial seed (all users start with a shared temporary
-- password and are forced to change on first login), and for admin
-- password resets.
-- ============================================================

ALTER TABLE users
  ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE
  AFTER password_hash;
