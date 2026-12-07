const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" width="24" height="24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#1668DC"/><circle cx="18" cy="5" r="2.2" fill="#FFFFFF"/><circle cx="6" cy="12" r="2.2" fill="#FFFFFF"/><circle cx="18" cy="19" r="2.2" fill="#FFFFFF"/><path d="M8.4 10.6L15.6 6.5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/><path d="M8.4 13.4L15.6 17.5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/></svg>';

const NAV_ICONS = {
  datasets:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>',
  experiments:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v7.31"/><path d="M14 9.3V2"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.52 16h12.96"/></svg>',
  evals:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>',
  annotation:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/></svg>',
  scores:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="m9 12 2 2 4-4"/></svg>',
  onboarding:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
  evaluators:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/></svg>',
  reports:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m9 15 2 2 4-4"/></svg>',
  prompts:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>',
  playground:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
  overview:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
  traces:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12h-8"/><path d="M21 6H8"/><path d="M21 18h-8"/><path d="M3 6v4c0 1.1.9 2 2 2h3"/><path d="M3 10v6c0 1.1.9 2 2 2h3"/></svg>',
  sessions:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  settings:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
};

const PAGE_META = {
  onboarding: {
    key: "onboarding",
    title: "接入与体检 · tree_eval",
    heading: "业务 Agent 自助接入与证据链体检台",
    subtitle: "单接口幂等冷启动、双语言单文件探针定制、百万 Token 单价自动换算与 6 项调用树红绿灯实时体检",
    scriptPath: "/workbench/static/onboarding.js",
  },
  evaluators: {
    key: "evaluators",
    title: "规则与校准 · tree_eval",
    heading: "轨迹硬规则与国产裁判校准中心",
    subtitle: "沙箱与工具轨迹毫秒级试跑、根观测点时间戳幂等写分、P0 红线自动入队与科恩 Kappa 阈值校准矩阵",
    scriptPath: "/workbench/static/evaluators.js",
  },
  reports: {
    key: "reports",
    title: "准入体检单 · tree_eval",
    heading: "四套账准入与切片门禁报告",
    subtitle: "P0 安全红线一票否决、工程异常剥离净胜率、业务切片退步筛选与人民币美元双币种效能台账",
    scriptPath: "/workbench/static/reports.js",
  },
};

export function escapeHtmlText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function serializeSafeInlineJson(payload) {
  return JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function getWorkbenchPageMeta(pageKey) {
  return PAGE_META[pageKey] || null;
}

function renderDemoTourBar({ pid, activeKey }) {
  const safePid = encodeURIComponent(pid || "dsh-kimi-demo");
  const isDsh = !pid || pid === "dsh-kimi-demo";
  const passHref = isDsh
    ? `/workbench/reports?projectId=${safePid}&baselineExp=dsh-kimi-v1-baseline&candidateExp=dsh-kimi-v2-disciplined`
    : `/workbench/reports?projectId=${safePid}`;
  const blockHref = isDsh
    ? `/workbench/reports?projectId=${safePid}&baselineExp=dsh-kimi-v2-disciplined&candidateExp=dsh-kimi-v1-baseline`
    : `/workbench/reports?projectId=${safePid}`;
  const steps = [
    { key: "datasets", label: "01. 数据集管理", href: `/project/${safePid}/datasets` },
    { key: "evaluators", label: "02. 规则与裁判校准", href: `/workbench/evaluators?projectId=${safePid}` },
    { key: "reports", label: "03. 四本账放行 (PASS)", href: passHref },
    { key: "reports-block", label: "04. P0 红线阻断拦截 (BLOCK)", href: blockHref },
    { key: "traces", label: "05. 真实链路瀑布流", href: `/project/${safePid}/traces` },
    { key: "onboarding", label: "06. 15行接入与体检", href: `/workbench/onboarding?projectId=${safePid}` },
  ];
  const linksHtml = steps
    .map((s) => {
      const isAct = activeKey === s.key;
      const style = isAct
        ? "background:#eef5ff;color:#1668dc;font-weight:600;border-color:#b8d4ff;"
        : "background:#f7f8fa;color:#4e5969;border-color:#e5e6eb;";
      return `<a href="${escapeHtmlText(s.href)}" style="display:inline-flex;align-items:center;height:30px;padding:0 12px;border-radius:6px;border:1px solid;font-size:12px;text-decoration:none;white-space:nowrap;${style}">${escapeHtmlText(s.label)}</a>`;
    })
    .join("");
  return `<section aria-label="免 Docker 离线沙盒体验导览" style="background:#ffffff;border:1px solid #e5e6eb;border-radius:8px;padding:10px 14px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
    <div style="font-size:12px;color:#4e5969;white-space:nowrap;">
      <strong style="color:#1d2129;">免 Docker 实测回放沙盒</strong>
      <span aria-hidden="true"> · </span>
      <span>内置 Kimi 8 题 18 条真实脱敏轨迹与四本账门禁</span>
    </div>
    <nav aria-label="核心评测流程快捷切换" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
      ${linksHtml}
    </nav>
  </section>`;
}

export function renderUnifiedShellHtml({
  pageKey,
  title,
  breadcrumbSection = "评测中心",
  heading,
  subtitle,
  scriptPath,
  config,
  auth,
  activeProject,
  activeWbKey = "",
  activeNativeKey = "",
  activeTourKey = "",
  extraBootstrap = {},
}) {
  const pid = activeProject?.id || "";
  const projects = Array.isArray(auth?.projects) ? auth.projects : [];
  const bootstrapState = {
    pageKey,
    demoMode: Boolean(config.demoMode),
    brandName: config.brandName || "tree_eval",
    publicOrigin: config.publicOrigin || "",
    user: auth?.user
      ? {
          name: auth.user.name || "评测成员",
          email: auth.user.email || "",
        }
      : null,
    organizations: auth?.organizations || [],
    projects,
    activeProject: activeProject || null,
    ...extraBootstrap,
  };

  const projectOptionsHtml =
    projects.length > 0
      ? projects
          .map(
            (proj) =>
              `<option value="${escapeHtmlText(proj.id)}"${proj.id === pid ? " selected" : ""}>${escapeHtmlText(proj.name)}</option>`,
          )
          .join("")
      : `<option value="">暂无项目（可在右侧新建）</option>`;

  const nativeLink = (suffix) =>
    pid ? `/project/${encodeURIComponent(pid)}${suffix}` : "/";
  const wbLink = (sub) =>
    pid ? `/workbench/${sub}?projectId=${encodeURIComponent(pid)}` : `/workbench/${sub}`;

  const orgName = auth?.organizations?.[0]?.name || config.brandName || "tree_eval";

  const renderNavItem = ({ href, icon, label, wbKey = "", nativeKey = "" }) => {
    const active = Boolean(
      (wbKey && activeWbKey === wbKey) || (nativeKey && activeNativeKey === nativeKey),
    );
    const wbAttr = wbKey ? ` data-te-wb-nav="${escapeHtmlText(wbKey)}"` : "";
    const ariaCurrent = active ? ' aria-current="page"' : "";
    return `<a href="${escapeHtmlText(href)}" class="wb-nav-item${active ? " is-active" : ""}"${wbAttr}${ariaCurrent}>${icon}<span>${escapeHtmlText(label)}</span></a>`;
  };

  const tourHtml = config.demoMode
    ? renderDemoTourBar({ pid, activeKey: activeTourKey || activeWbKey || activeNativeKey })
    : "";

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtmlText(title)}</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/brand/css/tokens.css" />
  <link rel="stylesheet" href="/workbench/static/workbench.css" />
</head>
<body>
  <div class="wb-layout" data-te-owned="true" data-wb-page="${escapeHtmlText(pageKey)}">
    <aside class="wb-sidebar" data-sidebar="sidebar" aria-label="知微工作台主导航">
      <div class="wb-brand-row">
        <a href="${escapeHtmlText(nativeLink(""))}" class="wb-brand-link">
          ${LOGO_SVG}
          <strong class="wb-brand-title">${escapeHtmlText(config.brandName || "tree_eval")}</strong>
        </a>
      </div>
      <div class="wb-org-row">
        <div class="wb-org-pill" title="${escapeHtmlText(orgName)}">
          <span class="wb-org-name">${escapeHtmlText(orgName)}</span>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>
        </div>
      </div>
      <nav class="wb-nav" aria-label="模块导航">
        <div class="wb-nav-section">
          <div class="wb-nav-group-title">评测中心</div>
          ${renderNavItem({ href: nativeLink("/datasets"), icon: NAV_ICONS.datasets, label: "数据集", nativeKey: "datasets" })}
          ${renderNavItem({ href: nativeLink("/experiments"), icon: NAV_ICONS.experiments, label: "评测实验", nativeKey: "experiments" })}
          ${renderNavItem({ href: nativeLink("/evals"), icon: NAV_ICONS.evals, label: "自动评估器", nativeKey: "evals" })}
          ${renderNavItem({ href: nativeLink("/annotation-queues"), icon: NAV_ICONS.annotation, label: "人工标注", nativeKey: "annotation-queues" })}
          ${renderNavItem({ href: nativeLink("/scores"), icon: NAV_ICONS.scores, label: "评分记录", nativeKey: "scores" })}
          ${renderNavItem({ href: wbLink("onboarding"), icon: NAV_ICONS.onboarding, label: "接入与体检", wbKey: "onboarding" })}
          ${renderNavItem({ href: wbLink("evaluators"), icon: NAV_ICONS.evaluators, label: "规则与校准", wbKey: "evaluators" })}
          ${renderNavItem({ href: wbLink("reports"), icon: NAV_ICONS.reports, label: "准入体检单", wbKey: "reports" })}
        </div>
        <div class="wb-nav-section">
          <div class="wb-nav-group-title">提示词与调试</div>
          ${renderNavItem({ href: nativeLink("/prompts"), icon: NAV_ICONS.prompts, label: "提示词管理", nativeKey: "prompts" })}
          ${renderNavItem({ href: nativeLink("/playground"), icon: NAV_ICONS.playground, label: "在线调试", nativeKey: "playground" })}
        </div>
        <div class="wb-nav-section">
          <div class="wb-nav-group-title">调用观测</div>
          ${renderNavItem({ href: nativeLink(""), icon: NAV_ICONS.overview, label: "总览看板", nativeKey: "overview" })}
          ${renderNavItem({ href: nativeLink("/traces"), icon: NAV_ICONS.traces, label: "调用链路", nativeKey: "traces" })}
          ${renderNavItem({ href: nativeLink("/sessions"), icon: NAV_ICONS.sessions, label: "多轮会话", nativeKey: "sessions" })}
        </div>
        <div class="wb-nav-bottom">
          ${renderNavItem({ href: nativeLink("/settings"), icon: NAV_ICONS.settings, label: "项目设置", nativeKey: "settings" })}
        </div>
      </nav>
    </aside>
    <div class="wb-main-wrap">
      <header class="wb-topbar">
        <div class="wb-breadcrumb">
          <select id="wb-project-select" class="wb-project-select" aria-label="切换当前评测项目">
            ${projectOptionsHtml}
          </select>
          <span aria-hidden="true">/</span>
          <span>${escapeHtmlText(breadcrumbSection)}</span>
          <span aria-hidden="true">/</span>
          <strong>${escapeHtmlText(heading)}</strong>
        </div>
        <div class="wb-topbar-actions" id="wb-topbar-actions">
          <a href="${escapeHtmlText(nativeLink("/experiments"))}" class="wb-btn wb-btn-ghost">返回评测实验</a>
          <span class="wb-topbar-user" title="${escapeHtmlText(auth?.user?.email || "")}">${escapeHtmlText(auth?.user?.name || "评测管理员")}</span>
        </div>
      </header>
      <main class="wb-content" id="wb-app-root">
        ${tourHtml}
        <section class="wb-hero">
          <div>
            <h1 class="wb-page-title">${escapeHtmlText(heading)}</h1>
            <p class="wb-page-subtitle">${escapeHtmlText(subtitle)}</p>
          </div>
          <div id="wb-hero-extra" class="wb-hero-extra"></div>
        </section>
        <div id="wb-module-mount" class="wb-module-mount" aria-live="polite">
          <div class="wb-skeleton-card">正在加载工作台数据，请稍候…</div>
        </div>
      </main>
    </div>
  </div>
  <script id="wb-bootstrap-data" type="application/json">${serializeSafeInlineJson(bootstrapState)}</script>
  <script type="module" src="${escapeHtmlText(scriptPath)}"></script>
</body>
</html>`;
}

export function renderWorkbenchHtml({ pageKey, config, auth, activeProject, activeTourKey = "" }) {
  const meta = getWorkbenchPageMeta(pageKey);
  if (!meta) {
    throw new Error(`未知工作台页面: ${pageKey}`);
  }
  return renderUnifiedShellHtml({
    pageKey: meta.key,
    title: meta.title,
    breadcrumbSection: "评测中心",
    heading: meta.heading,
    subtitle: meta.subtitle,
    scriptPath: meta.scriptPath,
    config,
    auth,
    activeProject,
    activeWbKey: meta.key,
    activeTourKey: activeTourKey || meta.key,
  });
}
