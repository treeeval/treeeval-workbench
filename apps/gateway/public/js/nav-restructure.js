import { hideNode } from "./dom-guard.js";

const GROUPS = {
  eval: { title: "评测中心", start: 10 },
  prompt: { title: "提示词与调试", start: 20 },
  obs: { title: "调用观测", start: 30 },
  bottom: { title: "", start: 90 },
};

const HIDDEN_SUFFIXES = [
  "/llm-connections",
  "/ai-gateway",
  "/skills",
  "/alerts",
  "/users",
  "/dashboards",
  "/widgets",
  "/topics",
];

function pathnameOf(href) {
  try {
    return new URL(href, window.location.origin).pathname.replace(/\/+$/, "") || "/";
  } catch (error) {
    return "";
  }
}

function classify(pathname) {
  if (!pathname) return null;
  if (HIDDEN_SUFFIXES.some(function (suffix) { return pathname.endsWith(suffix) || pathname.indexOf(suffix + "/") !== -1; })) {
    return { hidden: true };
  }
  if (/\/datasets\/runs(?:\/|$)/.test(pathname) || /\/experiments(?:\/|$)/.test(pathname)) {
    return { group: "eval", order: 11, key: "experiments" };
  }
  if (/\/datasets(?:\/|$)/.test(pathname)) return { group: "eval", order: 10, key: "datasets" };
  if (/\/evals(?:\/|$)/.test(pathname)) return { group: "eval", order: 12, key: "evals" };
  if (/\/annotation-queues(?:\/|$)/.test(pathname)) return { group: "eval", order: 13, key: "annotation" };
  if (/\/scores(?:\/|$)/.test(pathname)) return { group: "eval", order: 14, key: "scores" };
  if (/\/prompts(?:\/|$)/.test(pathname)) return { group: "prompt", order: 20, key: "prompts" };
  if (/\/playground(?:\/|$)/.test(pathname)) return { group: "prompt", order: 21, key: "playground" };
  if (/\/traces(?:\/|$)/.test(pathname) || /\/observations(?:\/|$)/.test(pathname)) {
    return { group: "obs", order: 31, key: "traces" };
  }
  if (/\/sessions(?:\/|$)/.test(pathname)) return { group: "obs", order: 32, key: "sessions" };
  if (/\/settings(?:\/|$)/.test(pathname)) return { group: "bottom", order: 90, key: "settings" };
  if (/\/project\/[^/]+$/.test(pathname)) return { group: "obs", order: 30, key: "overview" };
  return null;
}

function itemRoot(anchor) {
  return anchor.closest("[data-sidebar='menu-item']") || anchor.parentElement || anchor;
}

function foldText(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function hideUnclassifiedChrome(content) {
  Array.from(content.querySelectorAll("a[href], button, [data-sidebar='menu-button']")).forEach(function (node) {
    if (node.closest("[data-te-owned='true']")) return;
    const text = foldText(node.textContent);
    if (!text || text.length > 40) return;
    if (/^(帮助与支持|预约交流|Support|Book a call|Star tree_eval|Star Langfuse|查看版本发布)$/i.test(text)) {
      hideNode(itemRoot(node), "nav");
    }
  });
  Array.from(content.children).forEach(function (child) {
    if (child.getAttribute("data-sidebar")) return;
    if (child.getAttribute("data-te-owned") === "true") return;
    if (child.classList.contains("flex-1")) {
      child.style.setProperty("order", "80");
      return;
    }
    const text = foldText(child.textContent);
    if (/star (langfuse|tree_eval)|github|查看版本发布|v\d+\.\d+/i.test(text) || !text) {
      hideNode(child, "nav");
    }
  });
}

function resolveSidebarProjectId(content) {
  const pathMatch = window.location.pathname.match(/\/project\/([^/]+)/);
  if (pathMatch && pathMatch[1]) return pathMatch[1];
  const projectAnchor = content.querySelector('a[href*="/project/"]');
  if (projectAnchor) {
    const hrefMatch = String(projectAnchor.getAttribute("href") || "").match(/\/project\/([^/?#]+)/);
    if (hrefMatch && hrefMatch[1]) return hrefMatch[1];
  }
  return "";
}

function mountWorkbenchNavLinks(content) {
  const projectId = resolveSidebarProjectId(content);
  if (!projectId) {
    content.querySelectorAll("[data-te-wb-nav]").forEach(function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
    return;
  }

  const WB_NAV_ICONS = {
    onboarding:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    evaluators:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/></svg>',
    reports:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m9 15 2 2 4-4"/></svg>',
  };

  const specs = [
    { key: "onboarding", label: "接入与体检", order: 15, path: "/workbench/onboarding" },
    { key: "evaluators", label: "规则与校准", order: 16, path: "/workbench/evaluators" },
    { key: "reports", label: "准入体检单", order: 17, path: "/workbench/reports" },
  ];

  specs.forEach(function (spec) {
    const href = spec.path + "?projectId=" + encodeURIComponent(projectId);
    let link = content.querySelector('[data-te-wb-nav="' + spec.key + '"]');
    if (!link) {
      link = document.createElement("a");
      link.setAttribute("data-te-owned", "true");
      link.setAttribute("data-te-panel", "sidebar-wb-" + spec.key);
      link.setAttribute("data-te-wb-nav", spec.key);
      link.setAttribute("data-sidebar", "menu-button");
      link.className = "te-wb-sidebar-link";
      link.innerHTML = (WB_NAV_ICONS[spec.key] || "") + "<span>" + spec.label + "</span>";
      content.appendChild(link);
    }
    if (link.getAttribute("href") !== href) {
      link.setAttribute("href", href);
    }
    link.style.setProperty("order", String(spec.order));
  });
}

export function runNavRestructure() {
  const content = document.querySelector("[data-sidebar='content']");
  if (!content) return;
  content.setAttribute("data-te-nav-ready", "true");

  document.querySelectorAll("[data-sidebar='group-label']").forEach(function (label) {
    hideNode(label, "nav-label");
  });

  content.querySelectorAll("[data-te-nav-leader], [data-te-nav-group]").forEach(function (node) {
    node.removeAttribute("data-te-nav-leader");
    node.removeAttribute("data-te-nav-group");
  });

  const leaders = {};
  const anchors = content.querySelectorAll("a[href]");
  anchors.forEach(function (anchor) {
    if (anchor.closest("[data-te-owned='true']")) return;
    const path = pathnameOf(anchor.getAttribute("href"));
    const mapped = classify(path);
    const root = itemRoot(anchor);
    if (!mapped) {
      const text = String(anchor.textContent || "");
      if (/go to|book a call|support|upgrade plan|cloud status|ai gateway/i.test(text)) {
        hideNode(root, "nav");
      }
      return;
    }
    if (mapped.hidden) {
      hideNode(root, "nav");
      return;
    }
    root.setAttribute("data-te-nav-item", mapped.key);
    root.style.setProperty("--te-order", String(mapped.order));
    anchor.style.setProperty("order", String(mapped.order));
    const button = root.querySelector("[data-sidebar='menu-button']");
    if (button) button.style.setProperty("order", String(mapped.order));
    if (mapped.group === "bottom") root.setAttribute("data-te-nav-bottom", "true");
    if (!leaders[mapped.group] || mapped.order < leaders[mapped.group].order) {
      leaders[mapped.group] = { root: root, order: mapped.order };
    }
  });

  Object.keys(GROUPS).forEach(function (group) {
    const meta = GROUPS[group];
    const leader = leaders[group];
    if (!leader) return;
    leader.root.setAttribute("data-te-nav-leader", group);
    leader.root.setAttribute("data-te-nav-group", meta.title);
  });

  mountWorkbenchNavLinks(content);
  hideUnclassifiedChrome(content);

  document.querySelectorAll("[data-sidebar='footer'] a[href], [data-sidebar='footer'] button").forEach(function (node) {
    const href = node.getAttribute("href") || "";
    const text = String(node.textContent || "");
    if (/github\.com\/langfuse|langfuse\.com|cal\.com/i.test(href) || /v\d+\.\d+|oss|帮助与支持|预约交流/i.test(text)) {
      hideNode(node.closest("div,button,a,li") || node, "nav");
    }
  });
}
