import { createHash } from "node:crypto";
import { publicConfig } from "./config.js";

const TITLE_RE = /<title\b[^>]*>[\s\S]*?<\/title>/gi;
const META_RE = /<meta\b[^>]*>/gi;
const BRAND_META = /(?:property|name)\s*=\s*["'](?:og:site_name|og:title|application-name)["']/i;
const HEAD_CLOSE_RE = /<\/head>/i;
const BODY_CLOSE_RE = /<\/body>/i;

export function escapeJsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function clientConfig(runtimeConfig) {
  return {
    ...publicConfig(runtimeConfig),
    assetVersion: runtimeConfig.assetVersion,
  };
}

export function inlineConfigScriptSource(runtimeConfig) {
  return "window.__TREE_EVAL_CONFIG__=" + escapeJsonForScript(clientConfig(runtimeConfig)) + ";";
}

export function inlineConfigCspHash(runtimeConfig) {
  const digest = createHash("sha256").update(inlineConfigScriptSource(runtimeConfig)).digest("base64");
  return "'sha256-" + digest + "'";
}

function replaceLangfuse(text, brandName) {
  return String(text).replace(/Langfuse/gi, brandName);
}

function rewriteBrandTags(html, brandName) {
  let next = html.replace(TITLE_RE, function (block) {
    return replaceLangfuse(block, brandName);
  });
  next = next.replace(META_RE, function (tag) {
    if (!BRAND_META.test(tag)) return tag;
    return replaceLangfuse(tag, brandName);
  });
  return next;
}

export function buildHeadInjection(runtimeConfig) {
  const version = encodeURIComponent(runtimeConfig.assetVersion);
  return [
    "<script>" + inlineConfigScriptSource(runtimeConfig) + "</script>",
    '<link rel="stylesheet" href="/brand/css/tokens.css?v=' + version + '">',
    '<link rel="stylesheet" href="/brand/css/layout-shell.css?v=' + version + '">',
    '<link rel="stylesheet" href="/brand/css/components-fix.css?v=' + version + '">',
  ].join("");
}

export function buildBodyInjection(runtimeConfig) {
  const version = encodeURIComponent(runtimeConfig.assetVersion);
  return '<script type="module" src="/brand/js/boot.js?v=' + version + '"></script>';
}

export function rewriteHtml(html, runtimeConfig) {
  const brandName = runtimeConfig.brandName || "tree_eval";
  let next = rewriteBrandTags(String(html), brandName);
  const headSnippet = buildHeadInjection(runtimeConfig);
  const bodySnippet = buildBodyInjection(runtimeConfig);
  const headClose = HEAD_CLOSE_RE.exec(next);
  if (headClose) {
    next = next.slice(0, headClose.index) + headSnippet + next.slice(headClose.index);
  } else {
    next = headSnippet + next;
  }
  const bodyClose = BODY_CLOSE_RE.exec(next);
  if (bodyClose) {
    next = next.slice(0, bodyClose.index) + bodySnippet + next.slice(bodyClose.index);
  } else {
    next += bodySnippet;
  }
  return next;
}

function appendScriptSrcHash(policy, hash) {
  const parts = String(policy).split(";").map(function (part) {
    return part.trim();
  }).filter(Boolean);
  let found = false;
  const next = parts.map(function (directive) {
    if (!/^script-src\b/i.test(directive)) return directive;
    found = true;
    if (directive.includes(hash)) return directive;
    return directive + " " + hash;
  });
  return found ? next.join("; ") : String(policy);
}

export function collectInlineScriptHashes(html) {
  const hashes = [];
  const seen = {};
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(String(html || "")))) {
    const attrs = match[1] || "";
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const typeMatch = attrs.match(/type\s*=\s*["']([^"']+)["']/i);
    const type = typeMatch ? typeMatch[1].trim().toLowerCase() : "";
    if (type && type !== "text/javascript" && type !== "application/javascript" && type !== "module") continue;
    const body = match[2] || "";
    if (!body) continue;
    const hash = "'sha256-" + createHash("sha256").update(body, "utf8").digest("base64") + "'";
    if (seen[hash]) continue;
    seen[hash] = true;
    hashes.push(hash);
  }
  return hashes;
}

export function headersForRewrittenHtml(headerPairs, bodyLength, runtimeConfig, html) {
  const out = [];
  let hasNosniff = false;
  const hashes = [];
  if (runtimeConfig) {
    const configHash = inlineConfigCspHash(runtimeConfig);
    if (configHash) hashes.push(configHash);
    collectInlineScriptHashes(html).forEach(function (hash) {
      if (hashes.indexOf(hash) === -1) hashes.push(hash);
    });
  }
  for (let i = 0; i < headerPairs.length; i += 2) {
    const name = headerPairs[i];
    const lower = String(name).toLowerCase();
    if (lower === "content-length" || lower === "content-encoding") continue;
    let value = headerPairs[i + 1];
    if (lower === "x-content-type-options") {
      hasNosniff = true;
      out.push(name, "nosniff");
      continue;
    }
    if (hashes.length && (lower === "content-security-policy" || lower === "content-security-policy-report-only")) {
      hashes.forEach(function (hash) {
        value = appendScriptSrcHash(value, hash);
      });
    }
    out.push(name, value);
  }
  out.push("Content-Length", String(bodyLength));
  if (!hasNosniff) out.push("X-Content-Type-Options", "nosniff");
  return out;
}
