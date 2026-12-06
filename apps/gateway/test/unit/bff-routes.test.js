import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createGateway } from "../../src/server.js";
import { listen, stop } from "../helpers.js";

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/public");

async function withGateway(t, upstreamHandler) {
  const upstream = http.createServer(upstreamHandler || function (req, res) {
    if (req.url === "/api/public/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "OK" }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const upstreamPort = await listen(upstream);
  const gateway = createGateway({
    upstream: "http://127.0.0.1:" + upstreamPort,
    publicOrigin: "http://localhost:4180",
    publicDir,
    assetVersion: "t",
    version: "0.1.0",
    defaultProjectId: "zhiwei-demo",
  });
  const port = await listen(gateway);
  t.after(async function () {
    await stop(gateway);
    await stop(upstream);
  });
  return port;
}

test("brand endpoints return contract schemas", async function (t) {
  const port = await withGateway(t);
  const health = await (await fetch("http://127.0.0.1:" + port + "/brand/health")).json();
  assert.equal(health.service, "tree-eval-gateway");
  assert.equal(health.status, "ok");
  assert.equal(health.upstream.ok, true);
  assert.equal(typeof health.timestamp, "string");
  const config = await (await fetch("http://127.0.0.1:" + port + "/brand/config.json")).json();
  assert.equal(config.brandName, "tree_eval");
  assert.equal(config.locale, "zh-CN");
  assert.equal(config.apiBase, "/brand");
  assert.equal(config.features.debrand, true);
  assert.equal(Array.isArray(config.hiddenNavPaths), true);
  assert.equal(Array.isArray(config.blockedDomains), true);
  const datasets = await (await fetch("http://127.0.0.1:" + port + "/brand/templates/datasets")).json();
  assert.equal(datasets.items.length, 2);
  assert.deepEqual(datasets.items.map(function (item) { return item.id; }).sort(), ["agent", "qa"]);
  const evaluators = await (await fetch("http://127.0.0.1:" + port + "/brand/templates/evaluators")).json();
  assert.equal(evaluators.items.length, 4);
  assert.equal(evaluators.items[0].name, "回答准确性校验");
  assert.equal(Array.isArray(evaluators.items[0].variables), true);
});

test("dataset csv download starts with utf8 bom", async function (t) {
  const port = await withGateway(t);
  const res = await fetch("http://127.0.0.1:" + port + "/brand/templates/datasets/qa/download");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-disposition") || "", /attachment/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf[0], 0xef);
  assert.equal(buf[1], 0xbb);
  assert.equal(buf[2], 0xbf);
});

test("non get brand methods are 405 and unknown brand paths are 404", async function (t) {
  const port = await withGateway(t);
  const posted = await fetch("http://127.0.0.1:" + port + "/brand/health", { method: "POST" });
  assert.equal(posted.status, 405);
  const postedJson = await posted.json();
  assert.equal(postedJson.error, "method_not_allowed");
  const missing = await fetch("http://127.0.0.1:" + port + "/brand/not-a-real-endpoint");
  assert.equal(missing.status, 404);
  const missingJson = await missing.json();
  assert.equal(missingJson.error, "not_found");
  const upstreamLeak = await fetch("http://127.0.0.1:" + port + "/brand/secret");
  assert.equal(upstreamLeak.status, 404);
});
