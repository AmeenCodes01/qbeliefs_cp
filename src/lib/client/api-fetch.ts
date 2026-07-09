/**
 * Client-side fetch helper that automatically attaches the CSRF token
 * for state-changing requests (POST/PATCH/PUT/DELETE).
 *
 * The CSRF token lives in a non-httpOnly cookie (qb_cms_csrf) set by
 * the server. This module reads it on each call so it picks up rotations.
 *
 * GET/HEAD requests pass through unchanged.
 *
 * Usage in components:
 *   import { apiFetch } from "@/lib/client/api-fetch";
 *   const resp = await apiFetch("/api/v1/.../transition", { method: "POST", body: JSON.stringify({...}) });
 */

const CSRF_COOKIE_NAME = "qb_cms_csrf";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = name + "=";
  for (const part of document.cookie.split("; ")) {
    if (part.startsWith(prefix)) return decodeURIComponent(part.slice(prefix.length));
  }
  return null;
}

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers || {});

  if (MUTATING_METHODS.has(method)) {
    const token = readCookie(CSRF_COOKIE_NAME);
    if (token) {
      headers.set("X-CSRF-Token", token);
    }
    // Default content-type for JSON bodies (most callers send JSON)
    if (!headers.has("Content-Type") && init.body && typeof init.body === "string") {
      headers.set("Content-Type", "application/json");
    }
  }

  return fetch(input, { ...init, headers });
}
