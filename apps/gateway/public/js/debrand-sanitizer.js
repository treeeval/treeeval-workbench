import { hideNode } from "./dom-guard.js";

const BLOCKED_HOSTS = [
  "langfuse.com",
  "github.com/langfuse",
  "cal.com",
  "youtube.com",
  "youtu.be",
  "static.langfuse.com",
  "img.shields.io/github/stars/langfuse",
];

const HIDE_TEXT = [
  /configure tracing/i,
  /star langfuse/i,
  /star tree_eval/i,
  /book a call/i,
  /预约交流/,
  /帮助与支持/,
  /v\d+\.\d+\.\d+\s*oss/i,
  /see the latest releases and help grow the community/i,
  /connect claude code, codex/i,
  /langfuse works great with your ai coding agents/i,
  /turn traces into quality signals/i,
];


function isChromeHost(el) {
  return !!(el.querySelector("[data-sidebar], #page-header, main, [data-te-panel]"));
}

function foldText(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function isPageShell(el) {
  if (!el) return true;
  const tag = el.tagName;
  if (tag === "BODY" || tag === "HTML" || tag === "MAIN" || tag === "HEADER" || tag === "NAV") return true;
  if (el.querySelector("#page-header") && el.querySelector("[data-sidebar]")) return true;
  return false;
}

function hasDismissButton(el) {
  return Array.from(el.querySelectorAll("button")).some(function (button) {
    const label = (button.getAttribute("aria-label") || "") + " " + foldText(button.textContent);
    return /close|dismiss|[×✕x]/i.test(label);
  });
}

function hidePromoBanner() {
  const nodes = Array.from(document.querySelectorAll("div,section,aside,p"));
  let best = null;
  let bestLen = Infinity;
  nodes.forEach(function (el) {
    if (el.closest("[data-te-owned],[data-te-hidden]")) return;
    if (isChromeHost(el) || isPageShell(el)) return;
    const t = foldText(el.textContent);
    if (t.length < 40 || t.length > 300) return;
    const hit = /works great with your AI coding agents/i.test(t) || /Connect Claude Code,?[ 	]*Codex/i.test(t);
    if (!hit) return;
    if (t.length < bestLen) {
      best = el;
      bestLen = t.length;
    }
  });
  if (!best) return;
  let cur = best;
  let banner = null;
  while (cur && cur.parentElement) {
    const parent = cur.parentElement;
    if (isPageShell(parent) || parent.closest("[data-te-hidden]") || isChromeHost(parent)) break;
    const pt = foldText(parent.textContent);
    const ct = foldText(cur.textContent);
    if (pt.length > ct.length + 8 || pt.length > 300) break;
    cur = parent;
    if (hasDismissButton(cur) && cur.getBoundingClientRect().height <= 160) banner = cur;
  }
  hideNode(banner || best, "promo");
}

function hideSessionRedesignBanner() {
  const nodes = Array.from(document.querySelectorAll("div,section,aside"));
  let best = null;
  let bestLen = Infinity;
  nodes.forEach(function (el) {
    if (el.closest("[data-te-owned],[data-te-hidden]")) return;
    if (isChromeHost(el) || isPageShell(el)) return;
    const t = visibleFoldText(el);
    if (t.length < 10 || t.length > 300) return;
    if (!/session view has been redesigned|会话视图已重新设计/i.test(t)) return;
    if (t.length < bestLen) {
      best = el;
      bestLen = t.length;
    }
  });
  if (!best) return;
  let cur = best;
  while (cur.parentElement) {
    const parent = cur.parentElement;
    if (isPageShell(parent) || isChromeHost(parent) || parent.closest("[data-te-hidden]")) break;
    const pt = visibleFoldText(parent);
    const ct = visibleFoldText(cur);
    if (pt.length > ct.length + 8 || pt.length > 300) break;
    cur = parent;
  }
  hideNode(cur, "promo");
}

function visibleFoldText(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const parts = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement && node.parentElement.closest("[data-te-hidden],[data-te-owned]")) continue;
    parts.push(node.nodeValue || "");
  }
  return foldText(parts.join(" "));
}

function blankTrailingPunctuation(node) {
  const next = node.nextSibling;
  if (next && next.nodeType === Node.TEXT_NODE && /^\s*[.。\uFF0E]\s*$/.test(next.nodeValue || "")) {
    next.nodeValue = "";
  }
}

function hostBlocked(value) {
  const text = String(value || "").toLowerCase();
  for (let i = 0; i < BLOCKED_HOSTS.length; i += 1) {
    if (text.indexOf(BLOCKED_HOSTS[i]) !== -1) return true;
  }
  return false;
}

function hideIfBlockedLink(node) {
  const href = node.getAttribute("href") || node.getAttribute("src") || "";
  if (hostBlocked(href)) {
    const card = node.closest("a,li,[data-sidebar='menu-item'],[data-sidebar='footer'] > *,div");
    hideNode(card || node, "external");
    blankTrailingPunctuation(card || node);
    return true;
  }
  return false;
}

function looksLikeVersion(text) {
  return /v?\d+\.\d+\.\d+(?:\s*oss)?/i.test(text) && /oss|langfuse/i.test(text);
}

function debrandTextNodes() {
  if (!document.body) return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(function (node) {
    const el = node.parentElement;
    if (!el || el.closest("script,style,noscript,code,pre,kbd,textarea,input,option,.cm-editor,.monaco-editor,.cm-content,[data-te-owned]")) return;
    const raw = node.nodeValue || "";
    if (!/langfuse/i.test(raw) && raw.indexOf("知微观测") === -1) return;
    node.nodeValue = raw.replace(/Langfuse/g, "tree_eval").replace(/langfuse/g, "tree_eval").replace(/知微观测/g, "tree_eval");
  });
}

export function runDebrand() {
  debrandTextNodes();
  hidePromoBanner();
  hideSessionRedesignBanner();
  document.querySelectorAll("video, iframe").forEach(function (node) {
    const src = node.getAttribute("src") || "";
    if (node.tagName === "VIDEO" || /youtube|youtu\.be|langfuse/i.test(src)) {
      hideNode(node, "media");
      const wrap = node.closest("div,section,article,li");
      if (wrap && wrap.querySelector("video,iframe")) hideNode(wrap, "media");
    }
  });

  document.querySelectorAll("a[href], img[src], source[src]").forEach(function (node) {
    hideIfBlockedLink(node);
  });
  document.querySelectorAll("img[src*='shields.io'], img[alt*='GitHub stars' i], a[href*='github.com/langfuse']").forEach(function (node) {
    const wrap = node.closest("[data-sidebar='content'] > div") || node.closest(".bg-card, li, section, article, div");
    hideNode(wrap || node, "github");
  });

  document.querySelectorAll("code, pre").forEach(function (node) {
    if (node.closest("[data-te-owned],[data-te-hidden]")) return;
    const text = String(node.textContent || "");
    if (/(?:github\.com\/langfuse\/skills|langfuse\.com)/i.test(text)) {
      const stepCard = node.closest("div.w-full.max-w-4xl > div.flex.gap-4")
        || (node.closest("div.flex.gap-4") && node.closest("div.flex.gap-4").parentElement && node.closest("div.flex.gap-4").parentElement.closest("div.flex.gap-4"))
        || node.closest("div.flex.gap-4")
        || node.closest("li, article, section, .rounded-2xl, div");
      if (stepCard && !isPageShell(stepCard) && !isChromeHost(stepCard)) {
        hideNode(stepCard, "external");
      } else {
        hideNode(node, "external");
      }
    }
  });

  document.querySelectorAll("img").forEach(function (img) {
    const src = img.getAttribute("src") || "";
    const alt = img.getAttribute("alt") || "";
    if (/langfuse/i.test(src) || /langfuse/i.test(alt) || /clickhouse/i.test(src)) {
      hideNode(img, "logo");
    }
  });

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const el = walker.currentNode;
    if (el.closest("[data-te-owned]")) continue;
    const rawText = String(el.textContent || "").replace(/\s+/g, " ").trim();
    const text = (el.childNodes.length === 1 && el.childNodes[0].nodeType === Node.TEXT_NODE)
      ? rawText
      : ((el.tagName === "A" || el.tagName === "BUTTON" || el.getAttribute("data-sidebar") === "menu-button") && rawText.length <= 40 ? rawText : "");
    if (!text || text.length > 180) continue;
    for (let i = 0; i < HIDE_TEXT.length; i += 1) {
      if (HIDE_TEXT[i].test(text)) {
        hideNode(el.closest("a,button,div,li,p,span,[data-sidebar='menu-item'],[data-sidebar='content'] > div") || el, "copy");
        break;
      }
    }
    if (looksLikeVersion(text)) {
      hideNode(el.closest("[data-sidebar='footer'] button, [data-sidebar='footer'] a, button, a, span, div") || el, "version");
    }
  }
}
