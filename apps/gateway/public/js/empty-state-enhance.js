import { hideNode, setNativeValue } from "./dom-guard.js";

const LOCAL_DATASETS = {
  items: [
    {
      id: "qa",
      name: "问答 / 理想输出集",
      description: "标准问答、客服话术和知识回答。字段为 Input 与 Expected Output。",
      rowCount: 8,
      columns: ["input", "expected_output"],
      downloadUrl: "/brand/templates/datasets/qa/download",
    },
    {
      id: "agent",
      name: "Agent 轨迹评测集",
      description: "多轮工具调用与最终回复。适合路由和客服助手回归。",
      rowCount: 6,
      columns: ["input", "expected_output", "metadata"],
      downloadUrl: "/brand/templates/datasets/agent/download",
    },
  ],
};

const LOCAL_EVALUATORS = {
  items: [
    {
      id: "accuracy",
      name: "回答准确性校验",
      category: "LLM 裁判",
      scoreType: "numeric",
      scoreRange: [0, 1],
      description: "判断模型回答是否准确覆盖参考答案中的关键事实。",
      prompt: "你是评测员。根据输入与期望输出，给模型回答打 0 到 1 分。只输出数字。",
      scoreReasoningPrompt: "用一两句话说明扣分或得分原因。",
      variables: ["input", "output", "expected_output"],
    },
    {
      id: "hallucination",
      name: "幻觉与事实核查",
      category: "上下文忠实度",
      scoreType: "numeric",
      scoreRange: [0, 1],
      description: "检查回答是否引入材料中不存在的事实。",
      prompt: "对照参考资料，标出模型回答中的无依据陈述，并给忠实度 0 到 1 分。",
      scoreReasoningPrompt: "列出具体幻觉点。",
      variables: ["input", "output", "expected_output"],
    },
    {
      id: "json",
      name: "JSON 结构合规校验",
      category: "Schema 约束",
      scoreType: "boolean",
      scoreRange: [0, 1],
      description: "检查输出是否为可解析 JSON，并包含约定字段。",
      prompt: "若输出是合法 JSON 且包含所需字段，返回 1，否则返回 0。",
      scoreReasoningPrompt: "说明缺失字段或解析错误。",
      variables: ["output"],
    },
    {
      id: "satisfaction",
      name: "客服满意度与情绪评分",
      category: "服务体验",
      scoreType: "numeric",
      scoreRange: [1, 5],
      description: "从礼貌、完整性和可执行性给客服回复打 1 到 5 分。",
      prompt: "请以客服质检员身份，按礼貌、完整、可执行三项给 1-5 分。",
      scoreReasoningPrompt: "指出一句可改进的原话。",
      variables: ["input", "output"],
    },
  ],
};

const LOCAL_CSV = {
  qa: "input,expected_output\n请问如何退货？,支持 7 天无理由退货，保留包装即可办理。\n发票丢失还能报销吗？,电子发票可在订单页重新下载。\n",
  agent: "input,expected_output,metadata\n帮我查昨天的工单,已为你筛选昨天未关闭工单。,{\"scene\":\"ticket\"}\n关闭这条工单,已关闭，并同步了处理备注。,{\"scene\":\"ticket\"}\n",
};

function timeoutFetch(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { ctrl.abort(); }, ms);
  return fetch(url, { signal: ctrl.signal }).then(function (res) {
    clearTimeout(timer);
    return res;
  }).catch(function (error) {
    clearTimeout(timer);
    throw error;
  });
}

async function loadJson(url, fallback) {
  try {
    const res = await timeoutFetch(url, 3000);
    if (!res.ok) return fallback;
    return await res.json();
  } catch (error) {
    return fallback;
  }
}

function projectIdFromPath() {
  const match = window.location.pathname.match(/\/project\/([^/]+)/);
  return match ? match[1] : "";
}

function isPath(suffix) {
  const path = window.location.pathname.replace(/\/+$/, "");
  if (suffix === "overview") return /\/project\/[^/]+$/.test(path);
  return path.endsWith("/" + suffix);
}

function foldText(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function navigateTo(path, options) {
  const router = window.next && window.next.router;
  if (router && typeof router.push === "function") {
    const result = router.push(path, undefined, { shallow: true });
    if (options && options.hardRefresh) {
      if (result && typeof result.then === "function") {
        result.then(function () { window.location.assign(path); }).catch(function () { window.location.assign(path); });
      } else {
        setTimeout(function () { window.location.assign(path); }, 160);
      }
    } else if (result && typeof result.catch === "function") {
      result.catch(function () { window.location.assign(path); });
    }
    return;
  }
  window.location.assign(path);
}

function pageHeaderEl() {
  const header = document.querySelector("#page-header");
  if (header) return header.closest("header") || header;
  const topbar = document.querySelector("header.sticky");
  const mobileTitle = topbar && topbar.nextElementSibling;
  if (mobileTitle && mobileTitle.querySelector("h1")) return mobileTitle;
  return null;
}

function pageContentHost() {
  const headerEl = pageHeaderEl();
  if (!headerEl) return null;
  return headerEl.nextElementSibling;
}

function mountOwned(id, html, options) {
  cleanupOwned(id);
  if (!pageHeaderEl()) return null;
  const wrap = document.createElement("div");
  wrap.setAttribute("data-te-owned", "true");
  wrap.setAttribute("data-te-panel", id);
  wrap.innerHTML = html;
  const after = options && options.after;
  const host = options && options.host;
  if (after && after.parentNode) {
    after.parentNode.insertBefore(wrap, after.nextSibling);
    return wrap;
  }
  const target = host || pageContentHost();
  if (!target) return null;
  if (options && options.append) {
    target.appendChild(wrap);
    return wrap;
  }
  if (target.firstChild) target.insertBefore(wrap, target.firstChild);
  else target.appendChild(wrap);
  return wrap;
}

export function cleanupOwned(id) {
  const selector = id ? '[data-te-panel="' + id + '"]' : "[data-te-owned='true']";
  document.querySelectorAll(selector).forEach(function (node) {
    if (node.parentNode) node.parentNode.removeChild(node);
  });
}

function clickNative(texts) {
  const nodes = Array.from(document.querySelectorAll("a,button"));
  for (let i = 0; i < nodes.length; i += 1) {
    const text = foldText(nodes[i].textContent);
    for (let j = 0; j < texts.length; j += 1) {
      if (text.indexOf(texts[j]) !== -1) {
        nodes[i].click();
        return true;
      }
    }
  }
  return false;
}

function fillCodeMirror(editor, value) {
  if (!editor || !value) return false;
  editor.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(editor);
  selection.removeAllRanges();
  selection.addRange(range);
  const inserted = document.execCommand("insertText", false, value);
  selection.removeAllRanges();
  return inserted && foldText(editor.textContent).indexOf(foldText(value).slice(0, 24)) !== -1;
}

function fillEvaluatorForm(item) {
  const nameInput = document.querySelector('input[name="scoreName"], input[name="name"], input[placeholder="Evaluator name"]');
  const prompt = document.querySelector('.cm-content[data-language="prompt"], textarea[name="prompt"]');
  if (!nameInput || !prompt) return false;
  setNativeValue(nameInput, item.name);
  let promptFilled = false;
  if (prompt.tagName === "TEXTAREA") {
    setNativeValue(prompt, item.prompt);
    promptFilled = prompt.value === item.prompt;
  } else {
    promptFilled = fillCodeMirror(prompt, item.prompt);
  }
  const reason = document.querySelector('textarea[name="scoreReasoningPrompt"], input[name="reasoningDescription"], input[placeholder="Describe what this evaluator measures"]');
  if (reason) setNativeValue(reason, item.scoreReasoningPrompt || item.description);
  const scorePrompt = document.querySelector('input[name="scoreDescription"]');
  if (scorePrompt) setNativeValue(scorePrompt, item.scoreType === "boolean" ? "若满足约束返回 1，否则返回 0。" : "返回 " + item.scoreRange[0] + " 到 " + item.scoreRange[1] + " 之间的评分。");
  return promptFilled && nameInput.value === item.name;
}

let evaluatorPrefill = null;

function stopEvaluatorPrefill() {
  if (!evaluatorPrefill) return;
  if (evaluatorPrefill.observer) evaluatorPrefill.observer.disconnect();
  clearInterval(evaluatorPrefill.interval);
  clearTimeout(evaluatorPrefill.timeout);
  evaluatorPrefill = null;
}

function showEvaluatorGuide(item) {
  if (document.querySelector('[data-te-panel="evaluator-guide"]')) return;
  const html = '<aside class="te-eval-guide" role="status">'
    + '<div><strong>模板 Prompt 已准备好</strong><span>当前评估表单尚未就绪，可先复制 Prompt 后配置评估模型。</span></div>'
    + '<button type="button" data-te-copy-prompt>复制 Prompt</button></aside>';
  const panel = mountOwned("evaluator-guide", html);
  if (!panel) return;
  panel.addEventListener("click", function (event) {
    const button = event.target.closest("[data-te-copy-prompt]");
    if (!button || !navigator.clipboard) return;
    navigator.clipboard.writeText(item.prompt).then(function () { button.textContent = "已复制"; });
  });
}

function syncEvaluatorPrefill() {
  const editorPath = /\/evals\/(?:new|templates\/new)\/?$/.test(window.location.pathname);
  if (!editorPath) {
    stopEvaluatorPrefill();
    return;
  }
  const raw = sessionStorage.getItem("te-eval-template");
  if (!raw) {
    stopEvaluatorPrefill();
    return;
  }
  if (evaluatorPrefill && evaluatorPrefill.key === window.location.pathname + raw) return;
  stopEvaluatorPrefill();
  let item;
  try { item = JSON.parse(raw); } catch (error) {
    sessionStorage.removeItem("te-eval-template");
    return;
  }
  const startedAt = Date.now();
  const attempt = function () {
    if (fillEvaluatorForm(item)) {
      sessionStorage.removeItem("te-eval-template");
      cleanupOwned("evaluator-guide");
      stopEvaluatorPrefill();
    } else if (Date.now() - startedAt >= 8000) {
      showEvaluatorGuide(item);
      stopEvaluatorPrefill();
    }
  };
  const observer = new MutationObserver(attempt);
  observer.observe(document.body, { childList: true, subtree: true });
  evaluatorPrefill = {
    key: window.location.pathname + raw,
    observer: observer,
    interval: setInterval(attempt, 120),
    timeout: setTimeout(attempt, 8050),
  };
  attempt();
}

function downloadCsv(item, hasC002) {
  if (hasC002 && item.downloadUrl) {
    window.location.href = item.downloadUrl;
    return;
  }
  const csv = "\ufeff" + (LOCAL_CSV[item.id] || LOCAL_CSV.qa);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = item.id + "-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

const TRACE_FILTERS = {
  low: "scores_avg;numberObject;;<;0.6",
  slow: "timeToFirstToken;number;;>;2",
  long: "latency;number;;>;5",
  error: "level;stringOptions;;any of;ERROR",
};

function traceFilter(kind) {
  const value = TRACE_FILTERS[kind];
  if (!value) return;
  const url = new URL(window.location.href);
  const removing = url.searchParams.get("filter") === value;
  if (removing) {
    url.searchParams.delete("filter");
    const projectId = projectIdFromPath();
    sessionStorage.setItem(
      "observations-events-filter-query-" + projectId,
      JSON.stringify({ contextId: projectId, query: "" }),
    );
  } else {
    url.searchParams.set("filter", value);
  }
  navigateTo(url.pathname + url.search + url.hash, { hardRefresh: removing });
}

function syncTraceFilterState(panel) {
  const current = new URL(window.location.href).searchParams.get("filter");
  panel.querySelectorAll("[data-te-filter]").forEach(function (button) {
    const active = TRACE_FILTERS[button.getAttribute("data-te-filter")] === current;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function hasRealDatasetRows() {
  const rows = Array.from(document.querySelectorAll("table tbody tr"));
  return rows.some(function (row) {
    if (row.closest("thead") || row.querySelector("th")) return false;
    if (row.querySelector("[class*='skeleton'], [class*='animate-pulse']")) return false;
    const cells = Array.from(row.querySelectorAll("td, [role='cell']"));
    return cells.some(function (cell) {
      if (cell.querySelector("input[type='checkbox'], button")) return false;
      const name = foldText(cell.textContent);
      if (!name || name.length < 2) return false;
      if (/^(no value|loading|暂无|没有数据|—|-)$/i.test(name)) return false;
      return /[A-Za-z\u4e00-\u9fff]/.test(name);
    });
  });
}

async function enhanceDatasets(config) {
  if (!isPath("datasets") || /\/datasets\/.+/.test(window.location.pathname)) {
    cleanupOwned("datasets");
    return;
  }
  document.querySelectorAll("video").forEach(function (node) {
    hideNode(node.closest("div,section") || node, "media");
  });
  if (hasRealDatasetRows()) {
    cleanupOwned("datasets");
    return;
  }
  if (document.querySelector('[data-te-panel="datasets"]')) return;
  const data = config.hasC002
    ? await loadJson("/brand/templates/datasets", LOCAL_DATASETS)
    : LOCAL_DATASETS;
  if (hasRealDatasetRows()) {
    cleanupOwned("datasets");
    return;
  }
  const items = (data && data.items) || LOCAL_DATASETS.items;
  const html = '<div class="te-empty-wrap">'
    + '<div class="te-stepper">'
    + '<div class="te-step is-active"><span class="te-step-index">1</span>选择场景</div>'
    + '<div class="te-step-line"></div>'
    + '<div class="te-step"><span class="te-step-index">2</span>导入样本</div>'
    + '<div class="te-step-line"></div>'
    + '<div class="te-step"><span class="te-step-index">3</span>发起评测实验</div>'
    + "</div>"
    + '<div class="te-card-grid">'
    + items.map(function (item) {
      return '<article class="te-guide-card"><h3>' + item.name + "</h3><p>" + item.description
        + '</p><div><button class="te-primary" data-te-act="create">新建数据集</button> '
        + '<button data-te-act="csv" data-te-id="' + item.id + '">下载 CSV 模板</button></div></article>';
    }).join("")
    + "</div></div>";
  const panel = mountOwned("datasets", html);
  if (!panel) return;
  panel.addEventListener("click", function (event) {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.getAttribute("data-te-act") === "create") {
      clickNative(["新建数据集", "New dataset", "Create dataset"]);
    }
    if (btn.getAttribute("data-te-act") === "csv") {
      const item = items.find(function (row) { return row.id === btn.getAttribute("data-te-id"); });
      if (item) downloadCsv(item, config.hasC002);
    }
  });
}

function hideDefaultEvaluatorCards() {
  const heading = Array.from(document.querySelectorAll("h1,h2,h3,h4,div,p")).find(function (el) {
    if (el.closest("[data-te-owned],[data-te-hidden]")) return false;
    const t = foldText(el.textContent);
    return /^(推荐起点|Recommended starting points)$/i.test(t);
  });
  if (heading) {
    let wrap = heading.parentElement;
    while (wrap && wrap !== document.body && !wrap.querySelector("[class*='card'], article")) {
      wrap = wrap.parentElement;
    }
    hideNode(wrap || heading, "eval-default");
  }
  Array.from(document.querySelectorAll("[class*='card'], article, section")).forEach(function (el) {
    if (el.closest("[data-te-owned],[data-te-hidden]")) return;
    const t = foldText(el.textContent);
    if (t.length > 400) return;
    if (/topic\s*:\s*billing/i.test(t) || /Assign Input Topic|分配输入主题/.test(t) && /billing/i.test(t)) {
      hideNode(el, "eval-default");
    }
    if (/correctness\s*:\s*true/i.test(t) || /Check Correctness|正确性检查/.test(t) && /correctness/i.test(t)) {
      hideNode(el, "eval-default");
    }
    if (/customer_frustration/i.test(t) || /Rate Customer Frustration|客户挫败感评分/.test(t) && /frustration/i.test(t)) {
      hideNode(el, "eval-default");
    }
  });
  Array.from(document.querySelectorAll("a,button")).forEach(function (el) {
    if (el.closest("[data-te-owned]")) return;
    if (/浏览全部模板|Browse all templates/i.test(foldText(el.textContent))) hideNode(el, "eval-template-link");
  });
}

function evaluatorIcon(id) {
  const value = String(id || "");
  const icon = value.includes("hallucination")
    ? "hallucination"
    : value.includes("json")
      ? "json"
      : value.includes("satisfaction") || value.includes("csat")
        ? "satisfaction"
        : "accuracy";
  const paths = {
    accuracy: '<circle cx="12" cy="12" r="8"></circle><path d="m8.5 12 2.2 2.2 4.8-5"></path>',
    hallucination: '<path d="M12 3 5 6v5c0 4.4 2.8 8.1 7 10 4.2-1.9 7-5.6 7-10V6l-7-3Z"></path><path d="m9 12 2 2 4-4"></path>',
    json: '<path d="M8 4H6a2 2 0 0 0-2 2v3a2 2 0 0 1-2 2 2 2 0 0 1 2 2v3a2 2 0 0 0 2 2h2M16 4h2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0-2 2v3a2 2 0 0 1-2 2h-2"></path>',
    satisfaction: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8Z"></path><path d="m12 7 .8 1.7 1.9.3-1.4 1.4.3 1.9-1.6-.9-1.6.9.3-1.9-1.4-1.4 1.9-.3L12 7Z"></path>',
  };
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[icon] + "</svg>";
}

function evaluatorMeta(item) {
  const booleanType = String(item.scoreType || "").toLowerCase() === "boolean";
  const type = booleanType ? "布尔" : "数值";
  const range = booleanType ? "0 / 1" : item.scoreRange[0] + "–" + item.scoreRange[1] + " 分";
  return type + " · " + range + " · " + item.variables.length + " 个变量";
}

async function enhanceEvaluators(config) {
  if (!isPath("evals")) {
    cleanupOwned("evaluators");
    return;
  }
  if (/\/evals\/new/.test(window.location.pathname)) {
    cleanupOwned("evaluators");
    return;
  }
  hideDefaultEvaluatorCards();
  if (document.querySelector('[data-te-panel="evaluators"]')) return;
  const data = config.hasC002
    ? await loadJson("/brand/templates/evaluators", LOCAL_EVALUATORS)
    : LOCAL_EVALUATORS;
  const items = (data && data.items) || LOCAL_EVALUATORS.items;
  const html = '<div class="te-empty-wrap te-evaluator-wrap">'
    + '<div class="te-template-heading"><div><h2>从中文模板快速创建</h2><p>选择评测目标，自动生成评分 Prompt 与输出约束。</p></div></div>'
    + '<div class="te-card-grid te-evaluator-grid">'
    + items.map(function (item) {
      return '<article class="te-eval-card">'
        + '<div class="te-eval-card-top"><span class="te-eval-icon">' + evaluatorIcon(item.id) + '</span><span class="te-category-pill">' + escapeHtml(item.category) + "</span></div>"
        + "<h3>" + escapeHtml(item.name) + "</h3><p>" + escapeHtml(item.description) + "</p>"
        + '<footer><span>' + escapeHtml(evaluatorMeta(item)) + '</span><button type="button" data-te-eval="' + escapeHtml(item.id) + '">使用此模板 →</button></footer></article>';
    }).join("")
    + "</div></div>";
  const panel = mountOwned("evaluators", html);
  if (!panel) return;
  panel.addEventListener("click", function (event) {
    const btn = event.target.closest("button[data-te-eval]");
    if (!btn) return;
    const item = items.find(function (row) { return row.id === btn.getAttribute("data-te-eval"); });
    if (!item) return;
    sessionStorage.setItem("te-eval-template", JSON.stringify(item));
    const projectId = projectIdFromPath();
    navigateTo("/project/" + projectId + "/evals/templates/new");
  });
}

function findTraceToolbar() {
  const combo = Array.from(document.querySelectorAll('[role="combobox"], input[placeholder*="例如"], input[placeholder*="e.g."]')).find(function (el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 400 && rect.top > 70 && rect.top < 180 && !el.closest("[data-sidebar]");
  });
  if (!combo) return null;
  let node = combo;
  let best = combo;
  while (node && node.parentElement) {
    const parent = node.parentElement;
    if (parent.tagName === "MAIN" || getComputedStyle(parent).display === "contents") break;
    const rect = node.getBoundingClientRect();
    if (rect.width > 800 && rect.height >= 28 && rect.height <= 80 && rect.top >= 80 && rect.top <= 160) {
      best = node;
    }
    node = parent;
  }
  return best;
}

function enhanceTraces() {
  if (!isPath("traces")) {
    cleanupOwned("traces");
    return;
  }
  const toolbar = findTraceToolbar();
  const existing = document.querySelector('[data-te-panel="traces"]');
  if (existing) {
    syncTraceFilterState(existing);
    const rect = existing.getBoundingClientRect();
    const placed = toolbar && existing.previousElementSibling === toolbar;
    if (placed && rect.top > 80 && rect.top < 250 && rect.left >= 200) return;
    cleanupOwned("traces");
  }
  if (!toolbar) return;
  const html = '<div class="te-pill-row" aria-label="调用链路快捷筛选">'
    + '<button type="button" class="te-pill" data-te-filter="low"><span class="te-filter-dot"></span>低分 (<0.6)</button>'
    + '<button type="button" class="te-pill" data-te-filter="slow"><span class="te-filter-dot"></span>慢响应 (TTFT >2s)</button>'
    + '<button type="button" class="te-pill" data-te-filter="long"><span class="te-filter-dot"></span>高耗时 (>5s)</button>'
    + '<button type="button" class="te-pill" data-te-filter="error"><span class="te-filter-dot"></span>仅看报错</button>'
    + "</div>";
  const panel = mountOwned("traces", html, { after: toolbar });
  if (!panel) return;
  syncTraceFilterState(panel);
  panel.addEventListener("click", function (event) {
    const btn = event.target.closest("[data-te-filter]");
    if (!btn) return;
    traceFilter(btn.getAttribute("data-te-filter"));
  });
}

function hideUpstreamEnvCodeBlocks() {
  document.querySelectorAll("pre, code").forEach(function (node) {
    if (node.closest("[data-te-owned],[data-te-hidden],[role='dialog']")) return;
    const text = String(node.textContent || "");
    if (!/(?:LANGFUSE_SECRET_KEY|LANGFUSE_PUBLIC_KEY|pk-lf-|sk-lf-)/i.test(text)) return;
    let container = node.closest('[class*="group/codesection"]') || node.parentElement || node;
    if (container && (container.querySelector("table, h1, h2, h3") || container.tagName === "MAIN")) {
      container = node.parentElement && !node.parentElement.querySelector("table, h1, h2, h3") ? node.parentElement : node;
    }
    hideNode(container, "true");
  });
}

function enhanceSettings() {
  const onSdkSettings = /^\/project\/[^/]+\/settings(?:\/api-keys)?\/?$/.test(window.location.pathname);
  if (!onSdkSettings) {
    cleanupOwned("settings");
    return;
  }
  hideUpstreamEnvCodeBlocks();
  if (document.querySelector('[data-te-panel="settings"]')) return;
  const origin = window.location.origin;
  const otelCode = [
    'import { NodeSDK } from "@opentelemetry/sdk-node";',
    'import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";',
    'import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";',
    'import { trace } from "@opentelemetry/api";',
    "",
    'const baseUrl = "' + origin + '";',
    "const auth = Buffer.from(`${process.env.TREE_EVAL_PUBLIC_KEY}:${process.env.TREE_EVAL_SECRET_KEY}`).toString(\"base64\");",
    "const redact = (v) => typeof v === \"string\"",
    "  ? v.replace(/\\bsk-[A-Za-z0-9_-]{12,}\\b/g, \"[REDACTED]\") : v;",
    "const processor = new BatchSpanProcessor(new OTLPTraceExporter({",
    "  url: `${baseUrl}/api/public/otel/v1/traces`,",
    '  headers: { Authorization: `Basic ${auth}` },',
    "}));",
    "new NodeSDK({ spanProcessors: [processor] }).start();",
    "",
    "await trace.getTracer(\"agent\").startActiveSpan(\"agent-turn\", async (turn) => {",
    "  const rootObsId = turn.spanContext().spanId;",
    "  turn.setAttribute(\"langfuse.observation.type\", \"agent\");",
    "  turn.setAttribute(\"input.value\", redact(JSON.stringify(task)));",
    "  if (process.env.DSH_LANGFUSE_EXPERIMENT_ID) {",
    "    turn.setAttribute(\"langfuse.experiment.id\", process.env.DSH_LANGFUSE_EXPERIMENT_ID);",
    "    turn.setAttribute(\"langfuse.experiment.name\", process.env.DSH_LANGFUSE_EXPERIMENT_NAME ?? \"default\");",
    "    turn.setAttribute(\"langfuse.experiment.dataset.id\", process.env.DSH_LANGFUSE_EXPERIMENT_DATASET_ID ?? \"\");",
    "    turn.setAttribute(\"langfuse.experiment.item.id\", process.env.DSH_LANGFUSE_EXPERIMENT_ITEM_ID ?? \"\");",
    "    turn.setAttribute(\"langfuse.experiment.item.root_observation_id\", rootObsId);",
    "    turn.setAttribute(\"langfuse.experiment.item.expected_output\", process.env.DSH_LANGFUSE_EXPERIMENT_EXPECTED_OUTPUT_JSON ?? \"{}\");",
    "  }",
    "  await trace.getTracer(\"agent\").startActiveSpan(\"llm-step\", async (gen) => {",
    "    gen.setAttribute(\"langfuse.observation.type\", \"generation\");",
    "    gen.setAttribute(\"gen_ai.request.model\", \"kimi-for-coding\");",
    "    gen.setAttribute(\"gen_ai.usage.input_tokens\", 320);",
    "    gen.setAttribute(\"gen_ai.usage.output_tokens\", 96);",
    "    gen.end();",
    "  });",
    "  turn.end();",
    "  await processor.forceFlush(); // 短生命周期 CLI 退出前务必刷盘",
    "});",
  ].join("\n");
  const expCode = [
    'import { execFileSync } from "node:child_process";',
    "",
    'const host = "' + origin + '";',
    "const auth = Buffer.from(`${process.env.TREE_EVAL_PUBLIC_KEY}:${process.env.TREE_EVAL_SECRET_KEY}`).toString(\"base64\");",
    "const ds = await fetch(`${host}/api/public/v2/datasets/my-benchmark`, { headers: { authorization: `Basic ${auth}` } }).then((r) => r.json());",
    "const items = await fetch(`${host}/api/public/dataset-items?datasetName=${ds.name}`, { headers: { authorization: `Basic ${auth}` } }).then((r) => r.json());",
    "",
    'const expId = "exp-v2-" + Date.now(); // 循环外生成固定实验批次 ID，严禁在循环内打散',
    "for (const item of items.data) {",
    "  execFileSync(\"node\", [\"./my-agent-cli.js\", JSON.stringify(item.input)], {",
    "    env: {",
    "      ...process.env,",
    '      TREE_EVAL_BASE_URL: "' + origin + '",',
    "      DSH_LANGFUSE_EXPERIMENT_ID: expId,",
    '      DSH_LANGFUSE_EXPERIMENT_NAME: "agent-v2-disciplined",',
    "      DSH_LANGFUSE_EXPERIMENT_DATASET_ID: ds.id,",
    "      DSH_LANGFUSE_EXPERIMENT_ITEM_ID: item.id,",
    "      DSH_LANGFUSE_EXPERIMENT_EXPECTED_OUTPUT_JSON: JSON.stringify(item.expectedOutput ?? {}),",
    "      // 子进程根 Span 回调内通过 turn.spanContext().spanId 绑定 langfuse.experiment.item.root_observation_id",
    "    },",
    "  });",
    "}",
  ].join("\n");
  const promptText = [
    "请帮我将当前仓库的 Agent 接入本地 tree_eval 评测工作台（服务地址：" + origin + "）：",
    "1. 使用标准 OpenTelemetry（@opentelemetry/sdk-node + OTLPTraceExporter）指向 " + origin + "/api/public/otel/v1/traces，鉴权密钥从环境变量 TREE_EVAL_PUBLIC_KEY / TREE_EVAL_SECRET_KEY 读取，严禁硬编码；",
    "2. 配置脱敏拦截函数，自动将 key/token/secret/authorization 字段及 sk-* 明文凭据替换为 [REDACTED]；",
    "3. 在不改变任何业务函数返回值的前提下，用 startActiveSpan 包裹四层节点并设置 langfuse.observation.type：入口轮次（\"agent\"）、模型调用（\"generation\"，上报 gen_ai.request.model 与输入输出 Token）、工具执行（\"tool\"）、知识检索（\"retriever\"）；",
    "4. 读取环境变量 DSH_LANGFUSE_EXPERIMENT_ID / NAME / DATASET_ID / ITEM_ID / EXPECTED_OUTPUT_JSON，存在时在根 Span 回调内直接用 turn.spanContext().spanId 绑定 langfuse.experiment.item.root_observation_id，并在进程结束前 await processor.forceFlush()；",
    "5. 在 scripts/ 下生成 ≤20 行拉题跑测脚本，在样本 for 循环外生成固定的 expId，拉取数据集样本并通过环境变量驱动本仓库入口完成自动回归。",
  ].join("\n");
  const heading = Array.from(document.querySelectorAll("h3")).find(function (node) {
    return /项目 API 密钥|Project API Keys/i.test(foldText(node.textContent));
  });
  const host = (heading && heading.closest(".space-y-4")) || pageContentHost();
  const html = '<section class="te-sdk-card" aria-label="Agent 实战接入指南">'
    + '<header><div><h3>Agent 实战接入指南</h3><p>当前服务地址 <code>' + escapeHtml(origin) + "</code> · 支持链路脱敏与实验对比</p></div>"
    + '<div class="te-sdk-tabs" role="tablist" aria-label="接入模板类型">'
    + '<button type="button" role="tab" aria-selected="true" data-te-sdk-tab="otel">OTel 四层埋点与脱敏</button>'
    + '<button type="button" role="tab" aria-selected="false" data-te-sdk-tab="experiment">CLI 环境变量绑实验</button>'
    + '<button type="button" role="tab" aria-selected="false" data-te-sdk-tab="prompt">AI 助手接入提示词</button>'
    + "</div></header>"
    + '<div class="te-sdk-code-wrap"><button type="button" class="te-copy-btn" data-te-sdk-copy>复制代码</button>'
    + '<pre data-te-sdk-code="otel">' + escapeHtml(otelCode) + "</pre>"
    + '<pre data-te-sdk-code="experiment" hidden>' + escapeHtml(expCode) + "</pre>"
    + '<pre data-te-sdk-code="prompt" hidden>' + escapeHtml(promptText) + "</pre></div>"
    + "</section>";
  const panel = mountOwned("settings", html, { host: host, append: true });
  if (!panel) return;
  panel.addEventListener("click", function (event) {
    const tab = event.target.closest("[data-te-sdk-tab]");
    if (tab) {
      const selected = tab.getAttribute("data-te-sdk-tab");
      panel.querySelectorAll("[data-te-sdk-tab]").forEach(function (button) {
        button.setAttribute("aria-selected", button === tab ? "true" : "false");
      });
      panel.querySelectorAll("[data-te-sdk-code]").forEach(function (code) {
        code.hidden = code.getAttribute("data-te-sdk-code") !== selected;
      });
      const copyBtn = panel.querySelector("[data-te-sdk-copy]");
      if (copyBtn) {
        copyBtn.textContent = "复制代码";
        copyBtn.removeAttribute("data-te-copied");
      }
      return;
    }
    const copy = event.target.closest("[data-te-sdk-copy]");
    if (!copy || !navigator.clipboard) return;
    const code = panel.querySelector("[data-te-sdk-code]:not([hidden])");
    navigator.clipboard.writeText(code ? code.textContent : "").then(function () {
      copy.textContent = "已复制";
      copy.setAttribute("data-te-copied", "true");
    });
  });
}

function enhanceExperimentsWorkbench() {
  const path = window.location.pathname.replace(/\/+$/, "");
  const onExperiments = /^\/project\/[^/]+(?:\/datasets\/[^/]+)?\/experiments$/.test(path);
  if (!onExperiments) {
    cleanupOwned("experiments-workbench");
    return;
  }
  const projectId = projectIdFromPath();
  if (!projectId) return;
  if (document.querySelector('[data-te-panel="experiments-workbench"]')) return;

  const q = "?projectId=" + encodeURIComponent(projectId);
  const html = '<section class="te-exp-wb-banner" aria-label="四套账发版门禁直达入口">'
    + '<div class="te-exp-wb-copy">'
    + "<strong>发版准入与工程校准工作台</strong>"
    + "<span>一键核验安全红线一票否决、剥离超时净胜率、业务切片涨跌与双币种有效成本</span>"
    + "</div>"
    + '<div class="te-exp-wb-actions">'
    + '<a class="te-exp-wb-btn te-exp-wb-primary" href="/workbench/reports' + escapeHtml(q) + '">查看四套账准入体检单</a>'
    + '<a class="te-exp-wb-btn" href="/workbench/evaluators' + escapeHtml(q) + '">规则与裁判校准</a>'
    + '<a class="te-exp-wb-btn" href="/workbench/onboarding' + escapeHtml(q) + '">自助接入与体检</a>'
    + "</div>"
    + "</section>";
  mountOwned("experiments-workbench", html);
}

export async function runEmptyStateEnhance(config) {
  try {
    syncEvaluatorPrefill();
    await enhanceDatasets(config);
    await enhanceEvaluators(config);
    enhanceExperimentsWorkbench();
    enhanceTraces();
    enhanceSettings();
  } catch (error) {
    /* silent degrade */
  }
}
