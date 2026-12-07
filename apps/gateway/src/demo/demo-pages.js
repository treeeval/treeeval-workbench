import { fetchSessionContext, resolveDefaultProject } from "../workbench/auth.js";
import { escapeHtmlText, renderUnifiedShellHtml } from "../workbench/html-shell.js";

const NATIVE_VIEW_META = {
  overview: {
    section: "调用观测",
    heading: "评测与观测总览看板",
    subtitle: "汇总当前项目的真实回放数据集、双版本对比实验、工具调用链路与 P0 安全红线复核进度",
  },
  datasets: {
    section: "评测中心",
    heading: "评测数据集管理",
    subtitle: "浏览与检索评测样本、在线新增用例、一键导入中文客服/Agent 模板或导出 UTF-8 CSV",
  },
  experiments: {
    section: "评测中心",
    heading: "评测实验对比",
    subtitle: "汇总多版本 Agent 实验运行记录，一键进入四本账准入体检单核验发版放行或红线阻断",
  },
  evals: {
    section: "评测中心",
    heading: "自动评估器配置",
    subtitle: "管理中文 LLM-as-a-Judge 裁判模板与评分量表，支持启停规则与在线新建自定义裁判",
  },
  "annotation-queues": {
    section: "评测中心",
    heading: "人工标注与 P0 红线复核",
    subtitle: "集中复核触发路径越界、环境变量探测或沙箱失败的高危链路并归档签核结论",
  },
  scores: {
    section: "评测中心",
    heading: "多维评分记录",
    subtitle: "按维度检索锚定在根观测点上的轨迹硬规则评分与国产裁判综合质量判词",
  },
  prompts: {
    section: "提示词与调试",
    heading: "提示词版本管理",
    subtitle: "对照 v1 极简基线与 v2 工程纪律版系统提示词及零温裁判评分量表",
  },
  playground: {
    section: "提示词与调试",
    heading: "在线轨迹规则调试台",
    subtitle: "任选真实回放链路执行零副作用毫秒级规则试跑，实时核验 P0 红线与先读后改断言",
  },
  traces: {
    section: "调用观测",
    heading: "调用链路与工具瀑布流",
    subtitle: "展开真实多步 Agent 推理与沙箱工具调用树，逐帧检视输入输出载荷、Token 计费与五维得分",
  },
  sessions: {
    section: "调用观测",
    heading: "多轮会话聚合",
    subtitle: "按 Session 聚合连续交互轮次、累计 Token 消耗与单会话有效成本",
  },
  settings: {
    section: "项目设置",
    heading: "项目凭证与模型计价设置",
    subtitle: "查看当前沙盒项目标识、脱敏接入公钥与已生效的模型百万 Token 计费单价表",
  },
};

const STRICT_HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'self'",
};

function sendHtml(res, status, html, method = "GET") {
  const buf = Buffer.from(html, "utf8");
  res.writeHead(status, {
    ...STRICT_HTML_HEADERS,
    "content-length": String(buf.length),
  });
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(buf);
}

function sendRedirect(res, location) {
  res.writeHead(302, {
    location,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end();
}

function renderSignInHtml(config, callbackUrl) {
  const brand = escapeHtmlText(config.brandName || "tree_eval");
  const safeCb = escapeHtmlText(callbackUrl || "/workbench/reports");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>登录 · ${brand} 免 Docker 沙盒</title>
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/brand/css/tokens.css" />
  <link rel="stylesheet" href="/workbench/static/workbench.css" />
</head>
<body style="display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;">
  <main style="width:100%;max-width:420px;background:#ffffff;border:1px solid #e5e6eb;border-radius:10px;padding:28px;">
    <h1 style="margin:0 0 8px;font-size:18px;color:#1d2129;">进入 ${brand} 免 Docker 评测沙盒</h1>
    <p style="margin:0 0 18px;font-size:13px;color:#4e5969;">内置真实脱敏 Kimi 8 题双实验链路与四本账发版门禁，无需配置外部数据库即可完整体验。</p>
    <form id="demo-signin-form" data-callback="${safeCb}">
      <div style="margin-bottom:12px;">
        <label for="demo-email" style="display:block;font-size:12px;color:#4e5969;margin-bottom:4px;">演示账号</label>
        <input id="demo-email" name="email" type="email" value="demo@zhiwei.local" class="wb-input" style="width:100%;" readonly />
      </div>
      <button type="submit" class="wb-btn wb-btn-primary" style="width:100%;justify-content:center;height:36px;">一键进入评测工作台</button>
    </form>
  </main>
  <script type="module" src="/workbench/static/demo-client.js"></script>
</body>
</html>`;
}

export async function handleDemoUi(req, res, requestUrl, config) {
  const method = String(req.method || "GET").toUpperCase();
  const pathname = requestUrl.pathname.replace(/\/+$/, "") || "/";

  if (
    pathname.startsWith("/api/") ||
    pathname === "/api" ||
    pathname.startsWith("/brand/") ||
    pathname === "/brand" ||
    pathname.startsWith("/workbench/") ||
    pathname === "/workbench"
  ) {
    return false;
  }

  if (method !== "GET" && method !== "HEAD") {
    return false;
  }

  if (pathname === "/auth/sign-in") {
    const cb = requestUrl.searchParams.get("callbackUrl") || "/workbench/reports";
    sendHtml(res, 200, renderSignInHtml(config, cb), method);
    return true;
  }

  const auth = await fetchSessionContext(req, config);
  if (!auth.authenticated) {
    const cb = encodeURIComponent(requestUrl.pathname + (requestUrl.search || ""));
    sendRedirect(res, `/auth/sign-in?callbackUrl=${cb}`);
    return true;
  }

  const defaultProj = resolveDefaultProject(auth.projects, config, "dsh") || {
    id: "dsh-kimi-demo",
    name: "DeepSeek-Harness·真实Agent评测",
  };

  if (pathname === "/" || pathname === "/projects") {
    sendRedirect(res, `/workbench/reports?projectId=${encodeURIComponent(defaultProj.id)}`);
    return true;
  }

  const projMatch = pathname.match(/^\/project\/([^/]+)(?:\/(.*))?$/);
  if (!projMatch) {
    return false;
  }

  const requestedProjectId = decodeURIComponent(projMatch[1]);
  const rawRest = projMatch[2] ? projMatch[2].replace(/\/+$/, "") : "";
  const activeProject =
    auth.projects.find((p) => p.id === requestedProjectId) || defaultProj;

  let viewKey = "overview";
  let selectedDatasetName = requestUrl.searchParams.get("dataset") || "";
  let selectedTraceId = requestUrl.searchParams.get("traceId") || requestUrl.searchParams.get("peek") || "";

  if (!rawRest) {
    viewKey = "overview";
  } else if (rawRest === "datasets" || rawRest.startsWith("datasets/")) {
    const subParts = rawRest.slice("datasets".length).split("/").filter(Boolean);
    if (subParts[1] === "experiments") {
      viewKey = "experiments";
    } else {
      viewKey = "datasets";
      if (subParts[0]) selectedDatasetName = decodeURIComponent(subParts[0]);
    }
  } else if (rawRest === "traces" || rawRest.startsWith("traces/")) {
    viewKey = "traces";
    const subParts = rawRest.slice("traces".length).split("/").filter(Boolean);
    if (subParts[0]) selectedTraceId = decodeURIComponent(subParts[0]);
  } else if (NATIVE_VIEW_META[rawRest]) {
    viewKey = rawRest;
  } else {
    const firstSeg = rawRest.split("/")[0];
    viewKey = NATIVE_VIEW_META[firstSeg] ? firstSeg : "overview";
  }

  const meta = NATIVE_VIEW_META[viewKey] || NATIVE_VIEW_META.overview;
  const html = renderUnifiedShellHtml({
    pageKey: `demo-${viewKey}`,
    title: `${meta.heading} · ${config.brandName || "tree_eval"}`,
    breadcrumbSection: meta.section,
    heading: meta.heading,
    subtitle: meta.subtitle,
    scriptPath: "/workbench/static/demo-client.js",
    config,
    auth,
    activeProject,
    activeNativeKey: viewKey,
    extraBootstrap: {
      demoViewKey: viewKey,
      selectedDatasetName,
      selectedTraceId,
    },
  });

  sendHtml(res, 200, html, method);
  return true;
}
