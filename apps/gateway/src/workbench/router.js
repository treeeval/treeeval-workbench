import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rawPathname } from "../static-assets.js";
import {
  authorizeApiRequest,
  fetchSessionContext,
  maskPublicKeyDisplay,
  resolveDefaultProject,
  sendJson,
} from "./auth.js";
import { runProjectBootstrap } from "./bootstrap.js";
import { renderWorkbenchHtml } from "./html-shell.js";
import {
  checkExternalLlmGatewayConfig,
  ingestProbeTrace,
  loadOnboardingTemplates,
  runOnboardingDiagnose,
} from "./onboarding.js";
import { handleEvaluatorsApi } from "./evaluators.js";
import { DEFAULT_FX_RATE, DOMESTIC_MODEL_TEMPLATES, upsertModelsWithPagination } from "./pricing-templates.js";
import { handleReportsApi } from "./release-gate.js";
import { createCookieSessionClient, withProjectPublicApi } from "./upstream-client.js";

const WORKBENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.join(WORKBENCH_DIR, "client");

const MIME_BY_EXT = {
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const PAGE_BY_PATH = {
  "/workbench/onboarding": "onboarding",
  "/workbench/evaluators": "evaluators",
  "/workbench/reports": "reports",
};

let evaluatorsApiHandler = handleEvaluatorsApi;
let reportsApiHandler = handleReportsApi;

export function registerEvaluatorsApiHandler(fn) {
  evaluatorsApiHandler = fn;
}

export function registerReportsApiHandler(fn) {
  reportsApiHandler = fn;
}

export async function readJsonBody(req, maxBytes = 512 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("请求体超出最大允许体积");
      err.httpStatus = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error("请求体 JSON 格式无效");
    err.httpStatus = 400;
    throw err;
  }
}

async function serveWorkbenchStatic(req, res, rawPath) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "method_not_allowed", message: "静态资源仅支持 GET 或 HEAD" });
    return;
  }
  if (rawPath.includes("%00") || rawPath.includes("\0")) {
    sendJson(res, 403, { error: "forbidden", message: "路径包含非法字符" });
    return;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    sendJson(res, 400, { error: "bad_request", message: "资源路径编码无效" });
    return;
  }
  const rel = decoded.slice("/workbench/static/".length);
  if (!rel || rel.includes("\0")) {
    sendJson(res, 403, { error: "forbidden", message: "禁止访问目标路径" });
    return;
  }
  const resolved = path.resolve(CLIENT_DIR, rel);
  if (!resolved.startsWith(CLIENT_DIR + path.sep)) {
    sendJson(res, 403, { error: "forbidden", message: "禁止越界访问静态资源目录" });
    return;
  }
  let buf;
  try {
    const st = await fs.stat(resolved);
    if (!st.isFile()) {
      sendJson(res, 404, { error: "not_found", message: "静态资源不存在" });
      return;
    }
    buf = await fs.readFile(resolved);
  } catch {
    sendJson(res, 404, { error: "not_found", message: "静态资源不存在" });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
  const etag = `"wb-${crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16)}"`;
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, {
      etag,
      "cache-control": "public, max-age=60",
      "x-content-type-options": "nosniff",
    });
    res.end();
    return;
  }
  res.writeHead(200, {
    "content-type": contentType,
    "content-length": String(buf.length),
    "cache-control": "public, max-age=60",
    etag,
    "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  res.end(buf);
}

async function handleWorkbenchPage(req, res, requestUrl, config, pageKey) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "method_not_allowed", message: "页面仅支持 GET 访问" });
    return;
  }
  let auth;
  try {
    auth = await fetchSessionContext(req, config);
  } catch {
    res.writeHead(502, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\" /><title>服务正在就绪</title><body><h1>上游认证服务正在就绪，请稍后刷新页面</h1></body></html>");
    return;
  }

  if (!auth.authenticated) {
    const callbackUrl = encodeURIComponent(requestUrl.pathname + requestUrl.search);
    res.writeHead(302, {
      location: `/auth/sign-in?callbackUrl=${callbackUrl}`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end();
    return;
  }

  const requestedProjectId = String(requestUrl.searchParams.get("projectId") || "").trim();
  let activeProject = null;
  if (requestedProjectId) {
    activeProject = auth.projectMap.get(requestedProjectId) || null;
    if (!activeProject) {
      sendJson(res, 403, { error: "forbidden", message: "当前账号无权访问目标评测项目" });
      return;
    }
  } else {
    activeProject = resolveDefaultProject(auth.projects, config, "dsh");
  }

  const candExp = requestUrl.searchParams.get("candidateExp") || "";
  const activeTourKey = pageKey === "reports" && candExp.includes("v1-baseline") ? "reports-block" : pageKey;
  const html = renderWorkbenchHtml({ pageKey, config, auth, activeProject, activeTourKey });
  const body = Buffer.from(html, "utf8");
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-length": String(body.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  res.end(body);
}

async function handleWorkbenchApi(req, res, requestUrl, config) {
  const pathname = requestUrl.pathname.replace(/\/+$/, "");
  const method = String(req.method || "GET").toUpperCase();

  // 1. Context API
  if (pathname === "/workbench/api/context" && method === "GET") {
    const requestedProjectId = String(requestUrl.searchParams.get("projectId") || "").trim();
    const auth = await authorizeApiRequest(req, res, config, {
      projectId: requestedProjectId || null,
      allowMissingProject: true,
    });
    if (!auth) return;
    sendJson(res, 200, {
      ok: true,
      user: auth.user,
      organizations: auth.organizations,
      projects: auth.projects,
      activeProject: auth.project || null,
      pricingTemplates: DOMESTIC_MODEL_TEMPLATES,
      defaultFxRate: DEFAULT_FX_RATE,
    });
    return;
  }

  // 2. Bootstrap API (M1)
  if (pathname === "/workbench/api/bootstrap" && method === "POST") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.httpStatus || 400, { error: "invalid_body", message: err.message });
      return;
    }
    const targetPid = body.projectId ? String(body.projectId).trim() : null;
    const auth = await authorizeApiRequest(req, res, config, {
      projectId: targetPid,
      allowMissingProject: true,
    });
    if (!auth) return;
    try {
      const { setCookies, payload } = await runProjectBootstrap({ config, auth, body });
      const extraHeaders = setCookies.length > 0 ? { "set-cookie": setCookies } : {};
      sendJson(res, 200, payload, extraHeaders);
    } catch (err) {
      sendJson(res, err.httpStatus || 500, {
        error: "bootstrap_failed",
        message: err.message || "项目冷启动初始化失败",
      });
    }
    return;
  }

  // 3. Onboarding Templates API (M1)
  if (pathname === "/workbench/api/onboarding/templates" && method === "GET") {
    const requestedProjectId = String(requestUrl.searchParams.get("projectId") || "").trim();
    const datasetName = String(requestUrl.searchParams.get("datasetName") || "").trim();
    const auth = await authorizeApiRequest(req, res, config, {
      projectId: requestedProjectId || null,
      allowMissingProject: true,
    });
    if (!auth) return;

    try {
      let maskedPk = "te_pk_****8f2a";
      if (auth.project?.id) {
        const sessionClient = createCookieSessionClient(config, auth.cookie);
        const keys = await sessionClient
          .trpcQuery("projectApiKeys.byProjectId", { projectId: auth.project.id }, "查询密钥摘要")
          .catch(() => []);
        if (Array.isArray(keys) && keys[0]?.publicKey) {
          maskedPk = maskPublicKeyDisplay(keys[0].publicKey);
        }
      }
      const templates = await loadOnboardingTemplates({
        publicOrigin: config.publicOrigin,
        maskedPublicKey: maskedPk,
        datasetName: datasetName || "dsh-real-coding-benchmark-v1",
        projectName: auth.project?.name || "tree_eval-demo",
      });
      sendJson(res, 200, { ok: true, project: auth.project, ...templates });
    } catch (err) {
      sendJson(res, err.httpStatus || 500, {
        error: "templates_load_failed",
        message: err.message || "加载接入代码模板失败",
      });
    }
    return;
  }

  // 4. Onboarding 6-item Trace Diagnose API (M1)
  if (pathname === "/workbench/api/onboarding/diagnose" && method === "GET") {
    const requestedProjectId = String(requestUrl.searchParams.get("projectId") || "").trim();
    const traceId = String(requestUrl.searchParams.get("traceId") || "").trim();
    const datasetName = String(requestUrl.searchParams.get("datasetName") || "").trim();
    const fxRate = Number(requestUrl.searchParams.get("fxRate")) || DEFAULT_FX_RATE;
    const auth = await authorizeApiRequest(req, res, config, { projectId: requestedProjectId || null });
    if (!auth) return;

    try {
      const sessionClient = createCookieSessionClient(config, auth.cookie);
      const result = await withProjectPublicApi(config, sessionClient, auth.project.id, async (api, meta) => {
        const diag = await runOnboardingDiagnose(api, { traceId, datasetName, fxRate });
        return {
          ...diag,
          maskedPublicKey: maskPublicKeyDisplay(meta?.publicKeyDisplay || ""),
        };
      });
      sendJson(res, 200, { ok: true, project: auth.project, ...result });
    } catch (err) {
      sendJson(res, err.httpStatus || 500, {
        error: "diagnose_failed",
        message: err.message || "证据链实时体检执行失败",
      });
    }
    return;
  }

  // 5. Onboarding Smoke Probe Trace API (M1)
  if (pathname === "/workbench/api/onboarding/probe-trace" && method === "POST") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.httpStatus || 400, { error: "invalid_body", message: err.message });
      return;
    }
    const requestedProjectId = String(body.projectId || "").trim();
    const auth = await authorizeApiRequest(req, res, config, { projectId: requestedProjectId || null });
    if (!auth) return;

    try {
      const sessionClient = createCookieSessionClient(config, auth.cookie);
      const result = await withProjectPublicApi(config, sessionClient, auth.project.id, (api) =>
        ingestProbeTrace(api, {
          datasetName: body.datasetName || "dsh-real-coding-benchmark-v1",
          datasetId: body.datasetId || "ds-probe-01",
        }),
      );
      sendJson(res, 200, { ok: true, project: auth.project, ...result });
    } catch (err) {
      sendJson(res, err.httpStatus || 500, {
        error: "probe_failed",
        message: err.message || "发送连通性探针链路失败",
      });
    }
    return;
  }

  // 6. External LLM Gateway Connectivity & SSRF Alignment Check API (M1)
  if (pathname === "/workbench/api/onboarding/gateway-check" && method === "POST") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.httpStatus || 400, { error: "invalid_body", message: err.message });
      return;
    }
    const requestedProjectId = body.projectId ? String(body.projectId).trim() : null;
    const auth = await authorizeApiRequest(req, res, config, {
      projectId: requestedProjectId,
      allowMissingProject: true,
    });
    if (!auth) return;

    const report = await checkExternalLlmGatewayConfig(body);
    sendJson(res, 200, { ok: true, check: report });
    return;
  }

  // 7. Paginated Domestic Model Pricing Upsert API (M1)
  if (pathname === "/workbench/api/models/upsert" && method === "POST") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.httpStatus || 400, { error: "invalid_body", message: err.message });
      return;
    }
    const requestedProjectId = String(body.projectId || "").trim();
    const auth = await authorizeApiRequest(req, res, config, { projectId: requestedProjectId || null });
    if (!auth) return;

    const specs = Array.isArray(body.items) && body.items.length > 0 ? body.items : [body];
    try {
      const sessionClient = createCookieSessionClient(config, auth.cookie);
      const summary = await withProjectPublicApi(config, sessionClient, auth.project.id, (api) =>
        upsertModelsWithPagination(api, specs, {
          currency: body.currency || "CNY",
          fxRate: Number(body.fxRate) || DEFAULT_FX_RATE,
          replaceProjectCustom: Boolean(body.replaceCustomModels),
        }),
      );
      sendJson(res, 200, { ok: true, project: auth.project, ...summary });
    } catch (err) {
      sendJson(res, err.httpStatus || 500, {
        error: "models_upsert_failed",
        message: err.message || "写入模型单价失败",
      });
    }
    return;
  }

  // 8. Delegate M2 Evaluators & Calibration routes
  if (evaluatorsApiHandler) {
    const handled = await evaluatorsApiHandler(req, res, requestUrl, config);
    if (handled) return;
  }

  // 9. Delegate M3 Four-Ledgers Release Gate routes
  if (reportsApiHandler) {
    const handled = await reportsApiHandler(req, res, requestUrl, config);
    if (handled) return;
  }

  sendJson(res, 404, { error: "not_found", message: "未找到对应的工作台接口" });
}

export async function handleWorkbench(req, res, requestUrl, config) {
  const rawPath = rawPathname(req.url);
  if (rawPath === "/workbench/static" || rawPath.startsWith("/workbench/static/")) {
    await serveWorkbenchStatic(req, res, rawPath);
    return;
  }

  const normalizedPath = requestUrl.pathname.replace(/\/+$/, "") || "/workbench";
  if (normalizedPath === "/workbench") {
    const qs = requestUrl.search || "";
    res.writeHead(302, {
      location: `/workbench/onboarding${qs}`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end();
    return;
  }

  if (normalizedPath.startsWith("/workbench/api/") || normalizedPath === "/workbench/api") {
    await handleWorkbenchApi(req, res, requestUrl, config);
    return;
  }

  const pageKey = PAGE_BY_PATH[normalizedPath];
  if (pageKey) {
    await handleWorkbenchPage(req, res, requestUrl, config, pageKey);
    return;
  }

  sendJson(res, 404, { error: "not_found", message: "未找到对应的工作台页面" });
}
