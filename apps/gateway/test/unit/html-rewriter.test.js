import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { escapeJsonForScript, headersForRewrittenHtml, inlineConfigCspHash, rewriteHtml } from "../../src/html-rewriter.js";
import { loadConfig } from "../../src/config.js";

function cfg(overrides) {
  return {
    ...loadConfig({
      PORT: "4180",
      UPSTREAM_URL: "http://langfuse-web:3000",
      PUBLIC_ORIGIN: "http://localhost:4180",
      ASSET_VERSION: "testver",
      BRAND_NAME: "tree_eval",
    }),
    ...overrides,
  };
}

test("rewrites title and og brand tags on first paint", function () {
  const html = [
    "<html><head>",
    "<title>Sign in | Langfuse</title>",
    '<meta property="og:site_name" content="Langfuse">',
    '<meta property="og:title" content="Langfuse">',
    '<meta name="application-name" content="Langfuse">',
    '<meta property="og:description" content="Langfuse docs">',
    "</head><body>ok</body></html>",
  ].join("");
  const out = rewriteHtml(html, cfg());
  assert.match(out, /<title>Sign in \| tree_eval<\/title>/);
  assert.match(out, /og:site_name" content="tree_eval"/);
  assert.match(out, /og:title" content="tree_eval"/);
  assert.match(out, /application-name" content="tree_eval"/);
  assert.match(out, /og:description" content="Langfuse docs"/);
});

test("injects escaped config, three css files in order, and module boot script", function () {
  const out = rewriteHtml("<html><HEAD><title>x</title></head><BODY></body></html>", cfg());
  const tokens = out.indexOf("/brand/css/tokens.css?v=testver");
  const layout = out.indexOf("/brand/css/layout-shell.css?v=testver");
  const components = out.indexOf("/brand/css/components-fix.css?v=testver");
  const boot = out.indexOf('type="module" src="/brand/js/boot.js?v=testver"');
  assert.equal(out.includes("window.__TREE_EVAL_CONFIG__"), true);
  assert.equal(tokens > -1 && layout > tokens && components > layout, true);
  assert.equal(boot > components, true);
  assert.equal(out.indexOf("/brand/css/tokens.css?v=testver"), out.lastIndexOf("/brand/css/tokens.css?v=testver"));
});

test("escapes xss payload in inline config", function () {
  const payload = "</script><script>alert(1)</script>";
  const json = escapeJsonForScript({ brandName: payload, line: "a\u2028b&c" });
  assert.equal(json.includes("<"), false);
  assert.equal(json.includes(">"), false);
  assert.equal(json.includes("&"), false);
  const html = rewriteHtml("<html><head></head><body></body></html>", cfg({ brandName: payload }));
  assert.equal(html.includes("</script><script>alert(1)"), false);
  assert.match(html, /window\.__TREE_EVAL_CONFIG__=/);
});

test("appends injections when head or body close tags are missing", function () {
  const out = rewriteHtml("<html><title>Langfuse</title>", cfg());
  assert.equal(out.includes("/brand/css/tokens.css?v=testver"), true);
  assert.equal(out.includes("/brand/js/boot.js?v=testver"), true);
  assert.equal(out.includes("tree_eval"), true);
});

test("appends sha256 hash to script-src csp for inline config", function () {
  const runtime = cfg();
  const html = rewriteHtml("<html><head></head><body></body></html>", runtime);
  const match = html.match(/<script>(window\.__TREE_EVAL_CONFIG__=[\s\S]*?;)<\/script>/);
  assert.equal(Boolean(match), true);
  const expected = "'sha256-" + createHash("sha256").update(match[1]).digest("base64") + "'";
  assert.equal(inlineConfigCspHash(runtime), expected);
  const headers = headersForRewrittenHtml([
    "Content-Type", "text/html",
    "Content-Security-Policy", "default-src 'self'; script-src 'self'; object-src 'none'",
    "Content-Length", "10",
  ], 42, runtime);
  let csp = "";
  for (let i = 0; i < headers.length; i += 2) {
    if (String(headers[i]).toLowerCase() === "content-security-policy") csp = headers[i + 1];
  }
  assert.equal(csp.includes("script-src 'self' " + expected), true);
  const untouched = headersForRewrittenHtml([
    "Content-Security-Policy", "default-src 'self'",
  ], 10, runtime);
  assert.equal(untouched[1], "default-src 'self'");
});
test("collects hashes for existing inline scripts so Next.js hydration stays allowed", function () {
  const runtime = cfg();
  const html = rewriteHtml(
    '<html><head></head><body><script>(globalThis.TURBOPACK=[]).push(1)</script></body></html>',
    runtime,
  );
  const turbopack = "(globalThis.TURBOPACK=[]).push(1)";
  const turbopackHash = "'sha256-" + createHash("sha256").update(turbopack).digest("base64") + "'";
  const headers = headersForRewrittenHtml([
    "Content-Security-Policy", "script-src 'self' 'unsafe-inline'",
  ], html.length, runtime, html);
  let csp = "";
  for (let i = 0; i < headers.length; i += 2) {
    if (String(headers[i]).toLowerCase() === "content-security-policy") csp = headers[i + 1];
  }
  assert.equal(csp.includes(inlineConfigCspHash(runtime)), true);
  assert.equal(csp.includes(turbopackHash), true);
});
