import http from "node:http";
import https from "node:https";
import { headersForRewrittenHtml, rewriteHtml } from "./html-rewriter.js";

const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
]);

export function rewriteLocation(location, upstream, publicOrigin) {
  if (!location) return location;
  let absolute;
  try {
    absolute = new URL(location, upstream);
  } catch {
    return location;
  }
  const source = new URL(upstream);
  if (absolute.host !== source.host) return location;
  const target = new URL(publicOrigin);
  absolute.protocol = target.protocol;
  absolute.host = target.host;
  return absolute.toString();
}

export function rewriteCookie(value, publicOrigin) {
  let next = String(value).replace(/;\s*Domain=[^;]*/gi, "");
  if (String(publicOrigin).startsWith("http://")) {
    next = next.replace(/;\s*Secure/gi, "");
    next = next.replace(/;\s*SameSite=None/gi, "; SameSite=Lax");
  }
  return next;
}

export function shouldDisableCompression(req, pathname) {
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  if (pathname.startsWith("/_next/static/") || pathname.startsWith("/api/")) return false;
  const accept = String(req.headers.accept || "");
  return accept.includes("text/html");
}

export function wantsJsonError(req, pathname) {
  if (pathname.startsWith("/api/")) return true;
  const accept = String(req.headers.accept || "");
  return accept.includes("application/json") && !accept.includes("text/html");
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildWaitingPage(brandName) {
  const name = escapeHtml(brandName || "tree_eval");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${name} 正在启动</title>
  <meta http-equiv="cache-control" content="no-store">
  <style>
    body { margin: 0; font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; background: #F5F7FA; color: #1D2129; }
    main { max-width: 420px; margin: 18vh auto; padding: 32px; background: #fff; border: 1px solid #E5E6EB; border-radius: 8px; }
    h1 { font-size: 20px; margin: 0 0 12px; }
    p { margin: 0 0 8px; color: #4E5969; line-height: 1.6; }
  </style>
</head>
<body>
  <main>
    <h1>${name}</h1>
    <p>观测服务正在启动，请稍候。</p>
    <p>上游就绪后将自动刷新本页。</p>
  </main>
  <script>
    async function poll() {
      try {
        const res = await fetch("/brand/health", { cache: "no-store" });
        const data = await res.json();
        if (data && data.upstream && data.upstream.ok) {
          location.reload();
          return;
        }
      } catch (error) {}
      setTimeout(poll, 3000);
    }
    setTimeout(poll, 3000);
  </script>
</body>
</html>`;
}

export function mapUpstreamHeaders(rawHeaders, config) {
  const out = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    const lower = String(name).toLowerCase();
    if (HOP.has(lower)) continue;
    let value = rawHeaders[i + 1];
    if (lower === "location") {
      value = rewriteLocation(value, config.upstreamUrl, config.publicOrigin);
    }
    if (lower === "set-cookie") {
      value = rewriteCookie(value, config.publicOrigin);
    }
    out.push(name, value);
  }
  return out;
}

function buildRequestHeaders(req, pathname, config) {
  const headers = {};
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const lower = req.rawHeaders[i].toLowerCase();
    if (HOP.has(lower)) continue;
    if (lower === "accept-encoding" && shouldDisableCompression(req, pathname)) continue;
    headers[lower] = req.rawHeaders[i + 1];
  }
  headers.host = config.upstream.host;
  headers["x-forwarded-host"] = req.headers.host || new URL(config.publicOrigin).host;
  headers["x-forwarded-proto"] = new URL(config.publicOrigin).protocol.replace(":", "");
  const forwardedFor = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "127.0.0.1";
  const existing = req.headers["x-forwarded-for"];
  headers["x-forwarded-for"] = existing ? existing + ", " + forwardedFor : forwardedFor;
  if (shouldDisableCompression(req, pathname)) {
    headers["accept-encoding"] = "identity";
  }
  return headers;
}

function isStreamingType(contentType) {
  const type = String(contentType || "").toLowerCase();
  return type.includes("text/event-stream") || type.includes("application/x-ndjson") || type.includes("application/ndjson");
}

function shouldRewriteHtml(req, upstreamRes, config) {
  if (String(req.method || "").toUpperCase() === "HEAD") return false;
  const type = String(upstreamRes.headers["content-type"] || "").toLowerCase();
  if (!type.includes("text/html")) return false;
  if (isStreamingType(type)) return false;
  const encoding = String(upstreamRes.headers["content-encoding"] || "");
  if (encoding && encoding !== "identity") return false;
  const declared = Number(upstreamRes.headers["content-length"] || 0);
  if (declared > config.maxHtmlRewriteBytes) return false;
  return true;
}

export function sendUpstreamFailure(req, res, pathname, config, statusCode) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const status = statusCode || 502;
  if (wantsJsonError(req, pathname)) {
    const body = Buffer.from(JSON.stringify({
      error: "upstream_unavailable",
      status,
      message: "上游服务暂时不可用",
    }));
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "content-length": String(body.length),
    });
    res.end(body);
    return;
  }
  const body = Buffer.from(buildWaitingPage(config.brandName), "utf8");
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-length": String(body.length),
  });
  res.end(body);
}

export function proxyRequest(req, res, requestUrl, config) {
  const pathname = requestUrl.pathname;
  const transport = config.upstream.protocol === "https:" ? https : http;
  const headers = buildRequestHeaders(req, pathname, config);
  let timedOut = false;
  const upstreamReq = transport.request({
    protocol: config.upstream.protocol,
    hostname: config.upstream.hostname,
    port: config.upstream.port,
    method: req.method,
    path: req.url,
    headers,
    timeout: config.upstreamTimeoutMs,
  }, function (upstreamRes) {
    const status = upstreamRes.statusCode || 502;
    const type = String(upstreamRes.headers["content-type"] || "");
    if (status === 502 || status === 503 || status === 504) {
      sendUpstreamFailure(req, res, pathname, config, status);
      upstreamRes.resume();
      return;
    }
    const mapped = mapUpstreamHeaders(upstreamRes.rawHeaders, config);
    if (String(type).toLowerCase().includes("text/event-stream")) {
      mapped.push("X-Accel-Buffering", "no");
    }
    if (!shouldRewriteHtml(req, upstreamRes, config)) {
      res.writeHead(status, mapped);
      upstreamRes.pipe(res);
      return;
    }
    const chunks = [];
    let size = 0;
    let overflow = false;
    upstreamRes.on("data", function (chunk) {
      if (overflow) {
        res.write(chunk);
        return;
      }
      size += chunk.length;
      if (size > config.maxHtmlRewriteBytes) {
        overflow = true;
        res.writeHead(status, mapped);
        for (const prev of chunks) res.write(prev);
        res.write(chunk);
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    upstreamRes.on("end", function () {
      if (overflow) {
        res.end();
        return;
      }
      const html = Buffer.concat(chunks).toString("utf8");
      const htmlOut = rewriteHtml(html, config);
      const rewritten = Buffer.from(htmlOut, "utf8");
      res.writeHead(status, headersForRewrittenHtml(mapped, rewritten.length, config, htmlOut));
      res.end(rewritten);
    });
    upstreamRes.on("error", function () {
      sendUpstreamFailure(req, res, pathname, config, 502);
    });
  });

  upstreamReq.on("timeout", function () {
    timedOut = true;
    upstreamReq.destroy();
  });
  upstreamReq.on("error", function () {
    sendUpstreamFailure(req, res, pathname, config, timedOut ? 504 : 502);
  });
  res.on("close", function () {
    if (!res.writableEnded) upstreamReq.destroy();
  });
  req.pipe(upstreamReq);
}
