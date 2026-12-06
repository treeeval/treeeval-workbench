import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWaitingPage,
  rewriteCookie,
  rewriteLocation,
  shouldDisableCompression,
  wantsJsonError,
} from "../../src/proxy.js";

test("rewrites upstream redirects and leaves foreign urls", function () {
  assert.equal(
    rewriteLocation("http://langfuse-web:3000/auth/sign-in", "http://langfuse-web:3000", "http://localhost:4180"),
    "http://localhost:4180/auth/sign-in"
  );
  assert.equal(
    rewriteLocation("/project/1/traces", "http://langfuse-web:3000", "http://localhost:4180"),
    "http://localhost:4180/project/1/traces"
  );
  assert.equal(
    rewriteLocation("https://example.com/docs", "http://langfuse-web:3000", "http://localhost:4180"),
    "https://example.com/docs"
  );
});

test("makes local cookies stick to the gateway", function () {
  const value = rewriteCookie("session=abc; Domain=langfuse-web; Secure; SameSite=None", "http://localhost:4180");
  assert.equal(value.includes("Domain="), false);
  assert.equal(value.includes("Secure"), false);
  assert.equal(value.includes("SameSite=Lax"), true);
});

test("waiting page polls brand health every 3 seconds", function () {
  const html = buildWaitingPage("tree_eval");
  assert.equal(html.includes("/brand/health"), true);
  assert.equal(html.includes("setTimeout(poll, 3000)"), true);
  assert.equal(html.includes("tree_eval"), true);
});

test("disables compression only for html document requests", function () {
  assert.equal(shouldDisableCompression({ method: "GET", headers: { accept: "text/html" } }, "/auth/sign-in"), true);
  assert.equal(shouldDisableCompression({ method: "GET", headers: { accept: "text/html" } }, "/api/public/health"), false);
  assert.equal(shouldDisableCompression({ method: "GET", headers: { accept: "text/html" } }, "/_next/static/chunk.js"), false);
  assert.equal(shouldDisableCompression({ method: "POST", headers: { accept: "text/html" } }, "/auth/sign-in"), false);
});

test("api and json accept use json upstream errors", function () {
  assert.equal(wantsJsonError({ headers: { accept: "application/json" } }, "/foo"), true);
  assert.equal(wantsJsonError({ headers: { accept: "text/html" } }, "/api/public/health"), true);
  assert.equal(wantsJsonError({ headers: { accept: "text/html" } }, "/auth/sign-in"), false);
});

test("escapes brand name on waiting page", function () {
  const html = buildWaitingPage("<img src=x onerror=alert(1)>");
  assert.equal(html.includes("<img src=x"), false);
  assert.equal(html.includes("&lt;img src=x onerror=alert(1)&gt;"), true);
});
