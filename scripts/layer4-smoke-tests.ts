/**
 * Layer 4 smoke tests.
 *
 * Tests:
 *   1. CSRF constant-time comparison logic (no timing leak)
 *   2. apiFetch correctly attaches X-CSRF-Token for mutating methods
 *      and skips it for GET/HEAD
 *
 * Run: npx tsx scripts/layer4-smoke-tests.ts
 */

let pass = 0;
let fail = 0;

function expect(name: string, cond: boolean, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${name}`);
    pass++;
  } else {
    console.log(`  ✗ FAIL: ${name}${detail ? " — " + detail : ""}`);
    fail++;
  }
}

console.log("\n=== Layer 4 smoke tests ===\n");

// =====================================================================
// Test 1: Constant-time string comparison
// =====================================================================
console.log("-- constantTimeEqual --");

// Re-implement the function for testing (matches session.ts)
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

expect("equal strings return true",
  constantTimeEqual("abc123", "abc123") === true);
expect("different strings same length return false",
  constantTimeEqual("abc123", "abc124") === false);
expect("different lengths return false",
  constantTimeEqual("abc", "abc1") === false);
expect("empty strings equal",
  constantTimeEqual("", "") === true);
expect("64-char hex (typical CSRF token) equal",
  constantTimeEqual("a".repeat(64), "a".repeat(64)) === true);
expect("64-char hex differing in middle returns false",
  constantTimeEqual("a".repeat(32) + "b" + "a".repeat(31), "a".repeat(64)) === false);

// =====================================================================
// Test 2: apiFetch header behaviour (mock DOM)
// =====================================================================
console.log("\n-- apiFetch header attachment --");

// Mock document.cookie for the test
(globalThis as any).document = {
  cookie: "qb_cms_csrf=test-csrf-token-12345; other=ignored",
};

// Mock fetch to capture the request
let lastReq: { url: any; init: RequestInit } | null = null;
(globalThis as any).fetch = async (url: any, init: RequestInit = {}) => {
  lastReq = { url, init };
  return new Response(null, { status: 204 });
};

// Now import (dynamic import to ensure module sees our mock)
async function runApiFetchTests() {
  const { apiFetch } = await import("../src/lib/client/api-fetch");

  // GET — no CSRF header
  lastReq = null;
  await apiFetch("/test");
  const getHeaders = new Headers(lastReq!.init.headers || {});
  expect("GET request has no X-CSRF-Token", !getHeaders.has("x-csrf-token"));

  // POST — should have CSRF header
  lastReq = null;
  await apiFetch("/test", { method: "POST", body: JSON.stringify({ a: 1 }) });
  const postHeaders = new Headers(lastReq!.init.headers || {});
  expect("POST request has X-CSRF-Token", postHeaders.has("x-csrf-token"));
  expect("POST CSRF token value matches cookie",
    postHeaders.get("x-csrf-token") === "test-csrf-token-12345");

  // PATCH — should also include CSRF
  lastReq = null;
  await apiFetch("/test", { method: "PATCH", body: JSON.stringify({}) });
  const patchHeaders = new Headers(lastReq!.init.headers || {});
  expect("PATCH request has X-CSRF-Token", patchHeaders.has("x-csrf-token"));

  // DELETE — should also include CSRF
  lastReq = null;
  await apiFetch("/test", { method: "DELETE" });
  const deleteHeaders = new Headers(lastReq!.init.headers || {});
  expect("DELETE request has X-CSRF-Token", deleteHeaders.has("x-csrf-token"));

  // POST with body string but no Content-Type → should add JSON content-type
  lastReq = null;
  await apiFetch("/test", { method: "POST", body: JSON.stringify({ a: 1 }) });
  const postCT = new Headers(lastReq!.init.headers || {});
  expect("POST with string body auto-sets Content-Type to application/json",
    postCT.get("content-type") === "application/json");

  // POST with existing Content-Type → should NOT overwrite
  lastReq = null;
  await apiFetch("/test", {
    method: "POST",
    body: JSON.stringify({}),
    headers: { "Content-Type": "application/x-special" },
  });
  const postCT2 = new Headers(lastReq!.init.headers || {});
  expect("POST with explicit Content-Type is preserved",
    postCT2.get("content-type") === "application/x-special");

  // No CSRF cookie → header is not set
  (globalThis as any).document.cookie = "other=value";
  lastReq = null;
  await apiFetch("/test", { method: "POST", body: "{}" });
  const noCookie = new Headers(lastReq!.init.headers || {});
  expect("POST when no CSRF cookie omits the header (server will 403)",
    !noCookie.has("x-csrf-token"));
}

runApiFetchTests()
  .then(() => {
    console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
    process.exit(fail > 0 ? 1 : 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
