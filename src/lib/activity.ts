/**
 * Activity event emitter — silent instrumentation (Layer 5).
 *
 * Records events into activity_events for later pilot analysis.
 *
 * DESIGN RULES (important):
 *  1. FIRE-AND-FORGET. Emitting an event must NEVER block, slow, or
 *     fail the user's actual action. Every call is wrapped so a DB
 *     error here is swallowed (logged to console, not surfaced).
 *  2. NO SCORES SHOWN. This module only writes. There is no read/
 *     dashboard path in Layer 5 — that's deliberately deferred until
 *     after the pilot and the KPI conversation with the team.
 *  3. duration_ms is a PROXY. It measures edit-session windows
 *     (form-open to save), not true active-work time. Anything built
 *     on top of it later must treat it as directional, not exact.
 *
 * Because it's fire-and-forget, callers do NOT await it (or if they do,
 * it resolves fast and never rejects).
 */

import { db } from "./db/client";
import { activityEvents } from "@/db/schema";

export type ActivityEventType =
  | "edit_session_open"
  | "edit_saved"
  | "state_transition"
  | "owner_changed"
  | "flag_raised"
  | "flag_resolved"
  | "question_viewed"
  | "question_created"
  | "login";

export interface ActivityEventInput {
  userId: number;
  eventType: ActivityEventType;
  projectId?: number | null;
  answerId?: number | null;
  fromState?: string | null;
  toState?: string | null;
  /** Touch-time PROXY in ms (edit-session window). */
  durationMs?: number | null;
  /** Small JSON-serialisable object for extra context. */
  detail?: Record<string, unknown> | null;
}

/**
 * Emit an activity event. Fire-and-forget: never throws, never blocks
 * the caller's success path.
 *
 * Usage (do not await unless you specifically want to):
 *   emitActivity({ userId, eventType: "state_transition", answerId, fromState, toState });
 */
export function emitActivity(input: ActivityEventInput): void {
  // Deliberately not awaited. We kick off the insert and move on.
  void insertSafely(input);
}

async function insertSafely(input: ActivityEventInput): Promise<void> {
  try {
    await db.insert(activityEvents).values({
      userId: input.userId,
      projectId: input.projectId ?? null,
      answerId: input.answerId ?? null,
      eventType: input.eventType,
      fromState: input.fromState ?? null,
      toState: input.toState ?? null,
      durationMs: clampDuration(input.durationMs),
      detail: input.detail ? safeStringify(input.detail) : null,
    });
  } catch (err) {
    // Swallow — instrumentation must never break the app.
    console.error("[activity] emit failed (non-fatal):", err);
  }
}

/**
 * Clamp duration to a sane range. A touch-time proxy of "17 hours"
 * almost certainly means someone left a tab open overnight, not
 * 17 hours of work — cap it so outliers don't poison later medians.
 * We store the raw value up to the cap; downstream analysis can decide
 * how to treat values at the ceiling.
 */
const MAX_REASONABLE_MS = 4 * 60 * 60 * 1000; // 4 hours
function clampDuration(ms: number | null | undefined): number | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  return Math.min(Math.round(ms), MAX_REASONABLE_MS);
}

function safeStringify(obj: Record<string, unknown>): string | null {
  try {
    const s = JSON.stringify(obj);
    // Keep detail small — truncate defensively
    return s.length > 2000 ? s.slice(0, 2000) : s;
  } catch {
    return null;
  }
}
