#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPERIMENT_ITEM_COUNT = 2;
const BUCKET_COUNT = 11;
const BUCKET_MS = 2 * 60 * 60 * 1000;

const MODELS = [
  { modelName: "DeepSeek-V3", matchPattern: "(?i)^DeepSeek-V3$", inputPrice: 0.00000027, outputPrice: 0.0000011, unit: "TOKENS" },
  { modelName: "Qwen2.5-72B", matchPattern: "(?i)^Qwen2\\.5-72B$", inputPrice: 0.0000004, outputPrice: 0.0000012, unit: "TOKENS" },
  { modelName: "Doubao-1.5-Pro", matchPattern: "(?i)^Doubao-1\\.5-Pro$", inputPrice: 0.00000012, outputPrice: 0.0000003, unit: "TOKENS" },
];

const DATASETS = [
  {
    name: "kf-rag-benchmark",
    description: "客服知识库问答与 RAG 评测集",
    metadata: { zhName: "客服 RAG 评测", scene: "rag" },
    items: [
      ["missing-item", { question: "订单已签收但包裹少一件应如何处理" }, { answer: "请在签收后 48 小时内提交少件工单并上传开箱视频" }],
      ["shipping", { question: "满 99 元包邮是否包含偏远地区" }, { answer: "内地满 99 元包邮，新疆、西藏、青海需另付续重运费" }],
      ["invoice", { question: "如何获取电子发票" }, { answer: "在订单详情页申请开票，电子发票会发送到下单邮箱" }],
      ["return", { question: "七天无理由退货是否包含已拆封食品" }, { answer: "预包装食品拆封后不支持七天无理由退货" }],
      ["coupon", { question: "满减券和会员折扣能否同时使用" }, { answer: "两者互斥，系统自动选择优惠更大的一项" }],
      ["warranty", { question: "笔记本保修是否包含意外进液" }, { answer: "标准保修不含进液、跌落和私拆" }],
      ["account", { question: "如何注销账号" }, { answer: "在设置隐私中提交注销，15 日内可撤回" }],
      ["password", { question: "收不到验证码应如何重置密码" }, { answer: "先检查短信拦截，失败后转人工核验" }],
    ],
  },
  {
    name: "agent-ticket-eval",
    description: "客服工单路由与多工具 Agent 评测集",
    metadata: { zhName: "工单路由评测", scene: "agent" },
    items: [
      ["refund", { intent: "已发货订单直接退款" }, { route: "logistics.lookup->refund.create" }],
      ["escalate", { intent: "投诉客服态度要求主管" }, { route: "ticket.escalate" }],
      ["tracking", { intent: "查询包裹轨迹" }, { route: "logistics.lookup" }],
      ["invoice", { intent: "重开公司增值税发票" }, { route: "invoice.reissue" }],
      ["security", { intent: "账号锁定怀疑被盗" }, { route: "security.lockdown" }],
      ["presale", { intent: "品规咨询与以旧换新" }, { route: "catalog.qa" }],
      ["followup", { intent: "催促退款到账" }, { route: "refund.status" }],
      ["abuse", { intent: "辱骂威胁闹事" }, { route: "security.human_handoff" }],
    ],
  },
];

const PROMPTS = [
  {
    name: "kf-rag-answer",
    versions: [
      { labels: ["staging"], prompt: "你是客服知识库助手。只根据检索到的片段回答。问题：{{question}}\n片段：{{context}}" },
      { labels: ["production"], prompt: "你是东华研发中心客服助手。先给结论再给依据。若片段不足以回答就说不确定。\n问题：{{question}}\n片段：{{context}}" },
    ],
  },
  {
    name: "agent-ticket-router",
    versions: [
      { labels: ["staging"], prompt: "根据用户意图选择路由工具。意图：{{intent}}\n只输出 JSON：{\"route\":\"...\"}" },
      { labels: ["production"], prompt: "你是工单路由器。优先识别退款、投诉、物流、发票、安全。\n意图：{{intent}}\n输出 JSON：{\"route\":\"...\",\"needHuman\":false}" },
    ],
  },
];

const MULTI_SESSIONS = [
  {
    id: "te-demo-session-return", userId: "te-demo-user-chen", name: "退货售后",
    turns: [
      ["我要把已发货的耳机退了", "已发货订单可先拦截，拦截失败后再走签收退货"],
      ["那我现在申请拦截", "已创建拦截工单 RMA-8821，结果会通过短信同步"],
      ["如果拦截失败怎么办", "签收后 7 天内保持商品完好即可申请无理由退货"],
      ["退款什么时候到账", "仓库验收后 1 个工作日内原路退回，银行到账通常需要 1-3 天"],
    ],
  },
  {
    id: "te-demo-session-invoice", userId: "te-demo-user-lin", name: "发票重开",
    turns: [
      ["我要把发票改成公司抬头", "请提供公司全称、税号和需要重开的订单号"],
      ["抬头是东华研发中心，税号 91310000DEMO", "信息已校验，原电子发票将作废并重开"],
      ["邮箱改成 finance@example.com", "接收邮箱已更新，新发票会发送到该邮箱"],
      ["多久能收到", "通常 10 分钟内发送，高峰期不超过 2 小时"],
    ],
  },
  {
    id: "te-demo-session-logistics", userId: "te-demo-user-wang", name: "物流异常",
    turns: [
      ["我的包裹到哪了", "包裹已到上海青浦分拨中心，等待下一班次扫描"],
      ["为什么两天没有更新", "干线运输可能漏扫，我先为你发起物流核查"],
      ["会影响明天派送吗", "若今晚恢复扫描，预计明天下午派送，否则顺延一天"],
      ["帮我催一下", "已升级加急核查，承运商会在 4 小时内反馈"],
    ],
  },
  {
    id: "te-demo-session-security", userId: "te-demo-user-zhao", name: "账号安全",
    turns: [
      ["账号突然锁定，怀疑被盗", "已临时冻结敏感操作，请先确认最近登录设备"],
      ["有一台陌生手机登录过", "该设备会话已注销，建议立即重置密码"],
      ["验证码一直收不到", "可切换语音验证码，仍失败则转人工身份核验"],
      ["重置后还要做什么", "请检查绑定手机和邮箱，并开启登录二次验证"],
    ],
  },
];

const SINGLE_TURNS = [
  ["RAG 退货政策", "七天无理由能退食品吗", "拆封食品不支持七天无理由退货"],
  ["RAG 运费", "新疆能包邮吗", "新疆不参与满 99 元包邮，需支付续重运费"],
  ["投诉升级", "我要找主管", "已升级投诉队列，主管会在 30 分钟内回电"],
  ["会员权益", "会员价能和优惠券叠加吗", "会员价与满减券互斥，系统会选择更优方案"],
  ["保修咨询", "进水属于保修吗", "标准保修不包含进液，可转付费检测"],
  ["密码重置", "没有旧手机怎么重置", "可通过人工核验身份后更换绑定手机"],
  ["发票下载", "电子发票在哪里下载", "订单详情页的开票记录中可下载 PDF"],
  ["改地址", "还没发货能改地址吗", "未出库订单可在订单详情中修改一次地址"],
  ["取消订单", "刚下单能取消吗", "未进入拣货时可自助取消并原路退款"],
  ["价保申请", "买贵了什么规则", "签收前 7 天内同款降价可申请一次价保"],
  ["赠品漏发", "少了一个赠品", "请上传包裹照片，核实后安排补发"],
  ["签收未收到", "显示签收但没拿到", "已联系网点核查签收人和放置位置"],
  ["退款进度", "退货签收后还没退款", "仓库验收完成，退款已进入银行处理队列"],
  ["人工客服", "转人工", "已为你接入人工客服，当前预计等待 2 分钟"],
  ["发票税率", "发票税率是多少", "按商品类目和开票主体适用税率开具"],
  ["订单拆分", "为什么收到两个包裹", "部分商品从不同仓库发出，会拆成多个包裹"],
  ["修改手机号", "换手机后怎么改绑定", "可在账号安全中通过原手机或人工核验修改"],
  ["优惠券失效", "优惠券为什么不能用了", "该券仅限指定品类，结算页会显示不可用原因"],
  ["评价申诉", "误触差评能改吗", "可在评价记录中提交一次修改或申诉"],
  ["企业采购", "支持对公付款吗", "企业订单支持对公转账，需先完成企业认证"],
  ["以旧换新", "旧机估价怎么算", "估价由机型、成色和功能检测结果共同确定"],
  ["预约配送", "能约周末送货吗", "支持选择可选时段，具体以收货地运力为准"],
  ["安装服务", "空调包含安装吗", "基础安装免费，高空和加长管线可能产生费用"],
  ["发票冲红", "公司信息错了怎么办", "先冲红原发票，再用正确信息重新开具"],
];

const ERROR_TRACE_INDEXES = new Set([6, 17, 29, 35]);

function padHex(value, size) {
  return value.toString(16).padStart(size, "0");
}
function traceId(value) { return "a".repeat(30) + padHex(value, 2); }
function spanId(value) { return "b".repeat(14) + padHex(value, 2); }
function experimentId(value) { return "exp-" + padHex(value, 12); }
function kv(key, value) {
  if (value == null) return null;
  return { key, value: { stringValue: String(value) } };
}
function kvInt(key, value) { return { key, value: { intValue: value } }; }
function kvDouble(key, value) { return { key, value: { doubleValue: value } }; }

function buildAttributes(spec) {
  const attributes = [
    kv("langfuse.session.id", spec.sessionId),
    kv("session.id", spec.sessionId),
    kv("langfuse.user.id", spec.userId),
    kv("user.id", spec.userId),
    kv("langfuse.trace.name", spec.traceName),
    kv("langfuse.environment", "default"),
    kv("langfuse.observation.type", spec.type),
    kv("langfuse.observation.level", spec.error ? "ERROR" : "DEFAULT"),
    kv("langfuse.observation.input", spec.input),
    kv("langfuse.observation.output", spec.output),
  ];
  if (spec.error) attributes.push(kv("langfuse.observation.status_message", spec.error));
  if (spec.type === "generation") {
    attributes.push(
      kv("langfuse.observation.model.name", spec.model),
      kv("gen_ai.request.model", spec.model),
      kv("langfuse.observation.usage_details", JSON.stringify({ input: spec.inputTokens, output: spec.outputTokens, total: spec.inputTokens + spec.outputTokens })),
      kvInt("gen_ai.usage.input_tokens", spec.inputTokens),
      kvInt("gen_ai.usage.output_tokens", spec.outputTokens),
      kvInt("gen_ai.usage.total_tokens", spec.inputTokens + spec.outputTokens),
    );
  }
  if (spec.experiment) {
    attributes.push(
      kv("langfuse.experiment.id", spec.experiment.id),
      kv("langfuse.experiment.name", spec.experiment.name),
      kv("langfuse.experiment.dataset.id", spec.experiment.datasetId),
      kv("langfuse.experiment.item.id", spec.experiment.itemId),
      kv("langfuse.experiment.item.root_observation_id", spec.experiment.rootObservationId),
      kv("langfuse.experiment.item.expected_output", spec.experiment.expectedOutput),
    );
  }
  if (spec.includeCostFallback) attributes.push(kvDouble("gen_ai.usage.cost", spec.estimatedCost));
  return attributes.filter(Boolean);
}

function buildSpan(spec, ids) {
  const startNs = BigInt(spec.startMs) * 1000000n;
  const endNs = BigInt(spec.startMs + spec.durationMs) * 1000000n;
  return {
    traceId: ids.traceId,
    spanId: ids.spanId,
    parentSpanId: ids.parentSpanId,
    name: spec.name,
    kind: 1,
    startTimeUnixNano: startNs.toString(),
    endTimeUnixNano: endNs.toString(),
    attributes: buildAttributes(spec),
    status: spec.error ? { code: 2, message: spec.error } : { code: 1 },
  };
}

function buildDemoData(includeCostFallback, datasetRecords, now = new Date()) {
  const firstBucketMs = now.getTime() - 22 * 60 * 60 * 1000;
  const traces = [];
  const spans = [];
  const scores = [];
  let nextTrace = 1;
  let nextSpan = 1;

  const addTrace = (spec) => {
    const number = nextTrace++;
    const currentTraceId = traceId(number);
    const rootSpanId = spanId(nextSpan++);
    const generationSpanId = spanId(nextSpan++);
    const retrieverSpanId = spec.hasRetriever ? spanId(nextSpan++) : null;
    const modelSpec = MODELS[number % MODELS.length];
    const startMs = firstBucketMs + spec.bucket * BUCKET_MS + spec.offsetMs;
    const error = Boolean(spec.error);
    const outputTokens = error ? 0 : spec.outputTokens;
    const estimatedCost = spec.inputTokens * modelSpec.inputPrice + outputTokens * modelSpec.outputPrice;
    const common = { sessionId: spec.sessionId, userId: spec.userId, traceName: spec.traceName, experiment: spec.experiment, includeCostFallback };

    spans.push(buildSpan({ ...common, name: spec.rootName || "request", type: "span", input: spec.input, output: spec.output, startMs, durationMs: spec.durationMs, error: false }, { traceId: currentTraceId, spanId: rootSpanId }));
    if (spec.hasRetriever) {
      spans.push(buildSpan({ ...common, name: "knowledge-retriever", type: "retriever", input: spec.input, output: "命中 3 条知识片段，最高相关度 0.91", startMs: startMs + 30, durationMs: Math.min(420, Math.max(120, Math.floor(spec.durationMs * 0.12))), error: false }, { traceId: currentTraceId, spanId: retrieverSpanId, parentSpanId: rootSpanId }));
    }
    const generationStart = startMs + (spec.hasRetriever ? 180 : 60);
    spans.push(buildSpan({
      ...common, name: spec.generationName || "模型生成", type: "generation", input: spec.input, output: spec.output,
      model: spec.experimentModel || modelSpec.modelName, inputTokens: spec.inputTokens, outputTokens, estimatedCost,
      startMs: generationStart, durationMs: Math.max(300, spec.durationMs - (generationStart - startMs) - 20), error,
    }, { traceId: currentTraceId, spanId: generationSpanId, parentSpanId: rootSpanId }));

    const trace = { number, traceId: currentTraceId, rootSpanId, generationSpanId, traceName: spec.traceName, sessionId: spec.sessionId, experiment: spec.experiment };
    traces.push(trace);
    return trace;
  };

  const sessionBuckets = [0, 3, 6, 9];
  MULTI_SESSIONS.forEach((session, sessionIndex) => {
    session.turns.forEach(([input, output], turnIndex) => {
      const traceNumber = sessionIndex * 4 + turnIndex;
      const trace = addTrace({
        sessionId: session.id, userId: session.userId, traceName: session.name + " - 第 " + (turnIndex + 1) + " 轮",
        input, output, bucket: sessionBuckets[sessionIndex], offsetMs: turnIndex * 90000,
        durationMs: ERROR_TRACE_INDEXES.has(traceNumber) ? 8200 : 900 + turnIndex * 260,
        inputTokens: 3200 + sessionIndex * 700 + turnIndex * 240, outputTokens: 520 + turnIndex * 180,
        hasRetriever: turnIndex % 2 === 0,
        error: ERROR_TRACE_INDEXES.has(traceNumber) ? "上游模型请求超时，请稍后重试" : null,
      });
      if (turnIndex === 3) scores.push({ id: "te-demo-score-satisfaction-" + sessionIndex, traceId: trace.traceId, observationId: trace.generationSpanId, name: "满意度", value: 4 + (sessionIndex % 2), dataType: "NUMERIC" });
    });
  });

  SINGLE_TURNS.forEach(([traceName, input, output], index) => {
    const traceNumber = MULTI_SESSIONS.length * 4 + index;
    const trace = addTrace({
      sessionId: "te-demo-session-single-" + padHex(index + 1, 2), userId: "te-demo-user-" + padHex((index % 6) + 1, 2),
      traceName, input, output, bucket: index % BUCKET_COUNT, offsetMs: (Math.floor(index / BUCKET_COUNT) + 1) * 18 * 60 * 1000,
      durationMs: ERROR_TRACE_INDEXES.has(traceNumber) ? 9100 : 650 + (index % 7) * 480,
      inputTokens: 2800 + (index % 8) * 520, outputTokens: 460 + (index % 6) * 170, hasRetriever: index % 2 === 0,
      error: ERROR_TRACE_INDEXES.has(traceNumber) ? "知识库连接超时，未生成回答" : null,
    });
    if (index % 5 === 0) {
      scores.push({ id: "te-demo-score-accuracy-" + index, traceId: trace.traceId, observationId: trace.generationSpanId, name: "准确性", value: Number((0.82 + (index % 4) * 0.04).toFixed(2)), dataType: "NUMERIC" });
      scores.push({ id: "te-demo-score-faithfulness-" + index, traceId: trace.traceId, observationId: trace.generationSpanId, name: "忠实度", value: Number((0.86 + (index % 3) * 0.04).toFixed(2)), dataType: "NUMERIC" });
    }
  });

  const experimentSpecs = [];
  for (const dataset of DATASETS) {
    const record = datasetRecords[dataset.name];
    experimentSpecs.push(
      { id: experimentId(experimentSpecs.length + 1), name: dataset.name + "｜基线版 Qwen2.5-72B", record, model: "Qwen2.5-72B" },
      { id: experimentId(experimentSpecs.length + 2), name: dataset.name + "｜优化版 DeepSeek-V3 PromptV2", record, model: "DeepSeek-V3" },
    );
  }
  experimentSpecs.forEach((experiment, experimentIndex) => {
    for (let itemIndex = 0; itemIndex < EXPERIMENT_ITEM_COUNT; itemIndex += 1) {
      const item = experiment.record.items[itemIndex];
      const expectedOutput = item.expectedOutput.answer || item.expectedOutput.route;
      const rootObservationId = spanId(nextSpan);
      const metadata = { id: experiment.id, name: experiment.name, datasetId: experiment.record.id, itemId: item.id, rootObservationId, expectedOutput: JSON.stringify(expectedOutput) };
      const trace = addTrace({
        sessionId: "te-demo-experiment-" + experimentIndex + "-" + itemIndex, userId: "te-demo-evaluator",
        traceName: experiment.name, input: JSON.stringify(item.input),
        output: experimentIndex % 2 === 0 ? JSON.stringify(item.expectedOutput) : JSON.stringify({ answer: expectedOutput + "（优化版回答）", confidence: 0.94 }),
        bucket: [1, 2, 4, 5, 7, 8, 10, 0][experimentIndex * EXPERIMENT_ITEM_COUNT + itemIndex], offsetMs: (35 + itemIndex * 8) * 60 * 1000,
        durationMs: 1200 + experimentIndex * 180 + itemIndex * 90, inputTokens: 4200 + itemIndex * 500,
        outputTokens: 760 + experimentIndex * 80, hasRetriever: false, experiment: metadata, experimentModel: experiment.model,
      });
      scores.push(
        { id: trace.traceId + "-accuracy", traceId: trace.traceId, observationId: trace.generationSpanId, name: "准确性", value: experimentIndex % 2 === 0 ? 0.78 + itemIndex * 0.03 : 0.92 + itemIndex * 0.02, dataType: "NUMERIC" },
        { id: trace.traceId + "-faithfulness", traceId: trace.traceId, observationId: trace.generationSpanId, name: "忠实度", value: experimentIndex % 2 === 0 ? 0.81 : 0.95, dataType: "NUMERIC" },
        { id: trace.traceId + "-satisfaction", traceId: trace.traceId, observationId: trace.generationSpanId, name: "满意度", value: experimentIndex % 2 === 0 ? 3 : 5, dataType: "NUMERIC" },
      );
    }
  });
  return { traces, spans, scores };
}

async function loadEnv() {
  const env = { ...process.env };
  for (const rel of ["deploy/.env", "deploy/.env.example"]) {
    try {
      const text = await fs.readFile(path.join(ROOT, rel), "utf8");
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        let value = trimmed.slice(eq + 1);
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
        if (env[key] === undefined) env[key] = value;
      }
    } catch {}
  }
  return env;
}

function client(env) {
  const host = (env.LANGFUSE_HOST || env.PUBLIC_ORIGIN || "http://localhost:4180").replace(/\/$/, "");
  const publicKey = env.LANGFUSE_PUBLIC_KEY || env.LANGFUSE_INIT_PROJECT_PUBLIC_KEY;
  const secretKey = env.LANGFUSE_SECRET_KEY || env.LANGFUSE_INIT_PROJECT_SECRET_KEY;
  if (!publicKey || !secretKey) throw new Error("缺少 LANGFUSE_INIT_PROJECT_PUBLIC_KEY / SECRET_KEY");
  const auth = "Basic " + Buffer.from(publicKey + ":" + secretKey).toString("base64");
  async function request(method, pathname, body, extraHeaders) {
    const response = await fetch(host + pathname, {
      method,
      headers: { authorization: auth, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...(extraHeaders || {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
    return { ok: response.ok, status: response.status, json, text };
  }
  return { host, request };
}

function assertOk(response, action) {
  if (!response.ok) throw new Error(action + " failed " + response.status + " " + response.text);
  return response.json;
}

async function waitHealth(api) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(api.host + "/api/public/health");
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("上游 /api/public/health 60s 内未就绪");
}

async function ensureModels(api) {
  const firstPage = assertOk(await api.request("GET", "/api/public/models?page=1&limit=100"), "list models");
  const models = [...(firstPage.data || [])];
  const totalPages = firstPage.meta?.totalPages || 1;
  for (let page = 2; page <= totalPages; page += 1) {
    const response = assertOk(await api.request("GET", "/api/public/models?page=" + page + "&limit=100"), "list models page " + page);
    models.push(...(response.data || []));
  }
  const existing = new Set(models.map((model) => model.modelName));
  for (const model of MODELS) {
    if (existing.has(model.modelName)) {
      console.log("[seed] model exists", model.modelName);
      continue;
    }
    assertOk(await api.request("POST", "/api/public/models", model), "create model " + model.modelName);
    console.log("[seed] model created", model.modelName);
  }
}

async function ensureDataset(api, spec) {
  let dataset = (await api.request("GET", "/api/public/v2/datasets/" + encodeURIComponent(spec.name))).json;
  if (!dataset || !dataset.id) {
    dataset = assertOk(await api.request("POST", "/api/public/v2/datasets", { name: spec.name, description: spec.description, metadata: spec.metadata }), "create dataset " + spec.name);
    console.log("[seed] dataset created", spec.name);
  } else console.log("[seed] dataset exists", spec.name);
  const items = [];
  for (const [suffix, input, expectedOutput] of spec.items) {
    const item = assertOk(await api.request("POST", "/api/public/dataset-items", {
      id: "te-demo-item-" + spec.name + "-" + suffix, datasetName: spec.name, input, expectedOutput, metadata: { source: "tree_eval-seed" },
    }), "upsert dataset item " + suffix);
    items.push({ id: item.id, input, expectedOutput });
  }
  return { id: dataset.id, name: dataset.name, items };
}

async function ensurePrompt(api, spec) {
  const existing = await api.request("GET", "/api/public/v2/prompts/" + encodeURIComponent(spec.name) + "?label=latest");
  if (existing.ok) {
    console.log("[seed] prompt exists", spec.name);
    return;
  }
  for (const version of spec.versions) {
    assertOk(await api.request("POST", "/api/public/v2/prompts", { name: spec.name, prompt: version.prompt, labels: version.labels, type: "text" }), "create prompt " + spec.name);
  }
  console.log("[seed] prompt created", spec.name);
}

async function ingestSpans(api, spans) {
  const payload = { resourceSpans: [{ resource: { attributes: [kv("service.name", "tree-eval-demo")] }, scopeSpans: [{ scope: { name: "tree-eval-seed", version: "2.0.0" }, spans }] }] };
  assertOk(await api.request("POST", "/api/public/otel/v1/traces", payload, { "x-langfuse-ingestion-version": "4" }), "otel ingest");
  console.log("[seed] otel spans", spans.length);
}

async function upsertScores(api, scores) {
  for (const score of scores) assertOk(await api.request("POST", "/api/public/scores", { ...score, comment: "tree_eval 演示评分" }), "score " + score.id);
  console.log("[seed] scores", scores.length);
}

async function ensureScoreConfig(api) {
  const response = assertOk(await api.request("GET", "/api/public/score-configs?limit=100"), "list score configs");
  const existing = (response.data || []).find((row) => row.name === "准确性");
  if (existing) return existing.id;
  const created = assertOk(await api.request("POST", "/api/public/score-configs", { name: "准确性", dataType: "NUMERIC", minValue: 0, maxValue: 1 }), "create score config");
  return created.id;
}

async function ensureAnnotationQueue(api, traces) {
  const configId = await ensureScoreConfig(api);
  const response = assertOk(await api.request("GET", "/api/public/annotation-queues?limit=100"), "list annotation queues");
  let queue = (response.data || []).find((row) => row.name === "客服回复质检队列");
  if (!queue) queue = assertOk(await api.request("POST", "/api/public/annotation-queues", { name: "客服回复质检队列", description: "中文客服多轮会话人工复核", scoreConfigIds: [configId] }), "create annotation queue");
  const existingItems = assertOk(await api.request("GET", "/api/public/annotation-queues/" + queue.id + "/items?limit=100"), "list annotation queue items");
  const existing = new Set((existingItems.data || []).map((item) => item.objectId + ":" + item.status));
  const statuses = ["PENDING", "PENDING", "PENDING", "PENDING", "PENDING", "COMPLETED", "COMPLETED"];
  for (let index = 0; index < statuses.length; index += 1) {
    const trace = traces[index * 5];
    const key = trace.traceId + ":" + statuses[index];
    if (existing.has(key)) continue;
    assertOk(await api.request("POST", "/api/public/annotation-queues/" + queue.id + "/items", { objectId: trace.traceId, objectType: "TRACE", status: statuses[index] }), "create annotation queue item " + index);
  }
  console.log("[seed] annotation queue items", statuses.length);
}

async function validateSeed(api, expected) {
  const deadline = Date.now() + 30000;
  let last = {};
  while (Date.now() < deadline) {
    const observationsResponse = assertOk(await api.request("GET", "/api/public/v2/observations?limit=1000&fields=core,basic,model,usage,trace_context"), "validate observations");
    const seeded = (observationsResponse.data || []).filter((row) => expected.traceIds.has(row.traceId));
    const sessionIds = new Set(seeded.map((row) => row.sessionId).filter(Boolean));
    let calculatedTotalCost = Math.max(0, ...seeded.filter((row) => row.type === "GENERATION").map((row) => Number(row.calculatedTotalCost ?? row.totalCost ?? 0)));
    if (!(calculatedTotalCost > 0)) {
      const legacy = await api.request("GET", "/api/public/observations?limit=100&type=GENERATION&useEventsTable=true");
      if (legacy.ok) {
        const priced = (legacy.json?.data || []).find((row) => expected.traceIds.has(row.traceId) && Number(row.calculatedTotalCost) > 0);
        calculatedTotalCost = priced ? Number(priced.calculatedTotalCost) : 0;
      }
    }
    const fromStartTime = encodeURIComponent(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    const experimentsResponse = await api.request("GET", "/api/public/experiments?limit=100&fromStartTime=" + fromStartTime);
    const experiments = experimentsResponse.ok ? experimentsResponse.json?.data || [] : [];
    const seededExperiments = new Set(experiments.map((row) => row.experimentId || row.id).filter((id) => expected.experimentIds.has(id)));
    last = { observations: seeded.length, sessions: sessionIds.size, calculatedTotalCost, experiments: seededExperiments.size };
    if (seeded.length >= 116 && sessionIds.size >= 4 && calculatedTotalCost > 0 && seededExperiments.size >= 4) {
      console.log("[seed] validation", JSON.stringify(last));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error("seed validation failed " + JSON.stringify(last));
}

async function main() {
  const env = await loadEnv();
  const api = client(env);
  console.log("[seed] host", api.host);
  await waitHealth(api);
  await ensureModels(api);
  const datasetRecords = {};
  for (const dataset of DATASETS) datasetRecords[dataset.name] = await ensureDataset(api, dataset);
  for (const prompt of PROMPTS) await ensurePrompt(api, prompt);

  const seededAt = new Date();
  const initial = buildDemoData(false, datasetRecords, seededAt);
  await ingestSpans(api, initial.spans);
  await upsertScores(api, initial.scores);
  await ensureAnnotationQueue(api, initial.traces);
  const expected = {
    traceIds: new Set(initial.traces.map((trace) => trace.traceId)),
    experimentIds: new Set(initial.traces.filter((trace) => trace.experiment).map((trace) => trace.experiment.id)),
  };
  try {
    await validateSeed(api, expected);
  } catch (error) {
    if (!String(error.message).includes('"calculatedTotalCost":0')) throw error;
    console.warn("[seed] calculated cost still zero, re-ingesting with gen_ai.usage.cost");
    const fallback = buildDemoData(true, datasetRecords, seededAt);
    await ingestSpans(api, fallback.spans);
    await validateSeed(api, expected);
  }
  console.log("[seed] done: 48 traces, 116 observations, 4 experiments");
}

main().catch((error) => {
  console.error("[seed] failed", error);
  process.exit(1);
});
