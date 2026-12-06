import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createGateway } from "../../src/server.js";
import { listen, stop } from "../helpers.js";

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/public");

async function withGateway(t, fn) {
  const upstream = http.createServer(function (req, res) {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("upstream");
  });
  const upstreamPort = await listen(upstream);
  const gateway = createGateway({
    upstream: "http://127.0.0.1:" + upstreamPort,
    publicOrigin: "http://localhost:4180",
    publicDir,
    assetVersion: "t",
  });
  const port = await listen(gateway);
  t.after(async function () {
    await stop(gateway);
    await stop(upstream);
  });
  await fn(port);
}

function rawRequest(port, urlPath, method) {
  return new Promise(function (resolve, reject) {
    const req = http.request({ hostname: "127.0.0.1", port, path: urlPath, method: method || "GET" }, function (res) {
      const chunks = [];
      res.on("data", function (chunk) { chunks.push(chunk); });
      res.on("end", function () {
        resolve({ status: res.statusCode, body: Buffer.concat(chunks) });
      });
    });
    req.on("error", reject);
    req.end();
  });
}
function rawGet(port, urlPath) {
  return rawRequest(port, urlPath, "GET").then(function (result) { return result.status; });
}

test("rejects path traversal with 403", async function (t) {
  await withGateway(t, async function (port) {
    assert.equal(await rawGet(port, "/brand/css/../../src/server.js"), 403);
    assert.equal(await rawGet(port, "/brand/js/%2e%2e/%2e%2e/package.json"), 403);
    assert.equal(await rawGet(port, "/brand/css/tokens.css%00.js"), 403);
  });
});

test("serves css with nosniff and 304 on etag", async function (t) {
  await withGateway(t, async function (port) {
    const first = await fetch("http://127.0.0.1:" + port + "/brand/css/tokens.css?v=t");
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("x-content-type-options"), "nosniff");
    assert.match(first.headers.get("content-type") || "", /text\/css/);
    assert.match(first.headers.get("cache-control") || "", /immutable/);
    const etag = first.headers.get("etag");
    assert.equal(Boolean(etag), true);
    const again = await fetch("http://127.0.0.1:" + port + "/brand/css/tokens.css?v=t", {
      headers: { "if-none-match": etag },
    });
    assert.equal(again.status, 304);
    const icon = await fetch("http://127.0.0.1:" + port + "/icon.svg");
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get("content-type") || "", /svg/);
    const dictionary = await fetch("http://127.0.0.1:" + port + "/brand/i18n/dictionary.json");
    assert.equal(dictionary.status, 200);
    assert.match(dictionary.headers.get("content-type") || "", /json/);
    const legacyDictionary = await fetch("http://127.0.0.1:" + port + "/brand/dictionary.json");
    assert.equal(legacyDictionary.status, 404);
  });
});

test("head error responses have empty bodies", async function (t) {
  await withGateway(t, async function (port) {
    const forbidden = await rawRequest(port, "/brand/css/../../src/server.js", "HEAD");
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.length, 0);
    const missing = await rawRequest(port, "/brand/css/no-such-file.css", "HEAD");
    assert.equal(missing.status, 404);
    assert.equal(missing.body.length, 0);
  });
});
