import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createGateway } from "../../src/server.js";
import { listen, stop } from "../helpers.js";

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/public");

function htmlPage() {
  return [
    "<html><head>",
    "<title>Sign in | Langfuse</title>",
    '<meta property="og:site_name" content="Langfuse">',
    "</head><body>Sign in</body></html>",
  ].join("");
}

test("rewrites html, matches content-length, and leaves json untouched", async function (t) {
  const upstream = http.createServer(function (req, res) {
    if (req.url === "/api/public/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
      return;
    }
    if (req.url === "/go") {
      res.writeHead(302, {
        Location: "http://127.0.0.1:" + upstream.address().port + "/auth/sign-in",
        "Set-Cookie": "session=abc; Domain=127.0.0.1; Secure; SameSite=None",
      });
      res.end();
      return;
    }
    const body = htmlPage();
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-length": String(Buffer.byteLength(body)),
    });
    res.end(body);
  });
  const upstreamPort = await listen(upstream);
  const gateway = createGateway({
    upstream: "http://127.0.0.1:" + upstreamPort,
    publicOrigin: "http://localhost:4180",
    publicDir,
    assetVersion: "itest",
  });
  const port = await listen(gateway);
  t.after(async function () {
    await stop(gateway);
    await stop(upstream);
  });

  const res = await fetch("http://127.0.0.1:" + port + "/", {
    headers: { accept: "text/html" },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const html = buf.toString("utf8");
  assert.equal(res.headers.get("content-length"), String(buf.length));
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(html.includes("Sign in | tree_eval"), true);
  assert.equal(html.includes("/brand/css/tokens.css?v=itest"), true);
  assert.equal(html.includes("/brand/js/boot.js?v=itest"), true);
  assert.equal(html.includes("window.__TREE_EVAL_CONFIG__"), true);
  const json = await (await fetch("http://127.0.0.1:" + port + "/api/public/health")).text();
  assert.equal(json, '{"ok":true}');
  const redirected = await fetch("http://127.0.0.1:" + port + "/go", { redirect: "manual" });
  assert.equal(redirected.headers.get("location"), "http://localhost:4180/auth/sign-in");
  const cookie = redirected.headers.get("set-cookie") || "";
  assert.equal(cookie.includes("Domain="), false);
  assert.equal(cookie.includes("Secure"), false);
});

test("pipes sse chunks without waiting for the upstream end", async function (t) {
  let releaseSecond;
  const second = new Promise(function (resolve) {
    releaseSecond = resolve;
  });
  const upstream = http.createServer(function (req, res) {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write("data: one\n\n");
    second.then(function () {
      res.write("data: two\n\n");
      res.end();
    });
  });
  const upstreamPort = await listen(upstream);
  const gateway = createGateway({
    upstream: "http://127.0.0.1:" + upstreamPort,
    publicOrigin: "http://localhost:4180",
    publicDir,
  });
  const port = await listen(gateway);
  t.after(async function () {
    releaseSecond();
    await stop(gateway);
    await stop(upstream);
  });

  const res = await fetch("http://127.0.0.1:" + port + "/stream");
  assert.equal(res.headers.get("x-accel-buffering"), "no");
  const reader = res.body.getReader();
  const first = await reader.read();
  const text = Buffer.from(first.value || []).toString("utf8");
  assert.equal(text.includes("data: one"), true);
  assert.equal(text.includes("data: two"), false);
  releaseSecond();
  const rest = [];
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    rest.push(Buffer.from(chunk.value).toString("utf8"));
  }
  assert.equal(rest.join("").includes("data: two"), true);
});

test("returns chinese waiting page and degraded health when upstream is down", async function (t) {
  const dead = http.createServer(function () {});
  const deadPort = await listen(dead);
  await stop(dead);
  const gateway = createGateway({
    upstream: "http://127.0.0.1:" + deadPort,
    publicOrigin: "http://localhost:4180",
    publicDir,
  });
  const port = await listen(gateway);
  t.after(async function () {
    await stop(gateway);
  });
  const page = await fetch("http://127.0.0.1:" + port + "/", {
    headers: { accept: "text/html" },
  });
  assert.equal(page.status, 502);
  assert.equal(page.headers.get("cache-control"), "no-store");
  const html = await page.text();
  assert.equal(html.includes("/brand/health"), true);
  assert.equal(html.includes("正在启动"), true);
  const api = await fetch("http://127.0.0.1:" + port + "/api/public/health", {
    headers: { accept: "application/json" },
  });
  assert.equal(api.status, 502);
  const health = await (await fetch("http://127.0.0.1:" + port + "/brand/health")).json();
  assert.equal(health.status, "degraded");
  assert.equal(health.upstream.ok, false);
});

test("uses chinese fallback for upstream 503 and 504 timeout", async function (t) {
  const upstream = http.createServer(function (req, res) {
    if (req.url === "/slow") {
      return;
    }
    res.writeHead(503, { "content-type": "text/html" });
    res.end("<html><head><title>bad</title></head><body>upstream 503</body></html>");
  });
  const upstreamPort = await listen(upstream);
  const gateway = createGateway({
    upstream: "http://127.0.0.1:" + upstreamPort,
    publicOrigin: "http://localhost:4180",
    publicDir,
    upstreamTimeoutMs: 80,
  });
  const port = await listen(gateway);
  t.after(async function () {
    await stop(gateway);
    await stop(upstream);
  });
  const page = await fetch("http://127.0.0.1:" + port + "/", { headers: { accept: "text/html" } });
  assert.equal(page.status, 503);
  const html = await page.text();
  assert.equal(html.includes("正在启动"), true);
  assert.equal(html.includes("upstream 503"), false);
  const api = await fetch("http://127.0.0.1:" + port + "/api/public/health", {
    headers: { accept: "application/json" },
  });
  assert.equal(api.status, 503);
  const json = await api.json();
  assert.equal(json.error, "upstream_unavailable");
  const timed = await fetch("http://127.0.0.1:" + port + "/slow", { headers: { accept: "text/html" } });
  assert.equal(timed.status, 504);
  assert.equal((await timed.text()).includes("正在启动"), true);
});
