import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const ICON_ROUTES = new Map([
  ["/icon.svg", { rel: "icons/icon.svg", type: "image/svg+xml" }],
  ["/favicon.ico", { rel: "icons/mark.png", type: "image/png" }],
  ["/icon256.png", { rel: "icons/mark.png", type: "image/png" }],
  ["/apple-touch-icon.png", { rel: "icons/mark.png", type: "image/png" }],
]);

const MIME = new Map([
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
  [".woff2", "font/woff2"],
  [".map", "application/json; charset=utf-8"],
]);

const STATIC_PREFIX = /^\/brand\/(css|js|i18n|assets)\/(.*)$/;

export function rawPathname(reqUrl) {
  const raw = String(reqUrl || "/");
  const q = raw.indexOf("?");
  return (q === -1 ? raw : raw.slice(0, q)) || "/";
}

export function isStaticPath(pathname) {
  if (ICON_ROUTES.has(pathname)) return true;
  return STATIC_PREFIX.test(pathname);
}

function hasTraversal(decoded) {
  if (decoded.includes("\0")) return true;
  if (path.isAbsolute(decoded)) return true;
  const parts = decoded.split(/[\\/]/);
  return parts.includes("..") || parts.includes("");
}

function safeResolve(rootDir, relativePath) {
  if (relativePath.includes("\0")) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(relativePath);
  } catch {
    return null;
  }
  if (hasTraversal(decoded) || decoded.includes("\0")) return null;
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, decoded);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

async function fileExists(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

async function resolveStaticFile(pathname, publicDir) {
  const icon = ICON_ROUTES.get(pathname);
  if (icon) {
    const filePath = safeResolve(publicDir, icon.rel);
    return filePath ? { filePath, type: icon.type } : { forbidden: true };
  }
  const match = pathname.match(/^\/brand\/(css|js|i18n|assets)\/(.*)$/);
  if (!match) return null;
  const folder = match[1];
  const rel = match[2];
  if (!rel) return { missing: true };
  const folderRoot = path.join(publicDir, folder);
  const filePath = safeResolve(folderRoot, rel);
  if (!filePath) return { forbidden: true };
  return { filePath, type: MIME.get(path.extname(filePath).toLowerCase()) || "application/octet-stream" };
}

function makeEtag(stat, body) {
  if (body) {
    return 'W/"' + createHash("sha1").update(body).digest("hex") + '"';
  }
  return 'W/"' + stat.size.toString(16) + "-" + Math.floor(stat.mtimeMs).toString(16) + '"';
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false;
  return String(ifNoneMatch).split(",").some(function (item) {
    return item.trim() === etag;
  });
}

function sendJson(res, status, payload, method, extraHeaders) {
  const body = Buffer.from(JSON.stringify(payload));
  const headers = Object.assign({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": String(body.length),
  }, extraHeaders || {});
  res.writeHead(status, headers);
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(body);
}

export async function serveStatic(req, res, requestUrl, config) {
  const pathname = rawPathname(req.url);
  if (!isStaticPath(pathname)) return false;
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    sendJson(res, 405, {
      error: "method_not_allowed",
      message: "只允许 GET 或 HEAD",
    }, method, { allow: "GET, HEAD" });
    return true;
  }
  const resolved = await resolveStaticFile(pathname, config.publicDir);
  if (!resolved) return false;
  if (resolved.forbidden) {
    sendJson(res, 403, { error: "forbidden", message: "路径非法" }, method);
    return true;
  }
  const stat = resolved.stat || await fileExists(resolved.filePath);
  if (!stat) {
    sendJson(res, 404, { error: "not_found", message: "静态资源不存在" }, method);
    return true;
  }
  const body = await fs.readFile(resolved.filePath);
  const etag = makeEtag(stat, body);
  const versioned = requestUrl.searchParams.has("v");
  const cacheControl = versioned ? "public, max-age=31536000, immutable" : "no-cache";
  const headers = {
    "content-type": resolved.type,
    etag,
    "cache-control": cacheControl,
    "x-content-type-options": "nosniff",
  };
  if (etagMatches(req.headers["if-none-match"], etag)) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  headers["content-length"] = String(body.length);
  res.writeHead(200, headers);
  if (method === "HEAD") {
    res.end();
    return true;
  }
  res.end(body);
  return true;
}
