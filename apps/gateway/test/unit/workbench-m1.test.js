import assert from "node:assert/strict";
import test from "node:test";
import { postScore, configure } from "../../../../examples/agent-onboarding/node/tree-eval-sdk.mjs";
import {
  checkExternalLlmGatewayConfig,
  evaluateDatasetBucketGuard,
  evaluateTraceDiagnosis,
} from "../../src/workbench/onboarding.js";
import { convertMillionTokenPrice, matchesModelDefinition } from "../../src/workbench/pricing-templates.js";

test("convertMillionTokenPrice divides per-million CNY and USD prices by 1,000,000 accurately", () => {
  const cny = convertMillionTokenPrice({
    inputPerMillion: 14.4,
    outputPerMillion: 57.6,
    currency: "CNY",
    fxRate: 7.2,
    normalizeToUsd: true,
  });
  assert.equal(cny.inputPrice, 0.000002);
  assert.equal(cny.outputPrice, 0.000008);

  const usd = convertMillionTokenPrice({
    inputPerMillion: 2.0,
    outputPerMillion: 8.0,
    currency: "USD",
  });
  assert.equal(usd.inputPrice, 0.000002);
  assert.equal(usd.outputPrice, 0.000008);
  assert.equal(
    matchesModelDefinition(
      { modelName: "kimi-for-coding", matchPattern: "(?i)^(kimi-for-coding|kimi-k2.*)$" },
      "Kimi-For-Coding",
    ),
    true,
  );
});

test("evaluateTraceDiagnosis passes all 6 checks on valid v4 experiment trace and catches $0.00, orphan, secret leak, and misaligned root_observation_id", () => {
  const makeExpMeta = (rootObsId = "root-01") => ({
    "attributes.langfuse.experiment.id": "exp-01",
    "attributes.langfuse.experiment.name": "dsh-kimi-v2-disciplined",
    "attributes.langfuse.experiment.dataset.id": "ds-01",
    "attributes.langfuse.experiment.item.id": "A1",
    "attributes.langfuse.experiment.item.root_observation_id": rootObsId,
    "attributes.langfuse.experiment.item.expected_output": "{\"exitCode\":0}",
  });

  const healthyObs = [
    {
      id: "root-01",
      type: "AGENT",
      isRootObservation: true,
      input: { task: "fix bug", apiKey: "[REDACTED]" },
      output: { ok: true },
      metadata: makeExpMeta("root-01"),
    },
    {
      id: "tool-01",
      parentObservationId: "root-01",
      type: "TOOL",
      name: "read",
      input: { file_path: "src/a.js" },
      output: "const a = 1;",
      metadata: makeExpMeta("root-01"),
    },
    {
      id: "gen-01",
      parentObservationId: "root-01",
      type: "GENERATION",
      name: "kimi-step",
      model: "kimi-for-coding",
      inputUsage: 1000,
      outputUsage: 500,
      totalUsage: 1500,
      calculatedTotalCost: 0.006,
      input: "prompt",
      output: "answer",
      metadata: makeExpMeta("root-01"),
    },
  ];

  const green = evaluateTraceDiagnosis(healthyObs, []);
  assert.equal(green.allGreen, true);
  assert.equal(green.passCount, 6);

  // Broken trace: orphan child, $0.00 cost, unmasked sk- secret, and wrong root_observation_id
  const brokenObs = [
    {
      id: "root-02",
      type: "AGENT",
      isRootObservation: true,
      input: "task",
      output: "leaked key " + "sk-" + "liveSecretKeyValue123456",
      metadata: makeExpMeta("wrong-root-id"),
    },
    {
      id: "orphan-tool",
      parentObservationId: "non-existent-parent",
      type: "TOOL",
      name: "bash",
      input: "ls",
      output: "ok",
      metadata: makeExpMeta("wrong-root-id"),
    },
    {
      id: "gen-02",
      parentObservationId: "root-02",
      type: "GENERATION",
      model: "custom-unpriced-llm",
      totalUsage: 800,
      calculatedTotalCost: 0,
      metadata: makeExpMeta("wrong-root-id"),
    },
  ];
  const broken = evaluateTraceDiagnosis(brokenObs, []);
  assert.equal(broken.ok, false);
  const byId = new Map(broken.checks.map((c) => [c.id, c]));
  assert.equal(byId.get("child_topology").status, "fail");
  assert.equal(byId.get("model_pricing").status, "fail");
  assert.deepEqual(byId.get("model_pricing").unpricedModels, ["custom-unpriced-llm"]);
  assert.equal(byId.get("secret_redaction").status, "fail");
  assert.equal(byId.get("experiment_binding").status, "fail");
});

test("evaluateDatasetBucketGuard validates 50/30/20 distribution and checkExternalLlmGatewayConfig detects SSRF & env drift", async () => {
  const balanced = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, metadata: { group: "A" } })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `c${i}`, metadata: { group: "C" } })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `b${i}`, metadata: { group: "B" } })),
  ];
  const guardOk = evaluateDatasetBucketGuard(balanced, "dsh-real-coding-benchmark-v1");
  assert.equal(guardOk.healthy, true);

  const gwFail = await checkExternalLlmGatewayConfig({
    endpointUrl: "http://" + ["10", "20", "30", "40"].join(".") + ":8080/v1",
    webWhitelistedHost: "api.moonshot.cn",
    workerWhitelistedHost: "",
    whitelistedIpSegments: "",
    skipDnsLookup: true,
  });
  assert.equal(gwFail.ok, false);
  assert.equal(gwFail.webWorkerAligned, false);
  assert.equal(gwFail.issues.some((i) => i.code === "PRIVATE_DNS_SSRF_BLOCK"), true);
  assert.equal(gwFail.issues.some((i) => i.code === "WEB_WORKER_ENV_DRIFT"), true);

  const gwMeta = await checkExternalLlmGatewayConfig({
    endpointUrl: "http://169.254.169.254/latest/meta-data",
    skipDnsLookup: true,
  });
  assert.equal(gwMeta.ok, false);
  assert.equal(gwMeta.issues[0].code, "METADATA_IP_BLOCKED");
});

test("Node onboarding SDK postScore redacts secret tokens in comment before network send", async () => {
  let capturedBody = null;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "score-1" }), { status: 200 });
  };
  try {
    configure({
      host: "http://127.0.0.1:4180",
      publicKey: "pk-test",
      secretKey: "sk-test",
    });
    const mockToken = "sk-" + "abcdef1234567890secret";
    await postScore({
      traceId: "trace-01",
      name: "p0_security_redline",
      value: 0,
      comment: `Found leaked token ${mockToken} and Bearer eyJhbGciOiJIUzI1NiJ9`,
    });
    assert.ok(capturedBody);
    assert.equal(capturedBody.comment.includes(mockToken), false);
    assert.equal(capturedBody.comment.includes("[REDACTED]"), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});
