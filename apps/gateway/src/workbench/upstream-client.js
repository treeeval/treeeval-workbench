import { rewriteCookie } from "../proxy.js";
import { getWorkbenchRuntimeState } from "./state.js";

export const EPHEMERAL_KEY_NOTE = "__te_workbench_ephemeral__";

function parseCookieHeader(cookieHeader) {
  const jar = new Map();
  for (const part of String(cookieHeader || "").split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      jar.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }
  return jar;
}

export function createCookieSessionClient(config, initialCookieHeader) {
  const jar = parseCookieHeader(initialCookieHeader);
  const updatedSetCookies = [];
  const upstreamBase = String(config.upstream?.origin || config.upstreamUrl || "").replace(/\/+$/, "");

  const serializeCookies = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");

  const captureSetCookies = (res) => {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      updatedSetCookies.push(rewriteCookie(raw, config.publicOrigin));
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) {
        const name = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        if (val === "") jar.delete(name);
        else jar.set(name, val);
      }
    }
  };

  async function request(pathname, options = {}) {
    const res = await fetch(`${upstreamBase}${pathname}`, {
      ...options,
      headers: {
        cookie: serializeCookies(),
        accept: "application/json",
        ...(options.headers || {}),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(config.upstreamTimeoutMs || 20000, 25000)),
    });
    captureSetCookies(res);
    return res;
  }

  function unwrapTrpc(text, action) {
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`${action} 返回非 JSON 响应`);
    }
    const first = Array.isArray(payload) ? payload[0] : payload;
    if (first?.error) {
      const msg = first.error.json?.message || JSON.stringify(first.error);
      const err = new Error(`${action}失败：${String(msg).slice(0, 240)}`);
      err.httpStatus = first.error.json?.data?.httpStatus || 400;
      throw err;
    }
    return first?.result?.data?.json;
  }

  async function trpcQuery(procedure, input, action = procedure) {
    const qs = encodeURIComponent(JSON.stringify({ "0": { json: input } }));
    const res = await request(`/api/trpc/${procedure}?batch=1&input=${qs}`, { method: "GET" });
    return unwrapTrpc(await res.text(), action);
  }

  async function trpcMutation(procedure, input, action = procedure) {
    const res = await request(`/api/trpc/${procedure}?batch=1`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ "0": { json: input } }),
    });
    return unwrapTrpc(await res.text(), action);
  }

  async function refreshNextAuthSession() {
    try {
      const csrfRes = await request("/api/auth/csrf", { method: "GET" });
      if (!csrfRes.ok) return false;
      const csrfJson = await csrfRes.json().catch(() => null);
      if (!csrfJson?.csrfToken) return false;
      const postRes = await request("/api/auth/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csrfToken: csrfJson.csrfToken, data: {} }),
      });
      return postRes.ok;
    } catch {
      return false;
    }
  }

  return {
    request,
    trpcQuery,
    trpcMutation,
    refreshNextAuthSession,
    getUpdatedSetCookies: () => [...updatedSetCookies],
    getCookieHeader: serializeCookies,
  };
}

export function createPublicApiClient(upstreamUrl, publicKey, secretKey, timeoutMs = 25000) {
  const auth = "Basic " + Buffer.from(`${publicKey}:${secretKey}`, "utf8").toString("base64");
  const baseUrl = String(upstreamUrl).replace(/\/$/, "");

  async function request(method, pathname, body = undefined, extraHeaders = {}) {
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: {
        authorization: auth,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...extraHeaders,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    return { ok: res.ok, status: res.status, json, text };
  }

  return { request };
}

async function runSerializedProjectLock(runtimeState, projectId, task) {
  const prev = runtimeState.projectLocks.get(projectId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  runtimeState.projectLocks.set(projectId, prev.then(() => current, () => current));
  await prev.catch(() => {});
  try {
    return await task();
  } finally {
    release();
    if (runtimeState.projectLocks.get(projectId) === current) {
      runtimeState.projectLocks.delete(projectId);
    }
  }
}

async function sweepStaleEphemeralKeys(sessionClient, projectId) {
  const keys = await sessionClient.trpcQuery("projectApiKeys.byProjectId", { projectId }, "查询项目密钥列表");
  const rows = Array.isArray(keys) ? keys : [];
  for (const row of rows) {
    if ((row?.note === EPHEMERAL_KEY_NOTE || row?.name === EPHEMERAL_KEY_NOTE) && row?.id) {
      await sessionClient
        .trpcMutation("projectApiKeys.delete", { projectId, id: row.id }, "清理临时工作台密钥")
        .catch(() => {});
    }
  }
  return rows.filter((row) => row?.note !== EPHEMERAL_KEY_NOTE && row?.name !== EPHEMERAL_KEY_NOTE);
}

export async function withProjectPublicApi(config, sessionClient, projectId, fn) {
  const runtimeState = getWorkbenchRuntimeState(config);

  // 1. Check in-memory key pair issued during bootstrap in this process
  const memKey = runtimeState.projectKeysInMemory.get(projectId);
  if (memKey?.publicKey && memKey?.secretKey) {
    const probeApi = createPublicApiClient(config.upstreamUrl, memKey.publicKey, memKey.secretKey, config.upstreamTimeoutMs);
    const probe = await probeApi.request("GET", "/api/public/models?page=1&limit=1").catch(() => null);
    if (probe?.ok) {
      return fn(probeApi, { publicKeyDisplay: memKey.publicKey });
    }
    runtimeState.projectKeysInMemory.delete(projectId);
  }

  // 2. Check environment init keys if default demo project matches
  if (projectId === config.defaultProjectId) {
    const envPk = process.env.LANGFUSE_INIT_PROJECT_PUBLIC_KEY || "pk-lf-zhiwei-demo-public";
    const envSk = process.env.LANGFUSE_INIT_PROJECT_SECRET_KEY || "sk-lf-zhiwei-demo-secret";
    const envApi = createPublicApiClient(config.upstreamUrl, envPk, envSk, config.upstreamTimeoutMs);
    const probe = await envApi.request("GET", "/api/public/models?page=1&limit=1").catch(() => null);
    if (probe?.ok) {
      runtimeState.projectKeysInMemory.set(projectId, { publicKey: envPk, secretKey: envSk });
      return fn(envApi, { publicKeyDisplay: envPk });
    }
  }

  // 3. Serialized ephemeral key lifecycle: create -> run Public API batch -> delete in finally (guarantees 0 residue!)
  return runSerializedProjectLock(runtimeState, projectId, async () => {
    const existingPersistent = await sweepStaleEphemeralKeys(sessionClient, projectId);
    const created = await sessionClient.trpcMutation(
      "projectApiKeys.create",
      { projectId, name: EPHEMERAL_KEY_NOTE },
      "创建工作台临时访问凭证",
    );
    if (!created?.id || !created?.publicKey || !created?.secretKey) {
      throw new Error("无法创建工作台临时访问凭证");
    }
    try {
      const api = createPublicApiClient(config.upstreamUrl, created.publicKey, created.secretKey, config.upstreamTimeoutMs);
      const displayPk = existingPersistent[0]?.publicKey || created.publicKey;
      return await fn(api, { publicKeyDisplay: displayPk });
    } finally {
      await sessionClient
        .trpcMutation("projectApiKeys.delete", { projectId, id: created.id }, "回收工作台临时访问凭证")
        .catch(() => {});
    }
  });
}

export async function fetchAllObservations(api, queryParams = {}) {
  const {
    traceId = "",
    fromStartTime = "",
    fields = "core,basic,io,model,usage,metadata,trace_context",
    limit = 200,
    maxPages = 20,
  } = queryParams;
  const all = [];
  let cursor = null;
  for (let page = 0; page < maxPages; page += 1) {
    const parts = [
      `limit=${encodeURIComponent(String(limit))}`,
      `fields=${encodeURIComponent(fields)}`,
    ];
    if (traceId) parts.push(`traceId=${encodeURIComponent(traceId)}`);
    if (fromStartTime) parts.push(`fromStartTime=${encodeURIComponent(fromStartTime)}`);
    if (cursor) parts.push(`cursor=${encodeURIComponent(cursor)}`);
    const res = await api.request("GET", `/api/public/v2/observations?${parts.join("&")}`);
    if (!res.ok) {
      throw new Error(`查询观测节点失败 (HTTP ${res.status})`);
    }
    const rows = Array.isArray(res.json?.data) ? res.json.data : [];
    all.push(...rows);
    const nextCursor = res.json?.meta?.cursor || res.json?.meta?.nextCursor || null;
    if (!nextCursor || rows.length === 0) break;
    cursor = nextCursor;
  }
  return all;
}

export async function fetchAllModels(api) {
  const first = await api.request("GET", "/api/public/models?page=1&limit=100");
  if (!first.ok) {
    throw new Error(`查询模型计价表失败 (HTTP ${first.status})`);
  }
  const all = [...(Array.isArray(first.json?.data) ? first.json.data : [])];
  const totalPages = Math.min(50, Math.max(1, Number(first.json?.meta?.totalPages || 1)));
  for (let p = 2; p <= totalPages; p += 1) {
    const next = await api.request("GET", `/api/public/models?page=${p}&limit=100`);
    if (!next.ok) break;
    all.push(...(Array.isArray(next.json?.data) ? next.json.data : []));
  }
  return all;
}

function normalizeScoreRow(row) {
  if (!row || typeof row !== "object") return row;
  const traceId =
    row.traceId ||
    row.subject?.traceId ||
    (row.subject?.kind === "trace" ? row.subject.id : undefined);
  const observationId =
    row.observationId ||
    (row.subject?.kind === "observation" ? row.subject.id : undefined);
  return {
    ...row,
    ...(traceId ? { traceId } : {}),
    ...(observationId ? { observationId } : {}),
  };
}

export async function fetchAllScores(api, queryParams = {}) {
  const { traceId = "", limit = 100, maxPages = 20 } = queryParams;
  const all = [];
  let cursor = null;
  let pageNum = 1;
  for (let i = 0; i < maxPages; i += 1) {
    const parts = [
      `limit=${encodeURIComponent(String(limit))}`,
      "fields=core,details,subject",
    ];
    if (traceId) parts.push(`traceId=${encodeURIComponent(traceId)}`);
    if (cursor) parts.push(`cursor=${encodeURIComponent(cursor)}`);
    else if (pageNum > 1) parts.push(`page=${pageNum}`);

    const res = await api.request("GET", `/api/public/v3/scores?${parts.join("&")}`);
    if (!res.ok) {
      // Fallback to v1 /api/public/scores if v3 is unavailable in mock tests
      const v1 = await api.request(
        "GET",
        `/api/public/scores?page=${pageNum}&limit=${limit}${traceId ? `&traceId=${encodeURIComponent(traceId)}` : ""}`,
      );
      if (!v1.ok) break;
      const rows = Array.isArray(v1.json?.data) ? v1.json.data : [];
      all.push(...rows.map(normalizeScoreRow));
      const totalPages = Number(v1.json?.meta?.totalPages || 1);
      if (pageNum >= totalPages || rows.length === 0) break;
      pageNum += 1;
      continue;
    }
    const rows = Array.isArray(res.json?.data) ? res.json.data : [];
    all.push(...rows.map(normalizeScoreRow));
    const nextCursor = res.json?.meta?.cursor || res.json?.meta?.nextCursor || null;
    const totalPages = Number(res.json?.meta?.totalPages || 1);
    if (nextCursor) {
      cursor = nextCursor;
    } else if (pageNum < totalPages && rows.length > 0) {
      pageNum += 1;
    } else {
      break;
    }
  }
  return all;
}
