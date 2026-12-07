import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createGateway } from "../../src/server.js";
import { listen, stop } from "../helpers.js";

function createMockUpstream() {
  const state = {
    apiKeysByProject: {
      "dsh-proj": [{ id: "key-persistent-1", publicKey: "pk-lf-dsh-9911", note: "DeepSeek-Harness 评测基准 Key" }],
    },
    scoreConfigs: [],
    queues: [],
    modelsPage1: Array.from({ length: 2 }, (_, i) => ({
      id: `sys-m-${i}`,
      modelName: `gpt-builtin-${i}`,
      matchPattern: `^gpt-builtin-${i}$`,
      inputPrice: 0.000001,
      outputPrice: 0.000002,
      isLangfuseManaged: true,
    })),
    modelsPage2: [
      {
        id: "existing-ds-v3",
        modelName: "DeepSeek-V3",
        matchPattern: "(?i)^(deepseek-v3|deepseek-chat).*$",
        inputPrice: 0.00000028,
        outputPrice: 0.00000111,
        isLangfuseManaged: false,
      },
    ],
    createdModels: [],
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");

    if (url.pathname === "/api/auth/session" && req.method === "GET") {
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
      const inputRaw = JSON.parse(url.searchParams.get("input") || "{}");
      const pid = inputRaw?.["0"]?.json?.projectId || "dsh-proj";
      const rows = state.apiKeysByProject[pid] || [];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([{ result: { data: { json: rows } } }]));
      return;
    }

    if (url.pathname.startsWith("/api/trpc/projectApiKeys.create")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const { projectId, name } = body["0"].json;
      const newKey = {
        id: `key-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        name,
        note: name,
        publicKey: "pk-lf-ephemeral-1234",
        secretKey: "sk-lf-ephemeral-5678",
      };
      state.apiKeysByProject[projectId] = [...(state.apiKeysByProject[projectId] || []), newKey];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([{ result: { data: { json: newKey } } }]));
      return;
    }

    if (url.pathname.startsWith("/api/trpc/projectApiKeys.delete")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const { projectId, id } = body["0"].json;
      state.apiKeysByProject[projectId] = (state.apiKeysByProject[projectId] || []).filter((k) => k.id !== id);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([{ result: { data: { json: { success: true } } } }]));
      return;
    }

    if (url.pathname === "/api/public/models" && req.method === "GET") {
      const page = Number(url.searchParams.get("page") || 1);
      const data = page === 1 ? state.modelsPage1 : [...state.modelsPage2, ...state.createdModels];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data, meta: { page, totalPages: 2 } }));
      return;
    }

    if (url.pathname === "/api/public/models" && req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const rec = { id: `m-${state.createdModels.length + 1}`, ...body, isLangfuseManaged: false };
      state.createdModels.push(rec);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(rec));
      return;
    }

    if (url.pathname === "/api/public/score-configs" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: state.scoreConfigs }));
      return;
    }

    if (url.pathname === "/api/public/score-configs" && req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const rec = { id: `sc-${state.scoreConfigs.length + 1}`, ...body };
      state.scoreConfigs.push(rec);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(rec));
      return;
    }

    if (url.pathname === "/api/public/annotation-queues" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: state.queues }));
      return;
    }

    if (url.pathname === "/api/public/annotation-queues" && req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const rec = { id: `q-${state.queues.length + 1}`, ...body };
      state.queues.push(rec);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(rec));
      return;
    }

    if (url.pathname === "/api/public/v2/observations" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: [
            {
              id: "root-span-1",
              traceId: "trace-demo-1",
              traceName: "A1-pagination",
              type: "AGENT",
              isRootObservation: true,
              startTime: "2026-12-04T10:00:00.000Z",
              input: { prompt: "fix pagination" },
              output: { ok: true },
              metadata: {
                "attributes.langfuse.experiment.id": "exp-1",
                "attributes.langfuse.experiment.name": "dsh-kimi-v2-disciplined",
                "attributes.langfuse.experiment.dataset.id": "ds-1",
                "attributes.langfuse.experiment.item.id": "A1",
                "attributes.langfuse.experiment.item.root_observation_id": "root-span-1",
                "attributes.langfuse.experiment.item.expected_output": "{}",
              },
            },
            {
              id: "tool-span-1",
              traceId: "trace-demo-1",
              parentObservationId: "root-span-1",
              type: "TOOL",
              name: "read",
              input: { file_path: "src/paginate.js" },
              output: "code",
              metadata: {
                "attributes.langfuse.experiment.id": "exp-1",
                "attributes.langfuse.experiment.name": "dsh-kimi-v2-disciplined",
                "attributes.langfuse.experiment.dataset.id": "ds-1",
                "attributes.langfuse.experiment.item.id": "A1",
                "attributes.langfuse.experiment.item.root_observation_id": "root-span-1",
                "attributes.langfuse.experiment.item.expected_output": "{}",
              },
            },
            {
              id: "gen-span-1",
              traceId: "trace-demo-1",
              parentObservationId: "root-span-1",
              type: "GENERATION",
              name: "kimi-step",
              model: "DeepSeek-V3",
              totalUsage: 1200,
              calculatedTotalCost: 0.0012,
              input: "in",
              output: "out",
              metadata: {
                "attributes.langfuse.experiment.id": "exp-1",
                "attributes.langfuse.experiment.name": "dsh-kimi-v2-disciplined",
                "attributes.langfuse.experiment.dataset.id": "ds-1",
                "attributes.langfuse.experiment.item.id": "A1",
                "attributes.langfuse.experiment.item.root_observation_id": "root-span-1",
                "attributes.langfuse.experiment.item.expected_output": "{}",
              },
            },
          ],
          meta: {},
        }),
      );
      return;
    }

    if (url.pathname === "/api/public/v2/datasets" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "ds-1", name: "dsh-real-coding-benchmark-v1" }] }));
      return;
    }

    if (url.pathname === "/api/public/dataset-items" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "A1", metadata: { group: "A" } }] }));
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  return { server, state };
}

test("M1 /workbench auth guard, static confinement, zero-residue API key lifecycle, and paginated bootstrap", async () => {
  const tmpStateDir = await fs.mkdtemp(path.join(os.tmpdir(), "wb-m1-test-"));
  const upstream = createMockUpstream();
  const upstreamPort = await listen(upstream.server);
  const gateway = createGateway({
    upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
    publicOrigin: "http://127.0.0.1:4180",
    workbenchStateDir: tmpStateDir,
  });
  const gwPort = await listen(gateway);
  const base = `http://127.0.0.1:${gwPort}`;

  try {
    // 1. Unauthenticated HTML page -> 302 redirect to /auth/sign-in
    const unauthPage = await fetch(`${base}/workbench/onboarding?projectId=dsh-proj`, { redirect: "manual" });
    assert.equal(unauthPage.status, 302);
    assert.match(unauthPage.headers.get("location") || "", /^\/auth\/sign-in\?callbackUrl=/);

    // 2. Unauthenticated API -> 401 JSON
    const unauthApi = await fetch(`${base}/workbench/api/onboarding/diagnose?projectId=dsh-proj`);
    assert.equal(unauthApi.status, 401);

    // 3. Unauthorized projectId -> 403 JSON
    const forbiddenApi = await fetch(`${base}/workbench/api/onboarding/diagnose?projectId=unauthorized-proj`, {
      headers: { cookie: "valid_session=1" },
    });
    assert.equal(forbiddenApi.status, 403);

    // 4. Static path traversal & null-byte -> 403
    const traversal = await fetch(`${base}/workbench/static/..%2frouter.js`);
    assert.equal(traversal.status, 403);
    assert.equal(traversal.headers.get("x-content-type-options"), "nosniff");

    // 5. Authenticated page render -> 200 HTML with zero brand leaks
    const okPage = await fetch(`${base}/workbench/onboarding?projectId=dsh-proj`, {
      headers: { cookie: "valid_session=1" },
    });
    assert.equal(okPage.status, 200);
    const html = await okPage.text();
    assert.equal(/langfuse/i.test(html), false);
    assert.equal(html.includes("业务 Agent 自助接入与证据链体检台"), true);

    // 6. Bootstrap aligns 5 score-configs, P0 queue, deduplicates DeepSeek-V3 on page 2, and leaves exact 1 API key!
    const bootRes = await fetch(`${base}/workbench/api/bootstrap`, {
      method: "POST",
      headers: {
        cookie: "valid_session=1",
        "content-type": "application/json",
        "x-requested-with": "fetch",
      },
      body: JSON.stringify({
        projectId: "dsh-proj",
        rotateKey: false,
        currency: "CNY",
        fxRate: 7.2,
      }),
    });
    assert.equal(bootRes.status, 200);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.ok, true);
    assert.equal(bootJson.credentials.keyIssued, false);
    assert.equal(bootJson.credentials.maskedPublicKey, "te_pk_****9911");
    assert.equal(bootJson.scoreConfigs.length, 5);
    assert.equal(bootJson.p0Queue.name, "P0 安全红线复核队列");
    // DeepSeek-V3 existed on page 2 -> must be marked "exists", not duplicated!
    const dsv3 = bootJson.models.results.find((m) => m.modelName === "DeepSeek-V3");
    assert.equal(dsv3.status, "exists");
    // Ephemeral key must be cleaned up -> exact 1 persistent key remaining!
    assert.equal(upstream.state.apiKeysByProject["dsh-proj"].length, 1);

    // 7. Diagnose endpoint returns 6/6 green checks and leaves exact 1 persistent key!
    const diagRes = await fetch(`${base}/workbench/api/onboarding/diagnose?projectId=dsh-proj`, {
      headers: { cookie: "valid_session=1" },
    });
    assert.equal(diagRes.status, 200);
    const diagJson = await diagRes.json();
    assert.equal(diagJson.diagnosis.allGreen, true);
    assert.equal(diagJson.diagnosis.passCount, 6);
    assert.equal(upstream.state.apiKeysByProject["dsh-proj"].length, 1);

    // 8. Templates endpoint returns non-empty Node/Python runners, SDKs, and AI prompt
    const tplRes = await fetch(`${base}/workbench/api/onboarding/templates?projectId=dsh-proj`, {
      headers: { cookie: "valid_session=1" },
    });
    assert.equal(tplRes.status, 200);
    const tplJson = await tplRes.json();
    assert.equal(tplJson.ok, true);
    assert.ok(tplJson.runners.node.code.length > 100);
    assert.ok(tplJson.runners.python.code.length > 100);
    assert.ok(tplJson.sdks.node.code.length > 1000);
    assert.ok(tplJson.sdks.python.code.length > 1000);
    assert.ok(tplJson.aiPrompt.code.length > 100);
  } finally {
    await stop(gateway);
    await stop(upstream.server);
    await fs.rm(tmpStateDir, { recursive: true, force: true });
  }
});
