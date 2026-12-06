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

export function renderWorkbenchHtml({ pageKey, config, auth, activeProject }) {
  const meta = getWorkbenchPageMeta(pageKey);
  if (!meta) {
    throw new Error(`未知工作台页面: ${pageKey}`);
  }

  const pid = activeProject?.id || "";
  const projects = Array.isArray(auth?.projects) ? auth.projects : [];
  const bootstrapState = {
    pageKey: meta.key,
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

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtmlText(meta.title)}</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/brand/css/tokens.css" />
  <link rel="stylesheet" href="/workbench/static/workbench.css" />
</head>
<body>
  <div class="wb-layout" data-te-owned="true" data-wb-page="${escapeHtmlText(meta.key)}">
    <aside class="wb-sidebar" data-sidebar="sidebar" aria-label="知微工作台主导航">
      <div class="wb-brand-row">
        <a href="${escapeHtmlText(nativeLink(""))}" class="wb-brand-link">
          <img src="/icon.svg" alt="知微徽标" width="22" height="22" referrerPolicy="no-referrer" />
          <span class="wb-brand-title">${escapeHtmlText(config.brandName || "tree_eval")}</span>
        </a>
      </div>

      <div class="wb-project-box">
        <label for="wb-project-select" class="wb-project-label">当前评测项目</label>
        <select id="wb-project-select" class="wb-project-select" aria-label="切换当前评测项目">
          ${projectOptionsHtml}
        </select>
      </div>

      <nav class="wb-nav" aria-label="模块导航">
        <div class="wb-nav-section">
          <div class="wb-nav-group-title">评测中心 · 特色工作台</div>
          <a href="${escapeHtmlText(wbLink("onboarding"))}" class="wb-nav-item${meta.key === "onboarding" ? " is-active" : ""}" ${meta.key === "onboarding" ? 'aria-current="page"' : ""}>
            <span>接入与体检</span>
          </a>
          <a href="${escapeHtmlText(wbLink("evaluators"))}" class="wb-nav-item${meta.key === "evaluators" ? " is-active" : ""}" ${meta.key === "evaluators" ? 'aria-current="page"' : ""}>
            <span>规则与校准</span>
          </a>
          <a href="${escapeHtmlText(wbLink("reports"))}" class="wb-nav-item${meta.key === "reports" ? " is-active" : ""}" ${meta.key === "reports" ? 'aria-current="page"' : ""}>
            <span>准入体检单</span>
          </a>
        </div>

        <div class="wb-nav-section">
          <div class="wb-nav-group-title">原生评测资产</div>
          <a href="${escapeHtmlText(nativeLink("/datasets"))}" class="wb-nav-item">
            <span>评测数据集</span>
          </a>
          <a href="${escapeHtmlText(nativeLink("/experiments"))}" class="wb-nav-item">
            <span>评测实验对比</span>
          </a>
          <a href="${escapeHtmlText(nativeLink("/annotation-queues"))}" class="wb-nav-item">
            <span>人工复核队列</span>
          </a>
          <a href="${escapeHtmlText(nativeLink("/prompts"))}" class="wb-nav-item">
            <span>提示词仓库</span>
          </a>
        </div>

        <div class="wb-nav-section">
          <div class="wb-nav-group-title">调用观测与配置</div>
          <a href="${escapeHtmlText(nativeLink(""))}" class="wb-nav-item">
            <span>总览看板</span>
          </a>
          <a href="${escapeHtmlText(nativeLink("/traces"))}" class="wb-nav-item">
            <span>调用链路瀑布流</span>
          </a>
          <a href="${escapeHtmlText(nativeLink("/sessions"))}" class="wb-nav-item">
            <span>多轮会话追踪</span>
          </a>
          <a href="${escapeHtmlText(nativeLink("/settings"))}" class="wb-nav-item">
            <span>项目设置</span>
          </a>
        </div>
      </nav>

      <div class="wb-sidebar-footer">
        <div class="wb-user-name">${escapeHtmlText(auth?.user?.name || "评测管理员")}</div>
        <div class="wb-user-email">${escapeHtmlText(auth?.user?.email || "")}</div>
      </div>
    </aside>

    <div class="wb-main-wrap">
      <header class="wb-topbar">
        <div class="wb-breadcrumb">
          <span>评测中心</span>
          <span aria-hidden="true">/</span>
          <strong>${escapeHtmlText(meta.heading)}</strong>
        </div>
        <div class="wb-topbar-actions" id="wb-topbar-actions">
          <a href="${escapeHtmlText(nativeLink("/experiments"))}" class="wb-btn wb-btn-ghost">返回评测实验</a>
        </div>
      </header>

      <main class="wb-content" id="wb-app-root">
        <section class="wb-hero">
          <div>
            <h1 class="wb-page-title">${escapeHtmlText(meta.heading)}</h1>
            <p class="wb-page-subtitle">${escapeHtmlText(meta.subtitle)}</p>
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
  <script type="module" src="${escapeHtmlText(meta.scriptPath)}"></script>
</body>
</html>`;
}
