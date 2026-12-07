import { getRuntimeProjectsForUserOrg, getWorkbenchRuntimeState } from "./state.js";

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(body.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

export function maskPublicKeyDisplay(rawKey) {
  const str = String(rawKey || "").trim();
  if (!str) return "te_pk_****8f2a";
  const tail = str.replace(/[^a-zA-Z0-9]/g, "").slice(-4) || "8f2a";
  return `te_pk_****${tail}`;
}

export function verifySameOriginMutation(req, config) {
  const method = String(req.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }
  const xrw = String(req.headers["x-requested-with"] || "").trim().toLowerCase();
  const origin = String(req.headers.origin || "").trim();
  if (!origin) {
    // Allow same-origin CLI/test requests with x-requested-with or no browser cross-origin header
    return { ok: true };
  }
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return { ok: false, reason: "Origin 格式非法" };
  }
  const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
  const reqHost = String(req.headers.host || "").trim().toLowerCase();
  let publicHost = "";
  try {
    publicHost = new URL(config.publicOrigin).host.toLowerCase();
  } catch {
    publicHost = "";
  }
  const allowedHosts = new Set([forwardedHost, reqHost, publicHost].filter(Boolean));
  if (allowedHosts.has(originHost) || xrw === "fetch" || xrw === "xmlhttprequest") {
    if (originHost && allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
      return { ok: false, reason: "跨站请求来源已被安全门禁拦截" };
    }
    return { ok: true };
  }
  return { ok: false, reason: "跨站请求来源已被安全门禁拦截" };
}

export async function fetchSessionContext(req, config) {
  const cookie = String(req.headers.cookie || "").trim();
  if (!cookie && !config.demoMode) {
    return { authenticated: false, user: null, projects: [], organizations: [], cookie: "" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(config.upstreamTimeoutMs || 15000, 15000));
  const upstreamBase = String(config.upstream?.origin || config.upstreamUrl || "").replace(/\/+$/, "");
  try {
    const res = await fetch(`${upstreamBase}/api/auth/session`, {
      method: "GET",
      headers: {
        cookie,
        accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { authenticated: false, user: null, projects: [], organizations: [], cookie };
    }
    const session = await res.json().catch(() => null);
    if (!session?.user || (!session.user.id && !session.user.email)) {
      return { authenticated: false, user: null, projects: [], organizations: [], cookie };
    }
    const runtimeState = getWorkbenchRuntimeState(config);
    const userKey = String(session.user.id || session.user.email);
    const organizations = Array.isArray(session.user.organizations) ? session.user.organizations : [];
    const projectMap = new Map();

    for (const org of organizations) {
      const orgId = String(org?.id || "");
      const orgName = String(org?.name || orgId);
      const list = Array.isArray(org?.projects) ? org.projects : [];
      for (const proj of list) {
        if (!proj?.id) continue;
        projectMap.set(String(proj.id), {
          id: String(proj.id),
          name: String(proj.name || proj.id),
          role: String(proj.role || "MEMBER"),
          orgId,
          orgName,
        });
      }
      for (const extra of getRuntimeProjectsForUserOrg(runtimeState, userKey, orgId)) {
        if (!projectMap.has(extra.id)) {
          projectMap.set(extra.id, {
            id: extra.id,
            name: extra.name,
            role: "OWNER",
            orgId: extra.orgId,
            orgName: extra.orgName,
          });
        }
      }
    }

    return {
      authenticated: true,
      user: {
        id: session.user.id || "",
        email: session.user.email || "",
        name: session.user.name || session.user.email || "评测成员",
        userKey,
      },
      organizations: organizations.map((o) => ({ id: String(o.id), name: String(o.name || o.id) })),
      projects: [...projectMap.values()],
      projectMap,
      cookie,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function resolveDefaultProject(projects, config, preferredKind = "general") {
  if (!Array.isArray(projects) || projects.length === 0) return null;
  if (preferredKind === "dsh") {
    const dsh = projects.find((p) => /DeepSeek-Harness/i.test(p.name));
    if (dsh) return dsh;
  }
  const dshFirst = projects.find((p) => /DeepSeek-Harness/i.test(p.name));
  if (dshFirst) return dshFirst;
  const byDefaultId = projects.find((p) => p.id === config.defaultProjectId);
  if (byDefaultId) return byDefaultId;
  return projects[0];
}

export async function authorizeApiRequest(req, res, config, options = {}) {
  const { projectId = null, allowMissingProject = false } = options;
  const csrf = verifySameOriginMutation(req, config);
  if (!csrf.ok) {
    sendJson(res, 403, { error: "csrf_forbidden", message: csrf.reason });
    return null;
  }
  let auth;
  try {
    auth = await fetchSessionContext(req, config);
  } catch {
    sendJson(res, 502, { error: "upstream_unavailable", message: "上游会话服务暂不可用，请稍后重试" });
    return null;
  }
  if (!auth.authenticated) {
    sendJson(res, 401, { error: "unauthorized", message: "登录状态已失效，请重新登录 tree_eval 工作台" });
    return null;
  }
  if (projectId) {
    const matched = auth.projectMap.get(String(projectId));
    if (!matched) {
      sendJson(res, 403, { error: "forbidden", message: "当前账号无权访问目标评测项目" });
      return null;
    }
    return { ...auth, project: matched };
  }
  if (allowMissingProject) {
    const fallbackProject = resolveDefaultProject(auth.projects, config);
    return { ...auth, project: fallbackProject };
  }
  const fallbackProject = resolveDefaultProject(auth.projects, config);
  if (!fallbackProject) {
    sendJson(res, 403, { error: "no_project", message: "当前组织下暂无可用项目，请先执行项目冷启动初始化" });
    return null;
  }
  return { ...auth, project: fallbackProject };
}
