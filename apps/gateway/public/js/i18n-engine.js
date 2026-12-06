import { hideNode, isSkipTranslateZone } from "./dom-guard.js";

function fold(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function brandReplace(text) {
  return String(text || "")
    .replace(/Langfuse/g, "tree_eval")
    .replace(/langfuse/g, "tree_eval")
    .replace(/知微观测/g, "tree_eval");
}

const MONTHS = {
  Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6,
  Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12,
};

function translateDynamicLabel(key) {
  const date = key.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),\s+(\d{1,2}):(\d{2})\s+(AM|PM)$/i);
  if (date) {
    const month = MONTHS[date[1][0].toUpperCase() + date[1].slice(1).toLowerCase()];
    let hour = Number(date[3]);
    if (/pm/i.test(date[5]) && hour !== 12) hour += 12;
    if (/am/i.test(date[5]) && hour === 12) hour = 0;
    return month + "月" + Number(date[2]) + "日 " + String(hour).padStart(2, "0") + ":" + date[4];
  }
  const time = key.match(/^(\d{1,2}):(\d{2}):(\d{2})\s+(AM|PM)$/i);
  if (time) {
    let hour = Number(time[1]);
    if (/pm/i.test(time[4]) && hour !== 12) hour += 12;
    if (/am/i.test(time[4]) && hour === 12) hour = 0;
    return String(hour).padStart(2, "0") + ":" + time[2] + ":" + time[3];
  }
  const aggregate = key.match(/^(ERROR|DEFAULT)\s*\(\s*(?:Sum|合计)\s*:\s*([\d,]+)\)$/i);
  if (aggregate) return (aggregate[1].toUpperCase() === "ERROR" ? "错误" : "默认") + " (总计: " + aggregate[2] + ")";
  const summed = key.match(/^(.+?)\s*\(\s*(?:Sum|合计)\s*:\s*([^()]+?)\s*\)$/i);
  if (summed) return summed[1] + "（合计: " + summed[2] + "）";
  const source = key.match(/^(.*)\s*\((api|eval|annotation)\)$/i);
  if (source) {
    const labels = { api: "API", eval: "自动评估", annotation: "人工标注" };
    return source[1].replace(/\s+$/g, "") + "（" + labels[source[2].toLowerCase()] + "）";
  }
  return null;
}

const CELL_ENUM_TEXTS = new Set(["No expiration", "Active"]);
const CELL_BUTTON_TEXTS = new Set(["Process queue"]);
const SELECT_OPTION_TEXTS = new Set(["Numeric", "Boolean", "Categorical"]);
const EDITOR_PLACEHOLDER_TEXTS = new Set([
  "Enter a system message here.",
  "Enter a user message here.",
]);

function compilePatterns(patterns) {
  if (!Array.isArray(patterns)) return [];
  return patterns.map(function (item) {
    try {
      return {
        regex: new RegExp(item.pattern || item.match, "g"),
        replace: item.replace,
      };
    } catch (error) {
      return null;
    }
  }).filter(Boolean);
}

export async function createI18nEngine(config) {
  const dict = { exact: {}, titles: {}, placeholders: {}, patterns: [] };
  const urls = ["/brand/i18n/dictionary.json"];

  for (let i = 0; i < urls.length; i += 1) {
    try {
      const res = await fetch(urls[i], { cache: "no-cache" });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.exact) {
        dict.exact = data.exact || {};
        dict.titles = data.titles || {};
        dict.placeholders = data.placeholders || {};
        dict.patterns = compilePatterns(data.patterns || []);
      } else if (data && typeof data === "object") {
        dict.exact = data;
      }
      break;
    } catch (error) {
      /* keep local fallback */
    }
  }

  function translate(text, bucket) {
    const raw = String(text || "");
    const key = fold(raw);
    if (!key || key.length > 1000) return null;
    const table = bucket || dict.exact;
    if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
    if (Object.prototype.hasOwnProperty.call(dict.exact, key)) return dict.exact[key];
    const dynamic = translateDynamicLabel(key);
    if (dynamic) return dynamic;
    for (let i = 0; i < dict.patterns.length; i += 1) {
      const item = dict.patterns[i];
      item.regex.lastIndex = 0;
      if (item.regex.test(key)) {
        item.regex.lastIndex = 0;
        return key.replace(item.regex, item.replace);
      }
    }
    if (/langfuse/i.test(raw) || /知微观测/.test(raw)) return brandReplace(raw);
    return null;
  }

  function applyTextNodes() {
    if (!document.body) return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      const raw = node.nodeValue || "";
      if (/^Loading\s*\.?\.?\.?$/i.test(fold(raw))) return;
      const key = fold(raw);
      const inCell = !!(node.parentElement && node.parentElement.closest("td,[role='cell'],[role='gridcell']"));
      const emptyCell = key === "No results." || key === "No results";
      const enumCell = inCell && CELL_ENUM_TEXTS.has(key);
      const sourceCell = inCell && /\((api|eval|annotation)\)$/i.test(key);
      const cellButton = inCell && CELL_BUTTON_TEXTS.has(key) && !!node.parentElement.closest("button,a");
      const selectOption = SELECT_OPTION_TEXTS.has(key) && !!node.parentElement.closest("option,[role='option']");
      const editorPlaceholder = EDITOR_PLACEHOLDER_TEXTS.has(key) && !!node.parentElement.closest(".cm-placeholder");
      const viewPermissions = key === "View"
        && !!node.parentElement
        && !!node.parentElement.closest("button")
        && /^View\s+\d+\s+(permissions|项权限)/.test(fold(node.parentElement.textContent));
      if (isSkipTranslateZone(node)) {
        if (!enumCell && !sourceCell && !cellButton && !selectOption && !editorPlaceholder && !(inCell && emptyCell)) return;
      }
      const next = viewPermissions ? "查看" : translate(raw, editorPlaceholder ? dict.placeholders : undefined);
      if (next && fold(next) !== fold(raw)) node.nodeValue = next;
    });
  }

  function tidyOrphanArticles() {
    document.querySelectorAll("span").forEach(function (el) {
      if (el.children.length || el.closest("[data-te-owned],[data-te-hidden]")) return;
      const text = fold(el.textContent);
      if (text !== "a" && text !== "an") return;
      const prev = el.previousElementSibling;
      if (!prev) return;
      const prevText = fold(prev.textContent);
      if (prevText !== "返回" && prevText !== "Return") return;
      hideNode(el, "orphan-article");
    });
  }

  function tidyFacetEmptyStates() {
    if (!document.body) return;
    if (document.body.textContent.indexOf("names found in the given time range") === -1) return;
    const candidates = Array.from(document.querySelectorAll("p,div,span")).filter(function (el) {
      if (el.closest("[data-te-owned],[data-te-hidden],td,[role='cell'],[role='gridcell'],code,pre,.cm-editor")) return false;
      return /^No \w+ names found in the given time range\.$/.test(fold(el.textContent));
    });
    if (!candidates.length) return;
    candidates.sort(function (a, b) {
      return a.querySelectorAll("*").length - b.querySelectorAll("*").length;
    });
    const el = candidates[0];
    const textNodes = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    if (!textNodes.length) return;
    textNodes[0].nodeValue = "该时间范围内未找到相关观测名称。";
    textNodes.slice(1).forEach(function (node) { node.nodeValue = ""; });
  }

  function applySplitTextLabels() {
    document.querySelectorAll("span[title],span[data-state],span.whitespace-nowrap").forEach(function (el) {
      if (el.children.length || el.closest("td,[role='cell'],[role='gridcell'],code,pre,.cm-editor,.monaco-editor,[data-te-owned]")) return;
      const textNodes = Array.from(el.childNodes).filter(function (node) { return node.nodeType === Node.TEXT_NODE; });
      if (textNodes.length < 2) return;
      const raw = el.textContent || "";
      const next = translate(raw);
      if (!next || fold(next) === fold(raw)) return;
      textNodes[0].nodeValue = next;
      textNodes.slice(1).forEach(function (node) { node.nodeValue = ""; });
    });
  }

  function applyAttributes() {
    document.querySelectorAll("[placeholder],[aria-label],[title]").forEach(function (el) {
      if (el.closest("[data-te-owned],code,pre,.cm-editor,.monaco-editor")) return;
      ["placeholder", "aria-label", "title"].forEach(function (attr) {
        const value = el.getAttribute(attr);
        if (!value) return;
        const table = attr === "placeholder" ? dict.placeholders : dict.exact;
        const next = translate(value, table);
        if (next && next !== value) el.setAttribute(attr, next);
      });
    });
  }

  function applyTitle() {
    const current = document.title || "";
    const exact = dict.titles[current] || dict.titles[fold(current)];
    if (exact) {
      document.title = exact;
      return;
    }
    const parts = current.split("|");
    if (parts.length >= 2) {
      const left = translate(parts[0]);
      const right = brandReplace(parts.slice(1).join("|")).replace(/^\s+|\s+$/g, "");
      document.title = (left || brandReplace(parts[0]).trim()) + " | " + right.replace(/Langfuse/gi, "tree_eval");
      return;
    }
    if (/langfuse/i.test(current)) document.title = brandReplace(current);
    document.documentElement.lang = "zh-CN";
    const site = document.querySelector("meta[property='og:site_name']");
    if (site) site.setAttribute("content", "tree_eval");
  }

  function tidyEnvironmentHints() {
    const hints = Array.from(document.querySelectorAll("div,aside,section")).filter(function (el) {
      const t = fold(el.textContent);
      if (!/环境标签/.test(t)) return false;
      if (el.querySelector("table,[data-sidebar]")) return false;
      return t.length < 40;
    });
    hints.forEach(function (hint) {
      hideNode(hint, "environment-hint");
    });
  }

  function normalizePagination() {
    document.querySelectorAll("button").forEach(function (nextButton) {
      if (!/下一页|Next page/i.test(fold(nextButton.textContent))) return;
      const controls = nextButton.parentElement;
      const host = controls && controls.parentElement;
      if (!controls || !host) return;
      const nativeLabel = controls.previousElementSibling;
      if (!nativeLabel) return;
      const nativeText = fold(nativeLabel.textContent);
      const pageInput = nativeLabel.querySelector('input[type="number"]');
      let currentPage = pageInput ? Number(pageInput.value || pageInput.getAttribute("value")) : 0;
      let totalPages = pageInput ? Number(pageInput.max || pageInput.getAttribute("max")) : 0;
      if (!currentPage) {
        const currentMatch = nativeText.match(/(?:第\s*)?(\d+)\s*页?/);
        if (currentMatch) currentPage = Number(currentMatch[1]);
      }
      if (!totalPages) {
        const pageCountMatch = nativeText.match(/(?:of|共)\s*(\d+)/i);
        if (pageCountMatch) totalPages = Number(pageCountMatch[1]);
      }
      const paginationRoot = host.parentElement;
      if (!paginationRoot) return;
      const rootText = fold(paginationRoot.textContent);
      const totalMatch = rootText.match(/Total\s*[≈~]?\s*(\d+)/i) || rootText.match(/共\s*[≈~]\s*(\d+)\s*条/) || rootText.match(/合计\s*[≈~]?\s*(\d+)/);
      const pageSizeControl = paginationRoot.querySelector('[role="combobox"]');
      const pageSizeMatch = pageSizeControl && fold(pageSizeControl.textContent).match(/\d+/);
      if (!totalPages && totalMatch && pageSizeMatch) {
        totalPages = Math.max(1, Math.ceil(Number(totalMatch[1]) / Number(pageSizeMatch[0])));
      }
      if (!currentPage || !totalPages) return;
      const labelText = "第 " + currentPage + " 页 / 共 " + totalPages + " 页";
      let label = host.querySelector('[data-te-pagination-label="true"]');
      if (!label) {
        label = document.createElement("span");
        label.className = "te-pagination-label";
        label.setAttribute("data-te-owned", "true");
        label.setAttribute("data-te-pagination-label", "true");
        host.insertBefore(label, nativeLabel);
      }
      if (label.textContent !== labelText) label.textContent = labelText;
      host.setAttribute("data-te-pagination", "true");
      hideNode(nativeLabel, "pagination-native");
    });
  }

  function apply() {
    applyTitle();
    applyTextNodes();
    applySplitTextLabels();
    tidyOrphanArticles();
    tidyFacetEmptyStates();
    tidyEnvironmentHints();
    applyAttributes();
    normalizePagination();
  }

  return { apply: apply, translate: translate };
}
