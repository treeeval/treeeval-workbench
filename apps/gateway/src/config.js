import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

function parsePort(value, fallback) {
  const port = Number(value ?? fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT 必须是 1-65535 的整数");
  }
  return port;
}

function parsePositiveInt(value, fallback) {
  const n = Number(value ?? fallback);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error("超时或体积上限必须是正整数");
  }
  return n;
}

function mustUrl(name, value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
    return url;
  } catch {
    throw new Error(name + " 必须是绝对 http(s) URL");
  }
}

export function loadConfig(env = process.env) {
  const port = parsePort(env.PORT, 4180);
  const upstream = mustUrl("UPSTREAM_URL", env.UPSTREAM_URL || "http://langfuse-web:3000");
  const origin = mustUrl("PUBLIC_ORIGIN", env.PUBLIC_ORIGIN || ("http://localhost:" + port));
  const brandName = env.BRAND_NAME || "tree_eval";
  return {
    port,
    listenHost: env.LISTEN_HOST || "0.0.0.0",
    upstreamUrl: upstream.origin,
    upstream,
    publicOrigin: origin.origin,
    brandName,
    brandShortName: env.BRAND_SHORT_NAME || brandName,
    locale: "zh-CN",
    assetVersion: env.ASSET_VERSION || String(Date.now()),
    upstreamTimeoutMs: parsePositiveInt(env.UPSTREAM_TIMEOUT_MS, 30000),
    maxHtmlRewriteBytes: parsePositiveInt(env.MAX_HTML_REWRITE_BYTES, 5242880),
    publicDir: path.resolve(env.PUBLIC_DIR || path.join(SRC_DIR, "../public")),
    dataDir: path.resolve(env.DATA_DIR || path.join(SRC_DIR, "data")),
    defaultProjectId: env.DEFAULT_PROJECT_ID || env.LANGFUSE_INIT_PROJECT_ID || "zhiwei-demo",
    version: env.GATEWAY_VERSION || "0.1.0",
    demoMode: env.DEMO_MODE === "1" || env.DEMO_MODE === "true",
    features: {
      debrand: true,
      navRestructure: true,
      i18n: true,
      emptyStateEnhance: true,
    },
    hiddenNavPaths: [
      "/llm-connections",
      "/skills",
      "/alerts",
      "/users",
      "/dashboards",
    ],
    blockedDomains: [
      "langfuse.com",
      "github.com/langfuse",
      "cal.com",
      "youtube.com",
      "youtu.be",
    ],
  };
}

export function publicConfig(config) {
  return {
    version: config.version,
    brandName: config.brandName,
    brandShortName: config.brandShortName,
    locale: config.locale,
    apiBase: "/brand",
    publicOrigin: config.publicOrigin,
    defaultProjectId: config.defaultProjectId,
    features: config.features,
    hiddenNavPaths: config.hiddenNavPaths,
    blockedDomains: config.blockedDomains,
  };
}

export function resolveGatewayOptions(options = {}) {
  const loaded = loadConfig(options.env || process.env);
  const upstreamUrl = options.upstream || options.upstreamUrl || loaded.upstreamUrl;
  const publicOrigin = options.publicOrigin || loaded.publicOrigin;
  return {
    ...loaded,
    ...options,
    env: undefined,
    upstreamUrl,
    upstream: new URL(upstreamUrl),
    publicOrigin,
    publicDir: options.publicDir || loaded.publicDir,
    dataDir: options.dataDir || loaded.dataDir,
    brandName: options.brandName || loaded.brandName,
    brandShortName: options.brandShortName || loaded.brandShortName,
    assetVersion: options.assetVersion || loaded.assetVersion,
    defaultProjectId: options.defaultProjectId || loaded.defaultProjectId,
    version: options.version || loaded.version,
    demoMode: Boolean(options.demoMode ?? loaded.demoMode),
    features: options.features || loaded.features,
    hiddenNavPaths: options.hiddenNavPaths || loaded.hiddenNavPaths,
    blockedDomains: options.blockedDomains || loaded.blockedDomains,
    upstreamTimeoutMs: options.upstreamTimeoutMs || loaded.upstreamTimeoutMs,
    maxHtmlRewriteBytes: options.maxHtmlRewriteBytes || loaded.maxHtmlRewriteBytes,
  };
}
