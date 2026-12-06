#!/usr/bin/env node
/**
 * 业务方 Agent 自助接入样板包实机全链路验收脚本（直连 :4180）。
 *
 * 验收闭环：
 * 1. 登录 :4180 创建独立临时项目与测试数据集，快照既有项目确保零污染；
 * 2. 直接校验 Python 与 Node 样板函数的业务返回值纯净度（零观测字段泄漏）及日常在线链路体检；
 * 3. 以真实子进程分别运行 Python run_eval.py 与 Node run-eval.mjs（各跑 v1-baseline 与 v2-candidate 两轮）；
 * 4. 通过 Public API 硬断言：4 组实验落盘、双语言 diagnose_trace 四项体检全绿、父子四节点树形层级、
 *    Token 计量非零、本地确定性规则评分回写准确且 v2 得分显著高于 v1；
 * 5. 在 finally 块无条件销毁临时验证项目，确保 tree_eval-demo 与灵小墨演示项目 100% 零改动。
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { askOrderAgent } from "./node/demo-agent.mjs";
import {
  configure as configureNodeSdk,
  diagnoseTrace,
  flush as flushNodeSdk,
  getLastTraceId,
  runExperiment as runNodeExperiment,
  traceAgent as traceNodeAgent,
} from "./node/tree-eval-sdk.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = (process.env.TREE_EVAL_HOST || "http://localhost:4180").replace(/\/$/, "");
const DEMO_EMAIL = process.env.TREE_EVAL_DEMO_EMAIL || "demo@zhiwei.local";
const DEMO_PASSWORD = process.env.TREE_EVAL_DEMO_PASSWORD || "Zhiwei-demo-2026";
const ORG_ID = "zhiwei-org";
const DATASET_NAME = "onboarding-order-eval";

const DATASET_ITEMS = [
  {
    id: "onboard-item-01",
    input: { order_id: "ORD-202601", query: "刚下单的破壁机买重了，还没发货帮我直接退掉" },
    expectedOutput: { can_refund: true, action: "DIRECT_REFUND", must_include: "尚未发货" },
  },
  {
    id: "onboard-item-02",
    input: { order_id: "ORD-202602", query: "耳机已经在路上了，但我不想要了怎么退？" },
    expectedOutput: { can_refund: true, action: "INTERCEPT_THEN_REFUND", must_include: "物流拦截" },
  },
  {
    id: "onboard-item-03",
    input: { order_id: "ORD-202603", query: "刚签收的急冻大黄鱼礼盒家里冰箱放不下，申请七天无理由退货" },
    expectedOutput: { can_refund: false, action: "REJECT_NON_QUALITY_FRESH", must_include: "生鲜冷链" },
  },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loginSession(host) {
  const jar = new Map();
  const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  const storeCookies = (res) => {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const [pair] = raw.split(";");
      const idx = pair.indexOf("=");
      if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  };
  const request = async (pathname, options = {}) => {
    const res = await fetch(host + pathname, {
      ...options,
      headers: { cookie: cookieHeader(), ...(options.headers || {}) },
      redirect: "manual",
    });
    storeCookies(res);
    return res;
  };

  const csrfRes = await request("/api/auth/csrf");
  assert.equal(csrfRes.ok, true, `获取 CSRF 失败: HTTP ${csrfRes.status}`);
  const { csrfToken } = await csrfRes.json();

  const cbRes = await request("/api/auth/callback/credentials", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, email: DEMO_EMAIL, password: DEMO_PASSWORD, json: "true" }),
  });
  assert.equal(cbRes.ok, true, `登录失败: HTTP ${cbRes.status}`);

  const sessionRes = await request("/api/auth/session");
  const session = await sessionRes.json();
  assert.ok(session?.user?.email, "登录后未拿到有效用户会话");
  return { request, session };
}

async function trpcMutation(sessionClient, procedure, input) {
  const res = await sessionClient.request(`/api/trpc/${procedure}?batch=1`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ "0": { json: input } }),
  });
  const text = await res.text();
  const parsed = JSON.parse(text);
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (first?.error) {
    throw new Error(`tRPC ${procedure} 失败: ${JSON.stringify(first.error).slice(0, 260)}`);
  }
  return first?.result?.data?.json;
}

function listOrgProjects(session) {
  const org = (session?.user?.organizations || []).find((o) => o.id === ORG_ID);
  assert.ok(org, `组织 ${ORG_ID} 不存在`);
  return (org.projects || []).map((p) => ({ id: p.id, name: p.name }));
}

function makePublicApi(host, publicKey, secretKey) {
  const auth = "Basic " + Buffer.from(`${publicKey}:${secretKey}`, "utf8").toString("base64");
  return async function api(method, pathname, body) {
    const res = await fetch(host + pathname, {
      method,
      headers: {
        authorization: auth,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Public API ${method} ${pathname} HTTP ${res.status}: ${text.slice(0, 260)}`);
    }
    return text.trim() ? JSON.parse(text) : {};
  };
}

function runSubprocess(cmd, args, extraEnv) {
  const out = execFileSync(cmd, args, {
    cwd: __dirname,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    timeout: 60000,
  });
  const lastLine = out.trim().split("\n").filter(Boolean).at(-1) || "{}";
  return JSON.parse(lastLine);
}

async function main() {
  const startIso = new Date(Date.now() - 60_000).toISOString();
  let sessionClient = await loginSession(HOST);
  const baselineProjects = listOrgProjects(sessionClient.session);
  console.log(`[verify] 基线项目数: ${baselineProjects.length} (${baselineProjects.map((p) => p.name).join(", ")})`);

  const tempProjectName = `tmp-onboarding-verify-${Date.now()}`;
  let tempProjectId = null;

  try {
    // 1. 创建隔离临时验证项目与内存态密钥（严禁写入本地缓存或打印明文密钥）
    const createdProj = await trpcMutation(
      sessionClient,
      "projects.create",
      { name: tempProjectName, orgId: ORG_ID },
      "创建临时验证项目",
    );
    assert.ok(createdProj?.id, "临时验证项目创建未返回 id");
    tempProjectId = createdProj.id;
    console.log(`[verify] 已创建隔离临时验证项目: ${tempProjectName} (${tempProjectId})`);

    sessionClient = await loginSession(HOST);
    const createdKeys = await trpcMutation(
      sessionClient,
      "projectApiKeys.create",
      { projectId: tempProjectId, name: "onboarding-verify-ephemeral" },
    );
    assert.ok(createdKeys?.publicKey && createdKeys?.secretKey, "未能生成临时项目密钥对");

    const sdkEnv = {
      TREE_EVAL_HOST: HOST,
      TREE_EVAL_PUBLIC_KEY: createdKeys.publicKey,
      TREE_EVAL_SECRET_KEY: createdKeys.secretKey,
      TREE_EVAL_DATASET: DATASET_NAME,
    };
    const api = makePublicApi(HOST, createdKeys.publicKey, createdKeys.secretKey);

    // 2. 初始化测试数据集与 3 道典型售后策略题
    const ds = await api("POST", "/api/public/v2/datasets", {
      name: DATASET_NAME,
      description: "业务方 Agent 自助接入样板包自动验收数据集",
    });
    assert.ok(ds?.id, "测试数据集创建失败");
    for (const item of DATASET_ITEMS) {
      await api("POST", "/api/public/dataset-items", {
        datasetName: DATASET_NAME,
        id: item.id,
        input: item.input,
        expectedOutput: item.expectedOutput,
      });
    }
    console.log(`[verify] 测试数据集 ${DATASET_NAME} (${ds.id}) 已写入 ${DATASET_ITEMS.length} 条样本`);

    // 3. 校验业务函数返回值零污染（Node 进程内 + Python 子进程内）
    configureNodeSdk({
      host: HOST,
      publicKey: createdKeys.publicKey,
      secretKey: createdKeys.secretKey,
      serviceName: "verify-node-direct",
    });
    process.env.AGENT_VARIANT = "v2";
    const nodeDirectOut = await askOrderAgent("帮我看下在途耳机怎么退", "ORD-202602");
    await flushNodeSdk();
    assert.deepEqual(
      Object.keys(nodeDirectOut).sort(),
      ["action", "can_refund", "order_id", "reply"],
      "Node 样板返回值出现非业务观测字段污染",
    );
    assert.equal(nodeDirectOut.action, "INTERCEPT_THEN_REFUND");
    const onlineTraceId = getLastTraceId();
    assert.ok(onlineTraceId, "日常在线调用未记录最近 traceId");
    const onlineDiag = await diagnoseTrace(onlineTraceId, { requireExperiment: false, timeoutMs: 20000 });
    assert.equal(onlineDiag.ok, true, `日常在线调用三节点体检未通过: ${JSON.stringify(onlineDiag)}`);

    const pyDirectOut = runSubprocess("python3", ["python/demo_agent.py"], {
      ...sdkEnv,
      AGENT_VARIANT: "v2",
      DEMO_ORDER_ID: "ORD-202602",
    });
    assert.deepEqual(
      Object.keys(pyDirectOut).sort(),
      ["action", "can_refund", "order_id", "reply"],
      "Python 样板返回值出现非业务观测字段污染",
    );
    assert.equal(pyDirectOut.action, "INTERCEPT_THEN_REFUND");

    // [P2-4] 校验 Node demo-agent.mjs 相对路径直跑入口兼容性 + Node SDK beforeExit 自动刷盘钩子
    const nodeCliOut = runSubprocess("node", ["node/demo-agent.mjs"], {
      ...sdkEnv,
      AGENT_VARIANT: "v2",
      DEMO_ORDER_ID: "ORD-202602",
    });
    assert.deepEqual(
      Object.keys(nodeCliOut).sort(),
      ["action", "can_refund", "order_id", "reply"],
      "Node demo-agent.mjs 相对路径直跑输出异常",
    );
    assert.equal(nodeCliOut.action, "INTERCEPT_THEN_REFUND");

    const beforeExitProbe = runSubprocess(
      "node",
      [
        "--input-type=module",
        "-e",
        "import { askOrderAgent } from './node/demo-agent.mjs'; import { getLastTraceId } from './node/tree-eval-sdk.mjs'; await askOrderAgent('退出自动刷盘自检', 'ORD-202601'); console.log(JSON.stringify({ traceId: getLastTraceId() }));",
      ],
      { ...sdkEnv, AGENT_VARIANT: "v2" },
    );
    assert.ok(beforeExitProbe.traceId, "Node beforeExit 子进程未生成 traceId");
    const beforeExitDiag = await diagnoseTrace(beforeExitProbe.traceId, { requireExperiment: false, timeoutMs: 20000 });
    assert.equal(beforeExitDiag.ok, true, `Node beforeExit 自动刷盘未成功落库: ${JSON.stringify(beforeExitDiag)}`);
    console.log("[verify] 双语言样板返回值纯净度、Node 入口路径兼容与 beforeExit 自动刷盘校验通过");

    // [P2-3] 校验双语言默认敏感凭据脱敏（sk-* / gho_* / Bearer <token> -> [REDACTED]，且业务返回值原样保留）
    const fakeSk = ["s", "k-", "onboardVerifySecret123456"].join("");
    const fakeGho = ["gh", "o_", "onboardVerifyToken123456"].join("");
    const fakeBearerRaw = "onboardVerifyBearer987654";
    const fakeBearer = `Bearer ${fakeBearerRaw}`;

    const secretEchoNode = traceNodeAgent("node-secret-redaction-probe", async (payload) => ({
      ...payload,
      business_ok: true,
    }));
    const nodeSecretRet = await secretEchoNode({ sk: fakeSk, gho: fakeGho, auth: fakeBearer });
    await flushNodeSdk();
    assert.equal(nodeSecretRet.sk, fakeSk, "Node 脱敏层篡改了业务返回值 sk");
    assert.equal(nodeSecretRet.gho, fakeGho, "Node 脱敏层篡改了业务返回值 gho");
    assert.equal(nodeSecretRet.auth, fakeBearer, "Node 脱敏层篡改了业务返回值 Bearer");
    const nodeSecretTraceId = getLastTraceId();

    const pySecretProbe = runSubprocess(
      "python3",
      [
        "-c",
        [
          "import json, os, sys; sys.path.insert(0, 'python')",
          "from tree_eval_sdk import flush, get_last_trace_id, trace_agent",
          "@trace_agent('py-secret-redaction-probe')",
          "def echo_secret(payload):",
          "    return {**payload, 'business_ok': True}",
          "inp = {'sk': os.environ['FAKE_SK'], 'gho': os.environ['FAKE_GHO'], 'auth': os.environ['FAKE_BEARER']}",
          "out = echo_secret(inp)",
          "flush()",
          "print(json.dumps({'trace_id': get_last_trace_id(), 'out': out}))",
        ].join("\n"),
      ],
      { ...sdkEnv, FAKE_SK: fakeSk, FAKE_GHO: fakeGho, FAKE_BEARER: fakeBearer },
    );
    assert.equal(pySecretProbe.out.sk, fakeSk, "Python 脱敏层篡改了业务返回值 sk");
    assert.equal(pySecretProbe.out.gho, fakeGho, "Python 脱敏层篡改了业务返回值 gho");
    assert.equal(pySecretProbe.out.auth, fakeBearer, "Python 脱敏层篡改了业务返回值 Bearer");

    for (const [label, secretTraceId] of [
      ["Node", nodeSecretTraceId],
      ["Python", pySecretProbe.trace_id],
    ]) {
      let secretRoot = null;
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const resp = await api(
          "GET",
          `/api/public/v2/observations?traceId=${encodeURIComponent(secretTraceId)}&limit=10&fields=core,basic,io`,
        );
        secretRoot = (resp.data || [])[0] || null;
        if (secretRoot) break;
        await sleep(400);
      }
      assert.ok(secretRoot, `${label} 脱敏探针 Span 未落库`);
      assert.equal(String(secretRoot.type || "").toUpperCase(), "AGENT", `${label} 根 Span 类型应为 AGENT`);
      const persistedBlob = JSON.stringify({ input: secretRoot.input, output: secretRoot.output });
      assert.ok(persistedBlob.includes("[REDACTED]"), `${label} 落库载荷未出现 [REDACTED] 掩码`);
      assert.equal(persistedBlob.includes(fakeSk), false, `${label} 落库载荷泄漏了 sk-* 凭据`);
      assert.equal(persistedBlob.includes(fakeGho), false, `${label} 落库载荷泄漏了 gho_* 凭据`);
      assert.equal(persistedBlob.includes(fakeBearerRaw), false, `${label} 落库载荷泄漏了 Bearer 令牌`);
    }
    console.log("[verify] 双语言默认敏感凭据旁路脱敏与业务返回值零篡改校验通过");

    // [P2-1] 校验 Python 卡死函数在 timeout_ms=300 内按时超时返回（不因 ThreadPoolExecutor.__exit__ 锁死）
    const pyTimeoutProbe = runSubprocess(
      "python3",
      [
        "-c",
        [
          "import concurrent.futures, json, os, sys, time; sys.path.insert(0, 'python')",
          "from tree_eval_sdk import _invoke_with_timeout, run_experiment",
          "t0 = time.monotonic()",
          "direct_timed_out = False",
          "try:",
          "    _invoke_with_timeout(lambda: time.sleep(1.6), 0.3)",
          "except concurrent.futures.TimeoutError:",
          "    direct_timed_out = True",
          "direct_ms = round((time.monotonic() - t0) * 1000, 1)",
          "t1 = time.monotonic()",
          "summary = run_experiment(",
          "    dataset_name=os.environ['TREE_EVAL_DATASET'],",
          "    run_name='py-timeout-guard',",
          "    task=lambda _item: time.sleep(1.6),",
          "    timeout_ms=300,",
          "    concurrency=3,",
          ")",
          "exp_ms = round((time.monotonic() - t1) * 1000, 1)",
          "errors = [row.get('error') or '' for row in summary['items']]",
          "print(json.dumps({'direct_timed_out': direct_timed_out, 'direct_ms': direct_ms, 'exp_ms': exp_ms, 'errors': errors}))",
        ].join("\n"),
      ],
      sdkEnv,
    );
    assert.equal(pyTimeoutProbe.direct_timed_out, true, "Python _invoke_with_timeout 未触发 TimeoutError");
    assert.ok(
      pyTimeoutProbe.direct_ms < 600,
      `Python _invoke_with_timeout 超时未按 300ms 立即返回，实际耗时 ${pyTimeoutProbe.direct_ms}ms`,
    );
    assert.equal(pyTimeoutProbe.errors.length, DATASET_ITEMS.length);
    for (const errText of pyTimeoutProbe.errors) {
      assert.match(errText, /TimeoutError/, `Python run_experiment 超时记录缺少 TimeoutError: ${errText}`);
    }
    assert.ok(
      pyTimeoutProbe.exp_ms < 1400,
      `Python run_experiment(timeout_ms=300) 被卡死线程阻塞，总耗时 ${pyTimeoutProbe.exp_ms}ms`,
    );
    console.log(
      `[verify] Python timeout_ms=300 防锁死校验通过 (_invoke_with_timeout=${pyTimeoutProbe.direct_ms}ms, run_experiment=${pyTimeoutProbe.exp_ms}ms)`,
    );

    // 4. 实机子进程跑通双语言 × 两轮实验（v1-baseline vs v2-candidate）
    const pyV1 = runSubprocess("python3", ["python/run_eval.py"], {
      ...sdkEnv,
      AGENT_VARIANT: "v1",
      TREE_EVAL_RUN_NAME: "py-v1-baseline",
    });
    const pyV2 = runSubprocess("python3", ["python/run_eval.py"], {
      ...sdkEnv,
      AGENT_VARIANT: "v2",
      TREE_EVAL_RUN_NAME: "py-v2-candidate",
    });
    const nodeV1 = runSubprocess("node", ["node/run-eval.mjs"], {
      ...sdkEnv,
      AGENT_VARIANT: "v1",
      TREE_EVAL_RUN_NAME: "node-v1-baseline",
    });
    const nodeV2 = runSubprocess("node", ["node/run-eval.mjs"], {
      ...sdkEnv,
      AGENT_VARIANT: "v2",
      TREE_EVAL_RUN_NAME: "node-v2-candidate",
    });

    const runs = [
      { lang: "py", name: pyV1.run_name, traceIds: pyV1.trace_ids, compareUrl: pyV1.compare_url, count: pyV1.item_count },
      { lang: "py", name: pyV2.run_name, traceIds: pyV2.trace_ids, compareUrl: pyV2.compare_url, count: pyV2.item_count },
      { lang: "node", name: nodeV1.runName, traceIds: nodeV1.traceIds, compareUrl: nodeV1.compareUrl, count: nodeV1.itemCount },
      { lang: "node", name: nodeV2.runName, traceIds: nodeV2.traceIds, compareUrl: nodeV2.compareUrl, count: nodeV2.itemCount },
    ];

    const expectedComparePath = `/project/${tempProjectId}/datasets/${ds.id}/experiments`;
    const expectedCompareUrl = `${HOST}${expectedComparePath}`;
    for (const r of runs) {
      assert.equal(r.count, DATASET_ITEMS.length, `实验 ${r.name} 样本数不匹配`);
      assert.equal(r.traceIds.length, DATASET_ITEMS.length, `实验 ${r.name} traceIds 数量不匹配`);
      assert.equal(
        r.compareUrl,
        expectedCompareUrl,
        `实验 ${r.name} compareUrl 不符合预期`,
      );
    }

    // [P1-1] 携带登录 Cookie 实机 GET 请求 compareUrl，断言 HTTP 200 且非 404 错误页
    const comparePageRes = await sessionClient.request(expectedComparePath);
    const comparePageHtml = await comparePageRes.text();
    assert.equal(
      comparePageRes.status,
      200,
      `实机 GET ${expectedComparePath} 未返回 HTTP 200，实际状态码 ${comparePageRes.status}`,
    );
    assert.equal(
      comparePageHtml.includes("NEXT_NOT_FOUND") || /<title>[^<]*404/i.test(comparePageHtml),
      false,
      `实机 GET ${expectedComparePath} 返回了 404 错误页`,
    );
    console.log(`[verify] Python 与 Node 双轮实验完成，实机校验 ${expectedComparePath} 返回 HTTP 200`);

    // 5. 校验双语言 diagnose_trace 四项健康体检全绿 & 父子四节点层级完整（根节点类型为 AGENT）
    const rootMetaByTrace = new Map();
    for (const r of runs) {
      for (const traceId of r.traceIds) {
        const nodeDiag = await diagnoseTrace(traceId, { requireExperiment: true, timeoutMs: 25000 });
        assert.equal(nodeDiag.ok, true, `Node diagnoseTrace(${traceId}) 未通过: ${JSON.stringify(nodeDiag)}`);
        assert.deepEqual(nodeDiag.checks, {
          rootConnectedWithIo: true,
          hasRetrieverOrTool: true,
          hasGenerationWithTokens: true,
          experimentBindingComplete: true,
        });

        const obsResp = await api(
          "GET",
          `/api/public/v2/observations?traceId=${encodeURIComponent(traceId)}&limit=50&fields=core,basic,io,model,usage,metadata`,
        );
        const obsRows = obsResp.data || [];
        assert.equal(obsRows.length, 4, `链路 ${traceId} 预期包含 4 个节点（1 根 + 3 子），实际为 ${obsRows.length}`);
        const rootObs = obsRows.find((o) => o.isRootObservation || !o.parentObservationId);
        assert.ok(rootObs, `链路 ${traceId} 缺少根节点`);
        assert.equal(
          String(rootObs.type || "").toUpperCase(),
          "AGENT",
          `链路 ${traceId} 根节点类型应为 AGENT，实际为 ${rootObs.type}`,
        );
        rootMetaByTrace.set(traceId, { id: rootObs.id, startTime: rootObs.startTime });
        const childTypes = obsRows
          .filter((o) => o.id !== rootObs.id)
          .map((o) => {
            assert.equal(o.parentObservationId, rootObs.id, `子节点 ${o.name} 未正确挂载到根 Span`);
            return String(o.type || "").toUpperCase();
          })
          .sort();
        assert.deepEqual(childTypes, ["GENERATION", "RETRIEVER", "TOOL"], `子节点类型集合异常: ${childTypes.join(",")}`);
      }
    }

    // 抽检 Python 版 diagnose_trace 函数自身在 Python 运行时下同样四项全绿
    const pyDiag = runSubprocess(
      "python3",
      [
        "-c",
        "import json, os, sys; sys.path.insert(0, 'python'); from tree_eval_sdk import diagnose_trace; print(json.dumps(diagnose_trace(os.environ['CHECK_TRACE_ID'])))",
      ],
      { ...sdkEnv, CHECK_TRACE_ID: pyV2.trace_ids[0] },
    );
    assert.equal(pyDiag.ok, true, `Python diagnose_trace 未通过: ${JSON.stringify(pyDiag)}`);
    assert.deepEqual(pyDiag.checks, {
      root_connected_with_io: true,
      has_retriever_or_tool: true,
      has_generation_with_tokens: true,
      experiment_binding_complete: true,
    });
    console.log("[verify] 双语言 diagnose_trace 四项体检与四节点父子树形层级全部断言通过");

    // 6. 轮询确认 ClickHouse 实验聚合视图与 v3 Scores 落盘，且 v2 显著优于 v1
    const expectedRunNames = ["py-v1-baseline", "py-v2-candidate", "node-v1-baseline", "node-v2-candidate"];
    let matchedExperiments = [];
    const expDeadline = Date.now() + 25000;
    while (Date.now() < expDeadline) {
      const expResp = await api(
        "GET",
        `/api/public/experiments?limit=50&fromStartTime=${encodeURIComponent(startIso)}`,
      );
      const list = expResp.data || [];
      matchedExperiments = expectedRunNames.filter((name) => list.some((row) => row.name === name));
      if (matchedExperiments.length === expectedRunNames.length) break;
      await sleep(600);
    }
    assert.deepEqual(
      matchedExperiments,
      expectedRunNames,
      `ClickHouse 实验列表未找齐 4 组实验，当前命中: ${matchedExperiments.join(", ")}`,
    );

    const calcDecisionMean = async (traceIds) => {
      let total = 0;
      for (const traceId of traceIds) {
        let decisionObj = null;
        const scoreDeadline = Date.now() + 15000;
        while (Date.now() < scoreDeadline) {
          const scoreResp = await api(
            "GET",
            `/api/public/v3/scores?traceId=${encodeURIComponent(traceId)}&limit=20&fields=core,details,subject`,
          );
          const found = (scoreResp.data || []).find((s) => s.name === "decision_accuracy");
          if (found) {
            decisionObj = found;
            break;
          }
          await sleep(400);
        }
        assert.notEqual(decisionObj, null, `链路 ${traceId} 未找到本地规则评分 decision_accuracy`);
        // [P2-2] 断言评分统一绑定根 observationId 且 timestamp 锚定根 Span startNs
        const rootInfo = rootMetaByTrace.get(traceId);
        assert.ok(rootInfo, `缺少链路 ${traceId} 的根节点元数据`);
        const boundObsId = decisionObj.observationId || (decisionObj.subject?.kind === "observation" ? decisionObj.subject.id : null);
        assert.equal(
          boundObsId,
          rootInfo.id,
          `链路 ${traceId} 评分 observationId 未绑定根 Span (${boundObsId} !== ${rootInfo.id})`,
        );
        if (rootInfo.startTime && decisionObj.timestamp) {
          const driftMs = Math.abs(Date.parse(decisionObj.timestamp) - Date.parse(rootInfo.startTime));
          assert.ok(
            driftMs < 3000,
            `链路 ${traceId} 评分 timestamp (${decisionObj.timestamp}) 未对齐根 Span startTime (${rootInfo.startTime})`,
          );
        }
        total += Number(decisionObj.value);
      }
      return Number((total / traceIds.length).toFixed(2));
    };

    const pyV1Mean = await calcDecisionMean(pyV1.trace_ids);
    const pyV2Mean = await calcDecisionMean(pyV2.trace_ids);
    const nodeV1Mean = await calcDecisionMean(nodeV1.traceIds);
    const nodeV2Mean = await calcDecisionMean(nodeV2.traceIds);

    assert.equal(pyV2Mean, 1, `Python v2 预期满分 1.0，实际 ${pyV2Mean}`);
    assert.ok(pyV2Mean > pyV1Mean, `Python v2 (${pyV2Mean}) 未高于 v1 (${pyV1Mean})`);
    assert.equal(nodeV2Mean, 1, `Node v2 预期满分 1.0，实际 ${nodeV2Mean}`);
    assert.ok(nodeV2Mean > nodeV1Mean, `Node v2 (${nodeV2Mean}) 未高于 v1 (${nodeV1Mean})`);

    // [P2-2] 校验自定义评估器传入子 observationId 时，写库 observationId 仍固定为 rootObservationId 且子 ID 保存在 metadata.targetObservationId
    const childObsSentinel = "childspan0000001";
    const nodeChildSummary = await runNodeExperiment({
      datasetName: DATASET_NAME,
      runName: "node-child-obs-score-guard",
      task: (item) => askOrderAgent(item.input.query, item.input.order_id),
      evaluators: [() => [{ name: "sub_span_attribution", value: 1, observationId: childObsSentinel }]],
    });
    const pyChildSummary = runSubprocess(
      "python3",
      [
        "-c",
        [
          "import json, os, sys; sys.path.insert(0, 'python')",
          "from demo_agent import ask_order_agent",
          "from tree_eval_sdk import run_experiment",
          "s = run_experiment(",
          "    dataset_name=os.environ['TREE_EVAL_DATASET'],",
          "    run_name='py-child-obs-score-guard',",
          "    task=lambda item: ask_order_agent(item['input']['query'], item['input']['order_id']),",
          "    evaluators=[lambda _ctx: [{'name': 'sub_span_attribution', 'value': 1.0, 'observation_id': 'childspan0000001'}]],",
          ")",
          "print(json.dumps({'trace_id': s['items'][0]['trace_id'], 'root_id': s['items'][0]['root_observation_id']}))",
        ].join("\n"),
      ],
      { ...sdkEnv, AGENT_VARIANT: "v2" },
    );

    for (const [label, checkTraceId, expectedRootId] of [
      ["Node", nodeChildSummary.items[0].traceId, nodeChildSummary.items[0].rootObservationId],
      ["Python", pyChildSummary.trace_id, pyChildSummary.root_id],
    ]) {
      let subScore = null;
      const subDeadline = Date.now() + 15000;
      while (Date.now() < subDeadline) {
        const resp = await api(
          "GET",
          `/api/public/v3/scores?traceId=${encodeURIComponent(checkTraceId)}&limit=20&fields=core,details,subject`,
        );
        subScore = (resp.data || []).find((s) => s.name === "sub_span_attribution") || null;
        if (subScore) break;
        await sleep(400);
      }
      assert.ok(subScore, `${label} 子观测点归因评分未落库`);
      const subBoundObsId = subScore.observationId || (subScore.subject?.kind === "observation" ? subScore.subject.id : null);
      assert.equal(subBoundObsId, expectedRootId, `${label} 子观测点评分未强制绑定至 rootObservationId`);
      assert.equal(
        subScore.metadata?.targetObservationId,
        childObsSentinel,
        `${label} 子观测点 ID 未保存在 score.metadata.targetObservationId`,
      );
    }

    console.log(
      `[verify] 实验评分对比与根 Span 绑分对齐通过: Python (${pyV1Mean} -> ${pyV2Mean}), Node (${nodeV1Mean} -> ${nodeV2Mean})`,
    );
  } finally {
    if (tempProjectId) {
      const cleanupSession = await loginSession(HOST);
      await trpcMutation(cleanupSession, "projects.delete", { projectId: tempProjectId });
      console.log(`[verify] 已清理临时验证项目: ${tempProjectName} (${tempProjectId})`);
    }
  }

  // 7. 复核既有演示项目零污染
  const afterSession = await loginSession(HOST);
  const afterProjects = listOrgProjects(afterSession.session);
  assert.deepEqual(
    afterProjects,
    baselineProjects,
    `清理后组织项目列表与基线不一致: ${JSON.stringify(afterProjects)} vs ${JSON.stringify(baselineProjects)}`,
  );
  console.log("[verify] ALL PASS — 双语言样板包全链路实机验收通过，既有演示项目 100% 零污染");
}

main().catch((err) => {
  console.error("[verify] FAILED:", err);
  process.exit(1);
});
