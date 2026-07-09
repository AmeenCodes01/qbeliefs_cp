-- ============================================================
-- QuranicBeliefs CMS — Migration 0004
--
-- Adds an append-only activity_events log for silent instrumentation.
--
-- Purpose: capture a clean event stream during the pilot so we can
-- later compute cycle time, dwell time, touch-time proxies, and
-- throughput WITHOUT showing anyone a score during the pilot itself.
--
-- This table is write-mostly and read-rarely (only for later analysis).
-- Writes are fire-and-forget from the application — a failed insert
-- here must NEVER block or fail a user's actual action.
--
-- IMPORTANT: duration_ms is a PROXY for touch time, derived from
-- edit-session windows (form open -> save). It is NOT a precise
-- stopwatch of active work. Treat as directional, not exact.
-- ============================================================

CREATE TABLE activity_events (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,

  -- Who did it
  user_id       INT NOT NULL,

  -- What project/question it relates to (nullable: some events are
  -- not tied to a specific answer, e.g. a plain login)
  project_id    INT NULL,
  answer_id     INT NULL,

  -- What happened. Kept as a VARCHAR (not ENUM) so we can add new
  -- event types without a migration during the pilot.
  --   Examples:
  --     'edit_session_open'   - opened the editor for a question
  --     'edit_saved'          - saved an edit (duration_ms = time since open)
  --     'state_transition'    - moved a question between workflow states
  --     'owner_changed'       - reassigned ownership
  --     'flag_raised'         - raised a flag
  --     'flag_resolved'       - resolved a flag
  --     'question_viewed'     - opened a question detail page
  event_type    VARCHAR(48) NOT NULL,

  -- Optional structured context. from_state/to_state for transitions;
  -- other event types may leave these null.
  from_state    VARCHAR(32) NULL,
  to_state      VARCHAR(32) NULL,

  -- Touch-time PROXY in milliseconds (edit-session window). Nullable
  -- because most event types don't carry a duration.
  duration_ms   INT UNSIGNED NULL,

  -- Freeform JSON-ish detail for future flexibility (kept as TEXT to
  -- avoid requiring MySQL 5.7+ JSON type; store small JSON strings).
  detail        TEXT NULL,

  occurred_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- FKs kept intentionally loose (no cascade) so that deleting a
  -- question during teardown does NOT wipe the historical events —
  -- we may want to keep pilot analytics even after content is deleted.
  -- (If you'd rather events die with their answer, add ON DELETE CASCADE.)
  INDEX idx_ae_user_time (user_id, occurred_at),
  INDEX idx_ae_answer_time (answer_id, occurred_at),
  INDEX idx_ae_project_time (project_id, occurred_at),
  INDEX idx_ae_type_time (event_type, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
