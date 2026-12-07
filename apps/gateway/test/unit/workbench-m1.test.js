import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { postScore, configure } from "../../../../examples/agent-onboarding/node/tree-eval-sdk.mjs";
import { renderWorkbenchHtml } from "../../src/workbench/html-shell.js";
import {
  BUILTIN_ONBOARDING_TEMPLATES_DIR,
  checkExternalLlmGatewayConfig,
  evaluateDatasetBucketGuard,
  evaluateTraceDiagnosis,
  loadOnboardingTemplates,
  resolveOnboardingTemplatesDir,
} from "../../src/workbench/onboarding.js";
import { convertMillionTokenPrice, matchesModelDefinition } from "../../src/workbench/pricing-templates.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../../..");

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
      output: `leaked key ${["s", "k-", "liveSecretKeyValue123456"].join("")}`,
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
    endpointUrl: "http://10.20.30.40:8080/v1",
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
    await postScore({
      traceId: "trace-01",
      name: "p0_security_redline",
      value: 0,
      comment: `Found leaked token ${["s", "k-", "abcdef1234567890secret"].join("")} and Bearer eyJhbGciOiJIUzI1NiJ9`,
    });
    assert.ok(capturedBody);
    assert.equal(capturedBody.comment.includes(["s", "k-", "abcdef1234567890secret"].join("")), false);
    assert.equal(capturedBody.comment.includes("[REDACTED]"), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("loadOnboardingTemplates falls back to built-in src/data/onboarding-templates when templatesDir does not exist", async () => {
  const resolvedFallbackDir = await resolveOnboardingTemplatesDir({
    templatesDir: "/nonexistent-container-dir",
    candidateDirs: ["/nonexistent-repo-examples", "/nonexistent-container-mount"],
  });
  assert.equal(resolvedFallbackDir, BUILTIN_ONBOARDING_TEMPLATES_DIR);

  const fallbackResult = await loadOnboardingTemplates({
    templatesDir: "/nonexistent-container-dir",
    candidateDirs: ["/nonexistent-repo-examples", "/nonexistent-container-mount"],
    publicOrigin: "http://localhost:4180",
    maskedPublicKey: "te_pk_****8f2a",
    datasetName: "dsh-real-coding-benchmark-v1",
    projectName: "DeepSeek-Harness·真实Agent评测",
  });
  assert.ok(fallbackResult.runners.node.code.length > 100);
  assert.ok(fallbackResult.runners.python.code.length > 100);
  assert.ok(fallbackResult.sdks.node.code.length > 1000);
  assert.ok(fallbackResult.sdks.python.code.length > 1000);
  assert.ok(fallbackResult.aiPrompt.code.includes("TREE_EVAL_PUBLIC_KEY"));

  // Direct call with only nonexistent templatesDir also succeeds cleanly
  const directFallback = await loadOnboardingTemplates({
    templatesDir: "/nonexistent-container-dir",
    publicOrigin: "http://localhost:4180",
  });
  assert.ok(directFallback.runners.node.code.length > 100);
  assert.ok(directFallback.runners.python.code.length > 100);
  assert.ok(directFallback.sdks.node.code.length > 1000);
  assert.ok(directFallback.sdks.python.code.length > 1000);
  assert.ok(directFallback.aiPrompt.code.length > 100);
});

test("built-in src/data/onboarding-templates files match examples/agent-onboarding byte-for-byte", async () => {
  const relFiles = [
    "node/tree-eval-sdk.mjs",
    "node/run-eval.mjs",
    "python/tree_eval_sdk.py",
    "python/run_eval.py",
    "prompts/coding-agent-onboarding-zh.md",
  ];
  const examplesRoot = path.join(REPO_ROOT, "examples/agent-onboarding");

  for (const rel of relFiles) {
    const [srcBuf, builtinBuf] = await Promise.all([
      fs.readFile(path.join(examplesRoot, rel)),
      fs.readFile(path.join(BUILTIN_ONBOARDING_TEMPLATES_DIR, rel)),
    ]);
    assert.equal(
      Buffer.compare(srcBuf, builtinBuf),
      0,
      `模板文件 ${rel} 与 examples/agent-onboarding/${rel} 不一致`,
    );
  }
});

test("renderWorkbenchHtml renders unified 14-item 220px sidebar with icons and topbar project selector", () => {
  const html = renderWorkbenchHtml({
    pageKey: "onboarding",
    config: { brandName: "tree_eval", publicOrigin: "http://localhost:4180" },
    auth: {
      user: { name: "评测管理员", email: "demo@zhiwei.local" },
      organizations: [{ id: "zhiwei-org", name: "tree_eval" }],
      projects: [
        { id: "zhiwei-demo", name: "tree_eval-demo" },
        { id: "dsh-proj", name: "DeepSeek-Harness·真实Agent评测" },
      ],
    },
    activeProject: { id: "dsh-proj", name: "DeepSeek-Harness·真实Agent评测" },
  });

  // Zero brand leaks or mojibake
  assert.equal(/langfuse|pk-lf-|sk-lf-|v4\.79\.0/i.test(html), false);
  assert.equal(html.includes("\uFFFD"), false);

  // Extract sidebar and topbar slices
  const sidebarMatch = html.match(/<aside class="wb-sidebar"[\s\S]*?<\/aside>/);
  const topbarMatch = html.match(/<header class="wb-topbar">[\s\S]*?<\/header>/);
  assert.ok(sidebarMatch, "missing .wb-sidebar");
  assert.ok(topbarMatch, "missing .wb-topbar");
  const sidebarHtml = sidebarMatch[0];
  const topbarHtml = topbarMatch[0];

  // Sidebar has inline 24x24 logo, org pill, exact 3 group headings, no project select
  assert.equal(sidebarHtml.includes('width="24" height="24"'), true);
  assert.equal(sidebarHtml.includes("wb-org-pill"), true);
  assert.equal(sidebarHtml.includes("wb-project-select"), false);
  assert.equal(sidebarHtml.includes("特色工作台"), false);
  assert.equal(sidebarHtml.includes("原生评测资产"), false);
  assert.equal(sidebarHtml.includes("调用观测与配置"), false);

  const groupTitles = [...sidebarHtml.matchAll(/<div class="wb-nav-group-title">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(groupTitles, ["评测中心", "提示词与调试", "调用观测"]);

  // Exact 14 nav items in exact order, each with a 16x16 stroke="currentColor" SVG icon
  const navMatches = [
    ...sidebarHtml.matchAll(/<a href="[^"]+" class="wb-nav-item[^"]*"[^>]*>(<svg[^>]*>[\s\S]*?<\/svg>)<span>([^<]+)<\/span><\/a>/g),
  ];
  assert.equal(navMatches.length, 14);
  for (const m of navMatches) {
    assert.equal(m[1].includes('width="16" height="16"'), true);
    assert.equal(m[1].includes('stroke="currentColor"'), true);
  }
  const navLabels = navMatches.map((m) => m[2]);
  assert.deepEqual(navLabels, [
    "数据集",
    "评测实验",
    "自动评估器",
    "人工标注",
    "评分记录",
    "接入与体检",
    "规则与校准",
    "准入体检单",
    "提示词管理",
    "在线调试",
    "总览看板",
    "调用链路",
    "多轮会话",
    "项目设置",
  ]);
  assert.equal(sidebarHtml.includes('data-te-wb-nav="onboarding" aria-current="page"'), true);
  assert.equal(sidebarHtml.includes('data-te-wb-nav="evaluators"'), true);
  assert.equal(sidebarHtml.includes('data-te-wb-nav="reports"'), true);

  // Topbar owns #wb-project-select and user badge
  assert.equal(topbarHtml.includes('id="wb-project-select"'), true);
  assert.equal(topbarHtml.includes("DeepSeek-Harness·真实Agent评测"), true);
  assert.equal(topbarHtml.includes("wb-topbar-user"), true);
  assert.equal(topbarHtml.includes("评测管理员"), true);
});
