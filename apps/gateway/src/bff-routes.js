import fs from "node:fs/promises";
import path from "node:path";
import { publicConfig } from "./config.js";

const DATASET_FILES = {
  qa: {
    file: "dataset-qa.csv",
    name: "中文问答/RAG 评测集",
    description: "客服知识库问答与检索增强评测样本，可用于导入数据集后对照参考答案打分。",
  },
  agent: {
    file: "dataset-agent.csv",
    name: "中文 Agent 轨迹评测集",
    description: "客服工单路由与多工具调用轨迹样本，可用于评估 Agent 是否选对流程。",
  },
};

export function sendJson(res, status, payload, method, extraHeaders) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": String(body.length),
    ...(extraHeaders || {}),
  };
  res.writeHead(status, headers);
  if (String(method || "GET").toUpperCase() === "HEAD") {
    res.end();
    return;
  }
  res.end(body);
}

function parseCsv(text) {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = source.split(/\r?\n/).filter(function (line) {
    return line.length > 0;
  });
  if (lines.length === 0) return { columns: [], rowCount: 0 };
  const columns = lines[0].split(",");
  return { columns, rowCount: Math.max(0, lines.length - 1) };
}

async function readDataFile(config, filename) {
  return fs.readFile(path.join(config.dataDir, filename));
}

export async function probeUpstream(config, timeoutMs) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(function () {
    controller.abort();
  }, timeoutMs || 2000);
  try {
    const res = await fetch(new URL("/api/public/health", config.upstreamUrl), {
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
    };
  } catch {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function handleHealth(req, res, config) {
  const upstream = await probeUpstream(config, 2000);
  sendJson(res, 200, {
    status: upstream.ok ? "ok" : "degraded",
    service: "tree-eval-gateway",
    version: config.version,
    timestamp: new Date().toISOString(),
    upstream,
  }, req.method);
}

async function handleDatasets(req, res, config) {
  const items = [];
  for (const [id, meta] of Object.entries(DATASET_FILES)) {
    const buf = await readDataFile(config, meta.file);
    const parsed = parseCsv(buf.toString("utf8"));
    items.push({
      id,
      name: meta.name,
      description: meta.description,
      rowCount: parsed.rowCount,
      columns: parsed.columns,
      downloadUrl: "/brand/templates/datasets/" + id + "/download",
    });
  }
  sendJson(res, 200, { items }, req.method);
}

async function handleDatasetDownload(req, res, config, id) {
  const meta = DATASET_FILES[id];
  if (!meta) {
    sendJson(res, 404, { error: "not_found", message: "未知的数据集模板" }, req.method);
    return;
  }
  let buf = await readDataFile(config, meta.file);
  if (buf.length < 3 || buf[0] !== 0xef || buf[1] !== 0xbb || buf[2] !== 0xbf) {
    buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), buf]);
  }
  const filename = meta.file;
  res.writeHead(200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": 'attachment; filename="' + filename + '"',
    "content-length": String(buf.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  if (String(req.method || "GET").toUpperCase() === "HEAD") {
    res.end();
    return;
  }
  res.end(buf);
}

async function handleEvaluators(req, res, config) {
  const raw = await readDataFile(config, "evaluators.json");
  const parsed = JSON.parse(raw.toString("utf8"));
  const items = Array.isArray(parsed) ? parsed : parsed.items;
  sendJson(res, 200, { items }, req.method);
}

export async function handleBff(req, res, requestUrl, config) {
  const pathname = requestUrl.pathname.replace(/\/+$/, "") || "/";
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    sendJson(res, 405, {
      error: "method_not_allowed",
      message: "只允许 GET 或 HEAD",
    }, method, { allow: "GET, HEAD" });
    return true;
  }
  if (pathname === "/brand/health") {
    await handleHealth(req, res, config);
    return true;
  }
  if (pathname === "/brand/config.json") {
    sendJson(res, 200, publicConfig(config), method);
    return true;
  }
  if (pathname === "/brand/templates/datasets") {
    await handleDatasets(req, res, config);
    return true;
  }
  const download = pathname.match(/^\/brand\/templates\/datasets\/([^/]+)\/download$/);
  if (download) {
    await handleDatasetDownload(req, res, config, decodeURIComponent(download[1]));
    return true;
  }
  if (pathname === "/brand/templates/evaluators") {
    await handleEvaluators(req, res, config);
    return true;
  }
  sendJson(res, 404, {
    error: "not_found",
    message: "未知的 /brand 端点",
  }, method);
  return true;
}
