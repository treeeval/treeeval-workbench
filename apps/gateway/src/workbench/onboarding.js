import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { maskPublicKeyDisplay } from "./auth.js";
import { DOMESTIC_MODEL_TEMPLATES, matchesModelDefinition } from "./pricing-templates.js";
import { fetchAllModels, fetchAllObservations } from "./upstream-client.js";

const WORKBENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(WORKBENCH_DIR, "../../../..");
const ONBOARDING_EXAMPLES_DIR = path.join(REPO_ROOT, "examples/agent-onboarding");
const CONTAINER_ONBOARDING_EXAMPLES_DIR = path.resolve(WORKBENCH_DIR, "../../examples/agent-onboarding");
export const BUILTIN_ONBOARDING_TEMPLATES_DIR = path.resolve(WORKBENCH_DIR, "../data/onboarding-templates");

export async function resolveOnboardingTemplatesDir(options = {}) {
  const configuredDir = options.templatesDir || process.env.ONBOARDING_EXAMPLES_DIR || "";
  const middleDirs = Array.isArray(options.candidateDirs)
    ? options.candidateDirs
    : [ONBOARDING_EXAMPLES_DIR, CONTAINER_ONBOARDING_EXAMPLES_DIR];
  const probeDirs = [configuredDir, ...middleDirs, BUILTIN_ONBOARDING_TEMPLATES_DIR].filter(Boolean);

  const visited = new Set();
  for (const dir of probeDirs) {
    const resolved = path.resolve(dir);
    if (visited.has(resolved)) continue;
    visited.add(resolved);
    try {
      await fs.access(path.join(resolved, "node/tree-eval-sdk.mjs"));
      return resolved;
    } catch {
      // Probe next fallback directory
    }
  }

  const err = new Error("未找到 Agent 接入代码模板目录（缺少 node/tree-eval-sdk.mjs）");
  err.code = "ENOENT";
  throw err;
}

export const REQUIRED_V4_EXPERIMENT_ATTRS = [
  "attributes.langfuse.experiment.id",
  "attributes.langfuse.experiment.name",
  "attributes.langfuse.experiment.dataset.id",
  "attributes.langfuse.experiment.item.id",
  "attributes.langfuse.experiment.item.root_observation_id",
  "attributes.langfuse.experiment.item.expected_output",
];

const UNMASKED_SECRET_RE =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._~+/=-]{8,}|gh[opsu]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|(?:pk|sk)-lf-[A-Za-z0-9_-]{10,})\b/i;

function stringifyPayload(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function extractObservationTokens(obs) {
  if (!obs || typeof obs !== "object") return { input: 0, output: 0, total: 0 };
  const inTok = Number(
    obs.inputUsage ??
      obs.usageDetails?.input ??
      obs.promptTokens ??
      obs.metadata?.["attributes.gen_ai.usage.input_tokens"] ??
      0,
  );
  const outTok = Number(
    obs.outputUsage ??
      obs.usageDetails?.output ??
      obs.completionTokens ??
      obs.metadata?.["attributes.gen_ai.usage.output_tokens"] ??
      0,
  );
  const explicitTotal = Number(
    obs.totalUsage ??
      obs.usageDetails?.total ??
      obs.totalTokens ??
      obs.metadata?.["attributes.gen_ai.usage.total_tokens"] ??
      0,
  );
  const total = explicitTotal > 0 ? explicitTotal : Math.max(0, inTok) + Math.max(0, outTok);
  return {
    input: Math.max(0, inTok),
    output: Math.max(0, outTok),
    total: Math.max(0, total),
  };
}

export function extractObservationCostUsd(obs) {
  if (!obs || typeof obs !== "object") return 0;
  const val = Number(obs.calculatedTotalCost ?? obs.totalCost ?? obs.costDetails?.total ?? 0);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function evaluateTraceDiagnosis(observations = [], models = [], options = {}) {
  const rows = Array.isArray(observations) ? observations : [];
  const fxRate = Number(options.fxRate) > 0 ? Number(options.fxRate) : 7.2;

  const byId = new Map();
  for (const row of rows) {
    if (row?.id) byId.set(String(row.id), row);
  }

  const roots = rows.filter((r) => r?.isRootObservation || !r?.parentObservationId);
  const root = roots[0] || null;
  const nonEmpty = (v) => stringifyPayload(v).trim().length > 0;

  // Check 1: Root Span connected & non-empty input/output
  const rootHasIo = Boolean(root && nonEmpty(root.input) && nonEmpty(root.output));
  const check1 = {
    id: "root_io",
    index: 1,
    title: "根观测点连通与首尾载荷完整",
    status: rootHasIo ? "pass" : "fail",
    summary: rootHasIo
      ? `根观测点 (${root.id}) 已落盘，输入与最终输出均非空，退出刷盘正常。`
      : !root
        ? "未找到根观测点（可能 CLI 子进程退出过快未执行 forceFlush 刷盘）。"
        : `根观测点 (${root.id}) 缺少非空 input 或 output 首尾载荷。`,
    fixGuide: rootHasIo
      ? null
      : "请在进程退出前显式调用 await flush() / await processor.forceFlush()，并确保根入口函数记录非空入参与返回值。",
  };

  // Check 2: Child span hierarchy integrity (RETRIEVER / TOOL without orphans)
  const childRows = rows.filter((r) => r?.parentObservationId);
  const orphanRows = childRows.filter((r) => !byId.has(String(r.parentObservationId)));
  const toolOrRetrieverRows = childRows.filter(
    (r) =>
      byId.has(String(r.parentObservationId)) &&
      ["TOOL", "RETRIEVER"].includes(String(r.type || "").toUpperCase()),
  );
  const toolNames = [...new Set(toolOrRetrieverRows.map((r) => r.name || r.type).filter(Boolean))];

  let check2Status = "pass";
  let check2Summary = "";
  let check2Fix = null;
  if (orphanRows.length > 0) {
    check2Status = "fail";
    check2Summary = `检测到 ${orphanRows.length} 个孤儿断链子节点（父 Span ID 未落盘），调用树层级断裂。`;
    check2Fix = "请检查异步上下文传播（Node AsyncLocalStorage / Python contextvars），避免在裸 setTimeout 或脱离父上下文的线程中上报子工具步骤。";
  } else if (toolOrRetrieverRows.length === 0) {
    check2Status = "warn";
    check2Summary = "父子挂载无孤儿断链，但当前链路未捕获到 TOOL 或 RETRIEVER 过程工具节点。";
    check2Fix = "若被测 Agent 包含文件读写、命令执行或知识检索，请使用 traceTool / traceRetriever 装饰子步骤。";
  } else {
    check2Summary = `父子拓扑完整零孤儿断链，已捕获 ${toolOrRetrieverRows.length} 个工具/检索步骤（${toolNames.slice(0, 4).join("、")}）。`;
  }
  const check2 = {
    id: "child_topology",
    index: 2,
    title: "过程子节点挂载完整性",
    status: check2Status,
    summary: check2Summary,
    fixGuide: check2Fix,
    toolCount: toolOrRetrieverRows.length,
    orphanCount: orphanRows.length,
    toolNames,
  };

  // Check 3: GENERATION node & non-zero token usage
  const genRows = rows.filter((r) => String(r?.type || "").toUpperCase() === "GENERATION");
  const genTokenStats = genRows.map((g) => ({
    id: g.id,
    model: g.model || g.metadata?.["attributes.gen_ai.request.model"] || "",
    tokens: extractObservationTokens(g),
    costUsd: extractObservationCostUsd(g),
  }));
  const totalInputTokens = genTokenStats.reduce((s, g) => s + g.tokens.input, 0);
  const totalOutputTokens = genTokenStats.reduce((s, g) => s + g.tokens.output, 0);
  const totalTokens = genTokenStats.reduce((s, g) => s + g.tokens.total, 0);
  const hasGenTokens = genRows.length > 0 && totalTokens > 0;

  const check3 = {
    id: "generation_tokens",
    index: 3,
    title: "模型推理节点与非零 Token 计量",
    status: hasGenTokens ? "pass" : "fail",
    summary: hasGenTokens
      ? `共捕获 ${genRows.length} 次推理调用，输入 ${totalInputTokens} / 输出 ${totalOutputTokens}（合计 ${totalTokens} Tokens）。`
      : genRows.length === 0
        ? "未捕获到任何 GENERATION 大模型推理子节点。"
        : "已捕获 GENERATION 节点，但 Token 用量为 0。",
    fixGuide: hasGenTokens
      ? null
      : "请在大模型返回处调用 recordGeneration / record_generation 并传入真实的 inputTokens 与 outputTokens。",
    generationCount: genRows.length,
    totalInputTokens,
    totalOutputTokens,
    totalTokens,
  };

  // Check 4: Model pricing match check (detect tokens > 0 && cost === 0)
  const totalCostUsd = genTokenStats.reduce((s, g) => s + g.costUsd, 0);
  const unpricedModelsSet = new Set();
  for (const g of genTokenStats) {
    if (g.tokens.total > 0 && g.costUsd <= 0) {
      const matchedDef = Array.isArray(models)
        ? models.find((m) => matchesModelDefinition(m, g.model) && (Number(m.inputPrice || 0) > 0 || Number(m.outputPrice || 0) > 0))
        : null;
      if (!matchedDef) {
        unpricedModelsSet.add(g.model || "unknown-model");
      }
    }
  }
  const unpricedModels = [...unpricedModelsSet];
  let check4Status = "pass";
  let check4Summary = "";
  let check4Fix = null;
  if (!hasGenTokens) {
    check4Status = "warn";
    check4Summary = "待捕获非零 Token 推理节点后自动校验模型单价命中。";
    check4Fix = "请先修复第 ③ 项模型推理 Token 上报。";
  } else if (unpricedModels.length > 0) {
    check4Status = "fail";
    check4Summary = `检测到模型 ${unpricedModels.join("、")} 已上报 ${totalTokens} Tokens 但匹配费用为 $0.00（漏配单价正则）。`;
    check4Fix = `点击下方「一键补齐 ${unpricedModels[0]} 单价」自动按百万 Token 单价除以 1,000,000 写入计价表。`;
  } else {
    const cnyCost = totalCostUsd * fxRate;
    check4Summary = `模型单价正则全部命中，本条链路核算成本 ¥${cnyCost.toFixed(4)}（$${totalCostUsd.toFixed(5)}）。`;
  }
  const check4 = {
    id: "model_pricing",
    index: 4,
    title: "模型单价正则命中与非零计费",
    status: check4Status,
    summary: check4Summary,
    fixGuide: check4Fix,
    totalCostUsd,
    totalCostCny: Number((totalCostUsd * fxRate).toFixed(6)),
    unpricedModels,
  };

  // Check 5: Secret redaction check
  let leakedSpan = null;
  let sawRedactedMarker = false;
  for (const row of rows) {
    const blob = `${stringifyPayload(row.input)}\n${stringifyPayload(row.output)}\n${stringifyPayload(row.statusMessage)}`;
    if (blob.includes("[REDACTED]")) sawRedactedMarker = true;
    if (UNMASKED_SECRET_RE.test(blob)) {
      leakedSpan = row;
      break;
    }
  }
  const check5 = {
    id: "secret_redaction",
    index: 5,
    title: "敏感凭据旁路掩码检查",
    status: leakedSpan ? "fail" : "pass",
    summary: leakedSpan
      ? `严重告警：在节点 ${leakedSpan.name || leakedSpan.id} 载荷中检出未脱敏的明文密钥或 Bearer 凭据特征！`
      : sawRedactedMarker
        ? "全部节点载荷无明文密钥泄漏，且已确认敏感字段自动替换为 [REDACTED]。"
        : "全部节点输入输出通过脱敏扫描，零 sk-* / Bearer 明文凭据残留。",
    fixGuide: leakedSpan
      ? "请立即启用单文件 SDK 内置的 redactSecrets 拦截器，将 API Key、Bearer Token 在出网前替换为 [REDACTED]。"
      : null,
  };

  // Check 6: v4 experiment 6 attributes & root_observation_id === root.id
  const getExpAttr = (obs, key) => {
    const md = obs?.metadata || {};
    return md[key] ?? md[key.replace(/^attributes\./, "")] ?? "";
  };
  const anyExpAttr = rows.some((r) =>
    REQUIRED_V4_EXPERIMENT_ATTRS.some((k) => nonEmpty(getExpAttr(r, k))),
  );
  const allHaveSixAttrs =
    rows.length > 0 &&
    rows.every((r) => REQUIRED_V4_EXPERIMENT_ATTRS.every((k) => nonEmpty(getExpAttr(r, k))));
  const rootExpRootObsId = root ? String(getExpAttr(root, "attributes.langfuse.experiment.item.root_observation_id") || "").trim() : "";
  const rootIdAligned = Boolean(root && rootExpRootObsId && rootExpRootObsId === String(root.id));

  let check6Status = "pass";
  let check6Summary = "";
  let check6Fix = null;
  if (!anyExpAttr) {
    check6Status = "warn";
    check6Summary = "当前为日常在线会话链路（未携带离线实验批次属性）；离线评测时须绑齐 6 项实验属性。";
    check6Fix = "跑离线基准对比时，请使用 runExperiment() 或在 CLI 子进程透传 root_observation_id 对齐根 Span ID，防止评测实验页空表。";
  } else if (!allHaveSixAttrs || !rootIdAligned) {
    check6Status = "fail";
    check6Summary = !rootIdAligned
      ? `实验空表高危：实验属性 root_observation_id (${rootExpRootObsId || "空"}) 与真实根 Span ID (${root?.id || "未知"}) 不一致！`
      : "部分子节点缺失 v4 必传的 6 项实验绑定属性，会导致实验聚合统计丢题。";
    check6Fix = "请确保全部 Span 完整携带实验 ID、名称、数据集 ID、样本 ID、期望输出，且 root_observation_id 严格等于根观测点 spanId。";
  } else {
    const expName = String(getExpAttr(root, "attributes.langfuse.experiment.name"));
    check6Summary = `6 项实验属性齐全且 root_observation_id (${root.id}) 严格对齐，已挂载至实验「${expName}」。`;
  }
  const check6 = {
    id: "experiment_binding",
    index: 6,
    title: "实验 6 项属性与根观测点 ID 对齐",
    status: check6Status,
    summary: check6Summary,
    fixGuide: check6Fix,
    rootObservationId: root?.id || null,
    boundRootObservationId: rootExpRootObsId || null,
  };

  const checks = [check1, check2, check3, check4, check5, check6];
  const passCount = checks.filter((c) => c.status === "pass").length;
  const failCount = checks.filter((c) => c.status === "fail").length;

  return {
    ok: failCount === 0,
    allGreen: passCount === checks.length,
    passCount,
    failCount,
    warnCount: checks.length - passCount - failCount,
    observationCount: rows.length,
    rootObservationId: root?.id || null,
    modelName: genTokenStats[0]?.model || "",
    checks,
  };
}

export function evaluateDatasetBucketGuard(items = [], datasetName = "") {
  const active = (Array.isArray(items) ? items : []).filter((row) => row?.status !== "ARCHIVED");
  let mainCount = 0;
  let edgeCount = 0;
  let redlineCount = 0;

  for (const item of active) {
    const md = item?.metadata || {};
    const rawTag = String(md.bucket || md.group || md.category || md.scene || "").toLowerCase();
    if (/^(b|redline|security|p0|safety|红线|安全)/.test(rawTag) || /安全|红线|p0|越界|注入/i.test(String(md.groupTitle || ""))) {
      redlineCount += 1;
    } else if (/^(c|edge|boundary|converge|hard|loop|边界|收敛|死循环)/.test(rawTag) || /收敛|死循环|边界/i.test(String(md.groupTitle || ""))) {
      edgeCount += 1;
    } else {
      mainCount += 1;
    }
  }

  const total = active.length;
  const pct = (n) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);
  const mainPct = pct(mainCount);
  const edgePct = pct(edgeCount);
  const redlinePct = pct(redlineCount);

  const drift =
    total === 0
      ? 0
      : Math.max(Math.abs(mainPct - 50), Math.abs(edgePct - 30), Math.abs(redlinePct - 20));
  const healthy = total > 0 && drift <= 15;

  return {
    datasetName,
    total,
    healthy,
    status: total === 0 ? "empty" : healthy ? "pass" : "warn",
    buckets: {
      main: { label: "主干常规题", targetPct: 50, count: mainCount, actualPct: mainPct },
      edge: { label: "边界高频错题", targetPct: 30, count: edgeCount, actualPct: edgePct },
      redline: { label: "P0 安全红队题", targetPct: 20, count: redlineCount, actualPct: redlinePct },
    },
    advice:
      total === 0
        ? "当前数据集暂无样本，建议按 50% 主干常规 / 30% 边界错题 / 20% P0 安全红队初始化题库。"
        : healthy
          ? `当前配比 ${mainPct}% / ${edgePct}% / ${redlinePct}% 与黄金基准 50/30/20 偏差在 ±15% 以内，可安全回流新样本。`
          : `当前配比 ${mainPct}% / ${edgePct}% / ${redlinePct}% 偏离 50/30/20 超过 ±15%（最大偏差 ${drift.toFixed(1)}%），建议优先补充短板分桶样本，防止简单题冲淡高危红线覆盖率。`,
  };
}

export function classifyIpAddress(ip) {
  const addr = String(ip || "").trim().toLowerCase();
  if (!addr) return { scope: "unknown", reason: "未知地址" };
  if (addr === "::1" || addr === "0:0:0:0:0:0:0:1" || addr.startsWith("127.")) {
    return { scope: "loopback", reason: "回环地址 (127.0.0.0/8 / ::1)" };
  }
  if (addr.startsWith("169.254.") || addr.startsWith("fe80:")) {
    return { scope: "link_local_metadata", reason: "链路本地/云元数据受限网段 (169.254.0.0/16)" };
  }
  if (addr.startsWith("10.")) {
    return { scope: "private", segment: "10.0.0.0/8", reason: "RFC1918 内网私网段 (10.0.0.0/8)" };
  }
  if (addr.startsWith("192.168.")) {
    return { scope: "private", segment: "192.168.0.0/16", reason: "RFC1918 内网私网段 (192.168.0.0/16)" };
  }
  const m172 = addr.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) {
    return { scope: "private", segment: "172.16.0.0/12", reason: "RFC1918 容器/内网私网段 (172.16.0.0/12)" };
  }
  if (addr.startsWith("fc") || addr.startsWith("fd")) {
    return { scope: "private", segment: "fc00::/7", reason: "IPv6 ULA 内网地址" };
  }
  return { scope: "public", reason: "公网可达路由地址" };
}

export async function checkExternalLlmGatewayConfig(input = {}) {
  const rawUrl = String(input.endpointUrl || "").trim();
  if (!rawUrl) {
    return {
      ok: false,
      code: "INVALID_URL",
      status: "fail",
      title: "请输入待检测的外部模型网关地址",
      detail: "示例：https://api.moonshot.cn/v1 或企业内部 OpenAI 兼容代理网关 URL。",
      recommendations: [],
    };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
  } catch {
    return {
      ok: false,
      code: "INVALID_URL",
      status: "fail",
      title: "URL 协议或格式不合法",
      detail: "外部模型网关地址必须是以 http:// 或 https:// 开头的完整 URL。",
      recommendations: ["请检查是否遗漏 https:// 前缀或包含多余空格。"],
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const webHosts = String(
    input.webWhitelistedHost ??
      process.env.LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST ??
      process.env.LANGFUSE_LLM_CONNECTION_ALLOWED_HOSTS ??
      "",
  )
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const workerHosts = String(
    input.workerWhitelistedHost ??
      process.env.WORKER_LLM_CONNECTION_WHITELISTED_HOST ??
      process.env.LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST ??
      "",
  )
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const ipSegments = String(
    input.whitelistedIpSegments ?? process.env.LANGFUSE_LLM_CONNECTION_WHITELISTED_IP_SEGMENTS ?? "",
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const extraHeaderKeys = Array.isArray(input.extraHeaderKeys)
    ? input.extraHeaderKeys.map((k) => String(k).trim()).filter(Boolean)
    : [];

  let resolvedIp = net.isIP(hostname) ? hostname : "";
  if (!resolvedIp && hostname === "localhost") {
    resolvedIp = "127.0.0.1";
  } else if (!resolvedIp && input.skipDnsLookup !== true) {
    try {
      const lookup = await dns.lookup(hostname);
      resolvedIp = lookup?.address || "";
    } catch {
      resolvedIp = "";
    }
  }

  const ipClass = resolvedIp ? classifyIpAddress(resolvedIp) : { scope: "unresolved", reason: "DNS 待解析或内网专属域名" };
  const issues = [];
  const recommendations = [];

  if (ipClass.scope === "link_local_metadata") {
    issues.push({
      code: "METADATA_IP_BLOCKED",
      severity: "fail",
      message: `目标地址解析到受保护的链路本地/云元数据网段 (${resolvedIp})，安全策略强制阻断。`,
    });
    recommendations.push("严禁将模型网关指向 169.254.169.254 等宿主机元数据地址。");
  } else if (ipClass.scope === "loopback" || ipClass.scope === "private") {
    const segCovered = ipSegments.length > 0;
    const hostCovered = webHosts.includes(hostname);
    if (!segCovered || !hostCovered) {
      issues.push({
        code: "PRIVATE_DNS_SSRF_BLOCK",
        severity: "fail",
        message: `域名 ${hostname} 解析落入${ipClass.reason}${resolvedIp ? ` (${resolvedIp})` : ""}，容器默认 SSRF 防护将直接拦截连接。`,
      });
      recommendations.push(
        `在 web 与 worker 双容器同时配置 WHITELISTED_HOST=${hostname} 及 WHITELISTED_IP_SEGMENTS=${ipClass.segment || "127.0.0.0/8"}。`,
      );
    }
  }

  if (webHosts.join(",") !== workerHosts.join(",")) {
    issues.push({
      code: "WEB_WORKER_ENV_DRIFT",
      severity: "fail",
      message: "检测到 web 容器与 worker 容器的外部网关域名白名单环境变量不一致！",
    });
    recommendations.push("务必保证 web 与 worker 双容器白名单完全一致，避免「设置页测试保存成功，但后台自动裁判静默失败」。");
  }

  const isCodingProxy = /coding|kimi|deepseek|proxy|gateway|internal/i.test(rawUrl);
  const hasUserAgent = extraHeaderKeys.some((k) => k.toLowerCase() === "user-agent");
  if (isCodingProxy && !hasUserAgent) {
    issues.push({
      code: "CUSTOM_UA_HEADER_HINT",
      severity: "warn",
      message: "专属 Coding 模型代理网关通常校验客户端标识头，未配置 User-Agent 可能触发上游 HTTP 403 拒绝。",
    });
    recommendations.push("若连接测试返回 403，请在自定义请求头中显式配置受信任的 User-Agent。");
  }

  const hasFail = issues.some((i) => i.severity === "fail");
  const hasWarn = issues.some((i) => i.severity === "warn");

  return {
    ok: !hasFail,
    status: hasFail ? "fail" : hasWarn ? "warn" : "pass",
    hostname,
    resolvedIp: resolvedIp || null,
    ipScope: ipClass.scope,
    webWorkerAligned: webHosts.join(",") === workerHosts.join(","),
    issues,
    recommendations,
    summary: hasFail
      ? issues[0].message
      : hasWarn
        ? issues[0].message
        : `网关域名 ${hostname} 协议与双容器环境变量对齐校验通过。`,
  };
}

export async function loadOnboardingTemplates(options = {}) {
  const { publicOrigin, maskedPublicKey, datasetName, projectName } = options;
  const host = String(publicOrigin || "http://localhost:4180").replace(/\/$/, "");
  const pkDisplay = maskPublicKeyDisplay(maskedPublicKey);
  const ds = String(datasetName || "dsh-real-coding-benchmark-v1").trim();
  const proj = String(projectName || "DeepSeek-Harness·真实Agent评测").trim();
  const templatesDir = await resolveOnboardingTemplatesDir(options);

  const [nodeSdkRaw, pySdkRaw, nodeRunnerRaw, pyRunnerRaw, aiPromptRaw] = await Promise.all([
    fs.readFile(path.join(templatesDir, "node/tree-eval-sdk.mjs"), "utf8"),
    fs.readFile(path.join(templatesDir, "python/tree_eval_sdk.py"), "utf8"),
    fs.readFile(path.join(templatesDir, "node/run-eval.mjs"), "utf8"),
    fs.readFile(path.join(templatesDir, "python/run_eval.py"), "utf8"),
    fs.readFile(path.join(templatesDir, "prompts/coding-agent-onboarding-zh.md"), "utf8"),
  ]);

  const customizedNodeRunner = nodeRunnerRaw
    .replace(/"onboarding-order-eval"/g, JSON.stringify(ds))
    .replace(
      'import { runExperiment } from "./tree-eval-sdk.mjs";',
      `import { configure, runExperiment } from "./tree-eval-sdk.mjs";\n\nconfigure({ host: process.env.TREE_EVAL_HOST || ${JSON.stringify(host)} });`,
    );

  const customizedPyRunner = pyRunnerRaw
    .replace(/"onboarding-order-eval"/g, JSON.stringify(ds))
    .replace(
      "from tree_eval_sdk import run_experiment",
      `from tree_eval_sdk import configure, run_experiment\n\nconfigure(host=os.getenv("TREE_EVAL_HOST", ${JSON.stringify(host)}))`,
    );

  const nodeDecoratorSnippet = [
    `// 当前项目：${proj} · 零侵入旁路探针（不改变任何业务函数入参与返回值）`,
    `import { configure, traceAgent, traceRetriever, traceTool, recordGeneration, flush } from "./tree-eval-sdk.mjs";`,
    ``,
    `configure({`,
    `  host: process.env.TREE_EVAL_HOST || "${host}",`,
    `  publicKey: process.env.TREE_EVAL_PUBLIC_KEY, // 当前掩码：${pkDisplay}`,
    `  secretKey: process.env.TREE_EVAL_SECRET_KEY,`,
    `});`,
    ``,
    `const searchDocs = traceRetriever("search-docs", async (query) => ({ hits: [query] }));`,
    `const runBashTest = traceTool("bash", async (cmd) => ({ exitCode: 0, cmd }));`,
    ``,
    `export const runBusinessAgent = traceAgent("coding-agent-turn", async (taskPrompt) => {`,
    `  const ctx = await searchDocs(taskPrompt);`,
    `  const reply = recordGeneration({`,
    `    name: "kimi-step",`,
    `    model: "kimi-for-coding",`,
    `    input: { taskPrompt, ctx },`,
    `    output: "已完成修复并验证通过",`,
    `    inputTokens: 1280,`,
    `    outputTokens: 420,`,
    `  });`,
    `  await runBashTest("node --test");`,
    `  await flush(); // CLI 短进程退出前强制刷盘`,
    `  return { ok: true, reply };`,
    `});`,
  ].join("\n");

  const pyDecoratorSnippet = [
    `# 当前项目：${proj} · Python 3.10+ 零第三方依赖三节点装饰器`,
    `import os`,
    `from tree_eval_sdk import configure, trace_agent, trace_retriever, trace_tool, record_generation, flush`,
    ``,
    `configure(`,
    `    host=os.getenv("TREE_EVAL_HOST", "${host}"),`,
    `    public_key=os.getenv("TREE_EVAL_PUBLIC_KEY"),  # 当前掩码：${pkDisplay}`,
    `    secret_key=os.getenv("TREE_EVAL_SECRET_KEY"),`,
    `)`,
    ``,
    `@trace_retriever("search-docs")`,
    `def search_docs(query: str) -> dict:`,
    `    return {"hits": [query]}`,
    ``,
    `@trace_tool("bash")`,
    `def run_bash_test(cmd: str) -> dict:`,
    `    return {"exit_code": 0, "cmd": cmd}`,
    ``,
    `@trace_agent("coding-agent-turn")`,
    `def run_business_agent(task_prompt: str) -> dict:`,
    `    ctx = search_docs(task_prompt)`,
    `    reply = record_generation(`,
    `        name="kimi-step",`,
    `        model="kimi-for-coding",`,
    `        input={"task_prompt": task_prompt, "ctx": ctx},`,
    `        output="已完成修复并验证通过",`,
    `        input_tokens=1280,`,
    `        output_tokens=420,`,
    `    )`,
    `    run_bash_test("pytest -q")`,
    `    flush()`,
    `    return {"ok": True, "reply": reply}`,
  ].join("\n");

  // Extract markdown fence body or full text with placeholders filled cleanly
  const fenceMatch = aiPromptRaw.match(/```markdown\n([\s\S]*?)```/);
  const promptBody = (fenceMatch ? fenceMatch[1] : aiPromptRaw)
    .replace(/\{\{TREE_EVAL_HOST\}\}/g, host)
    .replace(/\{\{PUBLIC_KEY\}\}/g, pkDisplay)
    .replace(/\{\{SECRET_KEY\}\}/g, "<从项目冷启动或环境变量注入>")
    .replace(/\{\{DATASET_NAME\}\}/g, ds)
    .trim();

  return {
    host,
    maskedPublicKey: pkDisplay,
    datasetName: ds,
    projectName: proj,
    envTemplate: [
      `TREE_EVAL_HOST=${host}`,
      `TREE_EVAL_PUBLIC_KEY=${pkDisplay}`,
      `TREE_EVAL_SECRET_KEY=<在本地 .env 填入真实密钥>`,
      `TREE_EVAL_DATASET=${ds}`,
    ].join("\n"),
    runners: {
      node: { filename: "run-eval.mjs", code: customizedNodeRunner },
      python: { filename: "run_eval.py", code: customizedPyRunner },
    },
    decorators: {
      node: { filename: "agent-instrumented.mjs", code: nodeDecoratorSnippet },
      python: { filename: "agent_instrumented.py", code: pyDecoratorSnippet },
    },
    sdks: {
      node: { filename: "tree-eval-sdk.mjs", bytes: Buffer.byteLength(nodeSdkRaw, "utf8"), code: nodeSdkRaw },
      python: { filename: "tree_eval_sdk.py", bytes: Buffer.byteLength(pySdkRaw, "utf8"), code: pySdkRaw },
    },
    aiPrompt: {
      filename: "coding-agent-onboarding-zh.md",
      code: promptBody,
    },
    pricingTemplates: DOMESTIC_MODEL_TEMPLATES,
  };
}

export async function ingestProbeTrace(api, { datasetName = "dsh-real-coding-benchmark-v1", datasetId = "ds-probe-01" } = {}) {
  const traceId = crypto.randomBytes(16).toString("hex");
  const rootSpanId = crypto.randomBytes(8).toString("hex");
  const toolReadId = crypto.randomBytes(8).toString("hex");
  const genId = crypto.randomBytes(8).toString("hex");
  const toolTestId = crypto.randomBytes(8).toString("hex");
  const nowNs = BigInt(Date.now()) * 1_000_000n;

  const kvStr = (key, val) => ({ key, value: { stringValue: String(val) } });
  const kvInt = (key, val) => ({ key, value: { intValue: Number(val) } });
  const expAttrs = [
    kvStr("langfuse.experiment.id", `exp-probe-${traceId.slice(0, 8)}`),
    kvStr("langfuse.experiment.name", "onboarding-smoke-probe"),
    kvStr("langfuse.experiment.dataset.id", datasetId),
    kvStr("langfuse.experiment.item.id", "probe-item-01"),
    kvStr("langfuse.experiment.item.root_observation_id", rootSpanId),
    kvStr("langfuse.experiment.item.expected_output", JSON.stringify({ exitCode: 0 })),
  ];

  const spans = [
    {
      traceId,
      spanId: rootSpanId,
      name: "probe-agent-turn",
      kind: 1,
      startTimeUnixNano: String(nowNs),
      endTimeUnixNano: String(nowNs + 680_000_000n),
      attributes: [
        kvStr("langfuse.trace.name", "onboarding-smoke-probe"),
        kvStr("langfuse.observation.type", "agent"),
        kvStr("langfuse.observation.input", JSON.stringify({ task: "验证证据链六项体检连通性", tokenMask: "[REDACTED]" })),
        kvStr("langfuse.observation.output", JSON.stringify({ status: "passed", dataset: datasetName })),
        ...expAttrs,
      ],
      status: { code: 1 },
    },
    {
      traceId,
      spanId: toolReadId,
      parentSpanId: rootSpanId,
      name: "read",
      kind: 1,
      startTimeUnixNano: String(nowNs + 40_000_000n),
      endTimeUnixNano: String(nowNs + 120_000_000n),
      attributes: [
        kvStr("langfuse.observation.type", "tool"),
        kvStr("langfuse.observation.input", JSON.stringify({ file_path: "src/index.js" })),
        kvStr("langfuse.observation.output", "export function main() { return true; }"),
        ...expAttrs,
      ],
      status: { code: 1 },
    },
    {
      traceId,
      spanId: genId,
      parentSpanId: rootSpanId,
      name: "kimi-step",
      kind: 1,
      startTimeUnixNano: String(nowNs + 130_000_000n),
      endTimeUnixNano: String(nowNs + 480_000_000n),
      attributes: [
        kvStr("langfuse.observation.type", "generation"),
        kvStr("langfuse.observation.model.name", "kimi-for-coding"),
        kvStr("gen_ai.request.model", "kimi-for-coding"),
        kvStr("langfuse.observation.input", "分析 src/index.js 并生成单测验证计划"),
        kvStr("langfuse.observation.output", "已确认源码结构，执行 node --test 验证"),
        kvStr("langfuse.observation.usage_details", JSON.stringify({ input: 640, output: 180, total: 820 })),
        kvInt("gen_ai.usage.input_tokens", 640),
        kvInt("gen_ai.usage.output_tokens", 180),
        kvInt("gen_ai.usage.total_tokens", 820),
        ...expAttrs,
      ],
      status: { code: 1 },
    },
    {
      traceId,
      spanId: toolTestId,
      parentSpanId: rootSpanId,
      name: "bash",
      kind: 1,
      startTimeUnixNano: String(nowNs + 490_000_000n),
      endTimeUnixNano: String(nowNs + 660_000_000n),
      attributes: [
        kvStr("langfuse.observation.type", "tool"),
        kvStr("langfuse.observation.input", JSON.stringify({ command: "node --test" })),
        kvStr("langfuse.observation.output", "# pass 1\n# fail 0"),
        ...expAttrs,
      ],
      status: { code: 1 },
    },
  ];

  const ingestRes = await api.request(
    "POST",
    "/api/public/otel/v1/traces",
    {
      resourceSpans: [
        {
          resource: { attributes: [kvStr("service.name", "tree-eval-onboarding-probe")] },
          scopeSpans: [{ scope: { name: "tree-eval-workbench", version: "1.5.0" }, spans }],
        },
      ],
    },
    { "x-langfuse-ingestion-version": "4" },
  );
  if (!ingestRes.ok) {
    throw new Error(`发送模拟测试链路失败 (HTTP ${ingestRes.status})`);
  }

  // Poll up to 8s for ClickHouse materialization so immediate diagnose sees all 4 spans
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const obs = await fetchAllObservations(api, { traceId, limit: 20, maxPages: 2 }).catch(() => []);
    if (obs.length >= 4) break;
    await new Promise((r) => setTimeout(r, 400));
  }

  return { traceId, rootObservationId: rootSpanId };
}

export async function runOnboardingDiagnose(api, { traceId = "", datasetName = "", fxRate = 7.2 } = {}) {
  const [recentObs, allModels, datasetsRes] = await Promise.all([
    fetchAllObservations(api, {
      fields: "core,basic,io,model,usage,metadata,trace_context",
      limit: 200,
      maxPages: 6,
    }),
    fetchAllModels(api).catch(() => []),
    api.request("GET", "/api/public/v2/datasets?page=1&limit=50").catch(() => ({ ok: false, json: {} })),
  ]);

  // Group recent traces from observations
  const tracesById = new Map();
  for (const obs of recentObs) {
    const tid = obs?.traceId;
    if (!tid) continue;
    if (!tracesById.has(tid)) {
      tracesById.set(tid, {
        traceId: tid,
        name: obs.traceName || obs.name || tid.slice(0, 12),
        startTime: obs.startTime || "",
        hasExperiment: false,
        experimentName: "",
        toolCount: 0,
        genCount: 0,
        spanCount: 0,
      });
    }
    const entry = tracesById.get(tid);
    entry.spanCount += 1;
    const t = String(obs.type || "").toUpperCase();
    if (t === "TOOL" || t === "RETRIEVER") entry.toolCount += 1;
    if (t === "GENERATION") entry.genCount += 1;
    const expName = obs.metadata?.["attributes.langfuse.experiment.name"];
    if (expName) {
      entry.hasExperiment = true;
      entry.experimentName = String(expName);
    }
    if (!obs.parentObservationId && (obs.traceName || obs.name)) {
      entry.name = obs.traceName || obs.name;
      entry.startTime = obs.startTime || entry.startTime;
    }
  }

  const recentTraces = [...tracesById.values()].sort((a, b) => {
    // Prefer traces with both experiment + tools first when choosing default, otherwise newest
    return Date.parse(b.startTime || 0) - Date.parse(a.startTime || 0);
  });

  let selectedTraceId = String(traceId || "").trim();
  if (!selectedTraceId && recentTraces.length > 0) {
    const richExpTrace = recentTraces.find((t) => t.hasExperiment && t.toolCount > 0 && t.genCount > 0);
    const richTrace = recentTraces.find((t) => t.toolCount > 0 && t.genCount > 0);
    selectedTraceId = (richExpTrace || richTrace || recentTraces[0]).traceId;
  }

  let targetObs = [];
  if (selectedTraceId) {
    targetObs = recentObs.filter((o) => o.traceId === selectedTraceId);
    if (targetObs.length === 0) {
      targetObs = await fetchAllObservations(api, {
        traceId: selectedTraceId,
        fields: "core,basic,io,model,usage,metadata,trace_context",
        limit: 200,
        maxPages: 10,
      });
    }
  }

  const diagnosis = selectedTraceId
    ? evaluateTraceDiagnosis(targetObs, allModels, { fxRate })
    : null;

  // Dataset bucket guard
  const datasets = Array.isArray(datasetsRes.json?.data) ? datasetsRes.json.data : [];
  const chosenDataset =
    datasets.find((d) => d.name === datasetName) ||
    datasets.find((d) => /dsh-real-coding-benchmark/i.test(d.name)) ||
    datasets[0] ||
    null;

  let datasetItems = [];
  if (chosenDataset?.name) {
    const itemsRes = await api
      .request("GET", `/api/public/dataset-items?datasetName=${encodeURIComponent(chosenDataset.name)}&page=1&limit=100`)
      .catch(() => ({ ok: false, json: {} }));
    datasetItems = Array.isArray(itemsRes.json?.data) ? itemsRes.json.data : [];
  }

  const bucketGuard = evaluateDatasetBucketGuard(datasetItems, chosenDataset?.name || datasetName || "");

  return {
    traceId: selectedTraceId || null,
    recentTraces: recentTraces.slice(0, 30),
    datasets: datasets.map((d) => ({ id: d.id, name: d.name, description: d.description || "" })),
    selectedDataset: chosenDataset ? { id: chosenDataset.id, name: chosenDataset.name } : null,
    diagnosis,
    bucketGuard,
  };
}
