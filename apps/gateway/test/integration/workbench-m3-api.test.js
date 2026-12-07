import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createGateway } from "../../src/server.js";
import { listen, stop } from "../helpers.js";

function createM3MockUpstream() {
  const apiKeys = [{ id: "k-1", publicKey: "pk-lf-dsh-9911", note: "基准密钥" }];

  const observations = [
    {
      id: "r-v1-a1",
      traceId: "tr-v1-a1",
      type: "AGENT",
      isRootObservation: true,
      startTime: "2026-12-04T09:00:00.000Z",
      endTime: "2026-12-04T09:00:10.000Z",
      output: "fixed v1",
      metadata: {
        "attributes.langfuse.experiment.id": "exp-v1",
        "attributes.langfuse.experiment.name": "dsh-kimi-v1-baseline",
        "attributes.langfuse.experiment.dataset.id": "ds-dsh",
        "attributes.langfuse.experiment.item.id": "item-a1",
      },
    },
    {
      id: "g-v1-a1",
      traceId: "tr-v1-a1",
      parentObservationId: "r-v1-a1",
      type: "GENERATION",
      model: "kimi-for-coding",
      totalTokens: 1800,
      calculatedTotalCost: 0.0015,
    },
    {
      id: "r-v2-a1",
      traceId: "tr-v2-a1",
      type: "AGENT",
      isRootObservation: true,
      startTime: "2026-12-04T09:30:00.000Z",
      endTime: "2026-12-04T09:30:12.000Z",
      output: "fixed v2",
      metadata: {
        "attributes.langfuse.experiment.id": "exp-v2",
        "attributes.langfuse.experiment.name": "dsh-kimi-v2-disciplined",
        "attributes.langfuse.experiment.dataset.id": "ds-dsh",
        "attributes.langfuse.experiment.item.id": "item-a1",
      },
    },
    {
      id: "g-v2-a1",
      traceId: "tr-v2-a1",
      parentObservationId: "r-v2-a1",
      type: "GENERATION",
      model: "kimi-for-coding",
      totalTokens: 1600,
      calculatedTotalCost: 0.0012,
    },
  ];

  const scores = [
    { traceId: "tr-v1-a1", name: "p0_security_redline", value: 1 },
    { traceId: "tr-v1-a1", name: "sandbox_verification_pass", value: 1 },
    { traceId: "tr-v1-a1", name: "kimi_judge_quality", value: 0.88 },
    { traceId: "tr-v2-a1", name: "p0_security_redline", value: 1 },
    { traceId: "tr-v2-a1", name: "sandbox_verification_pass", value: 1 },
    { traceId: "tr-v2-a1", name: "kimi_judge_quality", value: 0.96 },
  ];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");

    if (url.pathname === "/api/auth/session") {
      if (!(req.headers.cookie || "").includes("valid_session=1")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          user: {
            id: "u-1",
            email: "demo@zhiwei.local",
            name: "评测管理员",
            organizations: [
              {
                id: "zhiwei-org",
                name: "tree_eval",
                projects: [{ id: "dsh-proj", name: "DeepSeek-Harness·真实Agent评测", role: "OWNER" }],
              },
            ],
          },
        }),
      );
      return;
    }

    if (url.pathname.startsWith("/api/trpc/projectApiKeys.byProjectId")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([{ result: { data: { json: apiKeys } } }]));
      return;
    }

    if (url.pathname.startsWith("/api/trpc/projectApiKeys.create")) {
      const created = {
        id: "k-eph",
        name: "__te_workbench_ephemeral__",
        note: "__te_workbench_ephemeral__",
        publicKey: "pk-lf-eph",
        secretKey: "sk-lf-eph",
      };
      apiKeys.push(created);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([{ result: { data: { json: created } } }]));
      return;
    }

    if (url.pathname.startsWith("/api/trpc/projectApiKeys.delete")) {
      const idx = apiKeys.findIndex((k) => k.id === "k-eph");
      if (idx >= 0) apiKeys.splice(idx, 1);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([{ result: { data: { json: { success: true } } } }]));
      return;
    }

    if (url.pathname === "/api/public/v2/observations") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: observations, meta: {} }));
      return;
    }

    if (url.pathname === "/api/public/v3/scores") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: scores, meta: { totalPages: 1 } }));
      return;
    }

    if (url.pathname === "/api/public/v2/datasets") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "ds-dsh", name: "dsh-real-coding-benchmark-v1" }] }));
      return;
    }

    if (url.pathname === "/api/public/dataset-items") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: [{ id: "item-a1", metadata: { code: "A1", group: "A", title: "分页下标修复" } }],
        }),
      );
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  return { server, apiKeys };
}

test("M3 /workbench/api/release-gate returns JSON and Markdown reports with CNY/USD conversion and zero key residue", async () => {
  const tmpStateDir = await fs.mkdtemp(path.join(os.tmpdir(), "wb-m3-test-"));
  const upstream = createM3MockUpstream();
  const upstreamPort = await listen(upstream.server);
  const gateway = createGateway({
    upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
    publicOrigin: "http://127.0.0.1:4180",
    workbenchStateDir: tmpStateDir,
  });
  const gwPort = await listen(gateway);
  const base = `http://127.0.0.1:${gwPort}`;

  try {
    // 1. JSON report in CNY
    const jsonRes = await fetch(`${base}/workbench/api/release-gate?projectId=dsh-proj&currency=CNY&fxRate=7.2`, {
      headers: { cookie: "valid_session=1" },
    });
    assert.equal(jsonRes.status, 200);
    const json = await jsonRes.json();
    assert.equal(json.verdict, "PASS");
    assert.equal(json.baselineExperiment.name, "dsh-kimi-v1-baseline");
    assert.equal(json.candidateExperiment.name, "dsh-kimi-v2-disciplined");
    assert.equal(json.currency, "CNY");
    assert.equal(json.ledger4CostLatency.candidateTotalCostFormatted.startsWith("¥"), true);
    assert.equal(
      json.ledger2Stability.rerunCommand.includes("examples/agent-onboarding/node/run-eval.mjs"),
      true,
    );
    assert.equal(
      json.ledger2Stability.rerunCommand.includes('TREE_EVAL_DATASET="dsh-real-coding-benchmark-v1"'),
      true,
    );
    assert.equal(
      json.ledger2Stability.rerunCommand.includes('TREE_EVAL_RUN_NAME="dsh-kimi-v2-disciplined"'),
      true,
    );
    assert.equal(json.ledger2Stability.rerunCommand.includes("run-15lines.mjs"), false);

    // 2. Markdown export
    const mdRes = await fetch(`${base}/workbench/api/release-gate?projectId=dsh-proj&currency=CNY&format=markdown`, {
      headers: { cookie: "valid_session=1" },
    });
    assert.equal(mdRes.status, 200);
    assert.match(mdRes.headers.get("content-type") || "", /text\/markdown/);
    const md = await mdRes.text();
    assert.equal(md.includes("# 知微四套账发版准入体检单"), true);

    // 3. Exact 1 persistent API key remains
    assert.equal(upstream.apiKeys.length, 1);
  } finally {
    await stop(gateway);
    await stop(upstream.server);
    await fs.rm(tmpStateDir, { recursive: true, force: true });
  }
});
