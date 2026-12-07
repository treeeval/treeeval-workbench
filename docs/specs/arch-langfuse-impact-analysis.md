# 系统分析：`tree_eval` 对 Langfuse 4.79.0 影响面与前后端总架构

- **项目路径**：`/Users/bigtree/Documents/ChatGPT/langfuseCN`
- **产品名称**：`tree_eval`
- **底层内核**：官方镜像 `langfuse:4.79.0`（`web` + `worker` + `ai-gateway` + `postgres` + `clickhouse` + `redis` + `minio`）
- **视觉基准**：Stitch 16 屏定稿（`docs/design/stitch/INDEX.md`）
- **核心架构原则**：**零 Fork、零改 Langfuse 源码、零改数据库 Schema 与 NextAuth 鉴权**；能用官方环境变量关闭的优先用环境变量，能复用 Langfuse 4.79.0 原生路由/表单/表格的 100% 复用，仅在 `apps/gateway`（后端反代 + 轻量 BFF）与 `apps/gateway/public/`（前端 CSS/JS 注入层）实现去痕、侧栏重构与本土化增强。

---

## 1. Langfuse 4.79.0 MIT OSS 能力与边界核查

1. **核心产品能力 100% MIT 开源免费**（自 2025-06-04 起全部核心功能开源，[Doubling Down on Open Source](https://langfuse.com/blog/2025-06-04-open-sourcing-langfuse-product)）：
   - 开箱可用：登录与 SSO、组织与项目空间、总览看板、调用链路（Traces/Observations）、多轮会话（Sessions）、评分记录（Scores）、提示词管理与版本 Diff、在线调试（Playground）、数据集与实验对比（Datasets & Experiments）、自动评估器（LLM-as-a-Judge）、人工标注队列（Annotation Queues）、API Keys 与 LLM Connections。
2. **仅企业治理与官方白标开关属 EE 收费墙**（[License Keys](https://langfuse.com/self-hosting/license-key)、[UI Customization](https://langfuse.com/self-hosting/administration/ui-customization)）：
   - 项目级细粒度 RBAC 覆写、SCIM、受保护 Prompt 标签、Audit Logs UI、Data Retention，以及 `LANGFUSE_UI_LOGO_*` / `LANGFUSE_UI_HIDDEN_PRODUCT_MODULES` 等白标变量在 MIT OSS 中不生效——因此必须保留 `apps/gateway` 反代注入层做白标去痕与侧栏裁剪。
3. **v4.79.0 关键工程约束（避坑）**：
   - **API 写入变更**：v4 默认 `events_only` 模式下，旧版 `POST /api/public/ingestion` 与 `POST /api/public/dataset-run-items` 已弃用（[Public API](https://langfuse.com/docs/api-and-data-platform/features/public-api)）；写入 Traces/Observations/Sessions/Experiment Runs 必须走 `POST /api/public/otel/v1/traces` 并携带请求头 `x-langfuse-ingestion-version: 4`。
   - **官方 env 减负**：配置 `TELEMETRY_ENABLED=false`（[Telemetry](https://langfuse.com/self-hosting/security/telemetry)）、`LANGFUSE_DISABLE_SIGNUP_ONBOARDING=true`（[Configuration](https://langfuse.com/self-hosting/configuration)）、`AUTH_DISABLE_SIGNUP=true`（[Hardening](https://langfuse.com/self-hosting/configuration/hardening)）；接入内网国产模型网关需配 `LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST` 绕过 SSRF 拦截；Compose 中 `LANGFUSE_INIT_*` 值**严禁加双引号**（[Headless Initialization](https://langfuse.com/self-hosting/administration/headless-initialization)）。

---

## 2. 16 屏对 Langfuse 4.79.0 影响面与三级复用收敛矩阵

- **Tier 1（原生骨架 100% 复用）**：仅需 CSS Tokens + 侧栏零搬移重排/隐藏 + 词典汉化 + 外链/视频清零。
- **Tier 2（原生骨架 + 安全 DOM/BFF 增强）**：复用原生路由与数据，在 React 托管树外部通过独立 `[data-te-owned="true"]` 容器安全挂载引导/模板/快捷筛选。
- **Tier 3（超出反代安全边界 — 必须收敛对齐原生，严禁硬魔改）**：凡涉及重绘 SVG 图表、捏造后端无字段聚合指标、跨路由重构多栏分屏、伪造 SDK/密钥生命周期的 Stitch 示意元素，一律收敛对齐 Langfuse 4.79.0 原生交互 + 视觉皮肤统一。

| 屏号 | 路由 | 分级 | 复用原生能力 | 网关/前端增量（Tier 2） | 明确收敛项（Tier 3 降级对齐原生） |
| --- | --- | --- | --- | --- | --- |
| `01-login` | `/auth/sign-in` | Tier 1 | 原生 NextAuth 表单、错误提示与 Cookie | `AUTH_DISABLE_SIGNUP=true` 隐藏注册；修复双字标，400px 居中纯白单卡 | 无 |
| `02-org-projects` | `/organization/[orgId]` | Tier 1/3 | 原生组织与项目卡片、新建项目弹窗 | 隐藏顶部推广横幅与预约/帮助外链；侧栏重排 | 收敛项目卡片虚构指标（健康度/通过率/状态筛选），保留原生字段 |
| `03-datasets-empty` | `/project/[id]/datasets` | Tier 2 | 原生路由与「新建数据集」弹窗 | 屏蔽原版视频；空态挂载中文 3 步引导 + `/brand/templates/datasets/:id/download` UTF-8 CSV 模板下载 | 卡片 A/B 直接唤起原生新建弹窗，不在空态自建 CSV 解析器 |
| `04-datasets-detail` | `/project/[id]/datasets/[datasetId]` | Tier 1/3 | 原生 Items/Runs 双 Tab、表格、CSV 上传 | 表头/状态汉化、高密度表格皮肤 | 收敛非原生审核状态机/AI 润色/单条实验，业务标签沉淀至原生 `metadata` |
| `05-experiments-compare` | `/project/[id]/datasets/[datasetId]/compare` | Tier 1/3 | 原生多版本实验并排对比矩阵与得分 | 词典汉化与表格皮肤统一 | 收敛顶部 4 张 Delta 进度卡与分桶筛选，对齐原生对比表 |
| `06-evaluators-list` | `/project/[id]/evals` | Tier 2 | 原生评估器列表、启停开关、采样率与日志 | 顶部独立挂载区渲染 4 张中文预置评估器模板卡（来自 `/brand/templates/evaluators`），点击预填原生表单 | 收敛列表「历史均分列」与「执行成功率条」，保留原生表列 |
| `07-evaluator-drawer` | `/project/[id]/evals/new` | Tier 1/3 | 原生 LLM-as-a-Judge 模板与规则表单、变量映射 | 中文模板点击后通过 React 原生 setter 安全预填表单 | 不强行把原生两步表单魔改为单抽屉；「单条试跑」列为 Phase 3 可选插件 |
| `08-annotation-workbench` | `/project/[id]/annotation-queues/[qid]/items/[iid]` | Tier 1/3 | 原生两栏标注工作台、ScoreConfig 打分与 Complete & Next | 预置中文 ScoreConfig 维度（准确性/流畅度/安全合规）+ 快捷键提示 | 不强改三栏队列分屏；「修正参考答案」引导使用原生 Comment / Add to Dataset |
| `09-prompts-list` | `/project/[id]/prompts` | Tier 1 | 100% 复用原生提示词表（保留近 7 天调用/更新时间）、标签与新建 | 词典汉化、移除英文残留与外链 | 收敛顶部 KPI 汇总条与网格视图 |
| `10-prompt-version-diff` | `/project/[id]/prompts/[name]` | Tier 1 | 100% 复用原生版本时间轴、行级 Diff、变量高亮与标签切换 | 词典汉化、Diff 与变量 Pill 皮肤统一 | 保持原生下拉选择 Diff，不强改双 Checkbox |
| `11-playground` | `/project/[id]/playground` | Tier 1 | 100% 复用原生多窗口并排对比、变量绑定、耗时/Token 与数据集跑测 | 词典汉化与卡片/等宽数字样式统一 | 省略底部自动对比结论条 |
| `12-overview` | `/project/[id]` | Tier 1/3 | 复用原生首页看板、时间/环境筛选器与 ClickHouse 指标卡 | 隐藏 `Configure Tracing` 外链与版本选择残留，统一浅色 B 端皮肤 | 严禁重绘 SVG 图表与捏造异常 Top 5，靠中文 Seed 数据支撑原生图表 |
| `13-traces-drawer` | `/project/[id]/traces` | Tier 2/3 | 复用原生筛选树、高密度表格、右侧 Span Waterfall 抽屉与入集 | 挂载 4 枚中文快捷筛选胶囊（改写 URL `filter` 驱动原生查询）+ 中文搜索占位 | 降级自定义搜索 DSL 为原生 Filter Builder；省略抽屉底部 AI 诊断卡 |
| `14a-sessions` | `/project/[id]/sessions` | Tier 1/3 | 复用原生会话列表与独立会话详情回放页 | 词典汉化、空态中文引导替换英文 `sessionId` 提示 | 不强改为单页双栏 IM 分屏，保留原生两级路由 |
| `14b-scores` | `/project/[id]/scores` | Tier 1/3 | 复用原生评分流水表、筛选与 CSV 导出 | 枚举汉化（`EVAL`/`ANNOTATION`/`API`）与低饱和分值徽章 | 收敛顶部 4 张达标率 KPI 卡与裁判模型列 |
| `15-project-settings` | `/project/[id]/settings` | Tier 2/3 | 复用原生设置目录、API 密钥增删、成员与 LLM Connections | 注入本地网关地址 `http://localhost:4180` 与真实可用的官方 `langfuse` SDK / OTel 接入代码片段 | 严禁伪造 `TreeEvalClient` 或 `pk-te-` 密钥前缀，严格使用原生密钥机制 |

---

## 3. 前后端职责拆分与统一冻结契约（Contract C-002）

| 归属 | 目录范围 | 核心职责 | 严禁越界 |
| --- | --- | --- | --- |
| **后端（Gateway + BFF + Seed + Deploy）** | `apps/gateway/src/`、`apps/gateway/test/`、`scripts/seed-demo.mjs`、`deploy/` | 模块化 HTTP 反代、SSE 零缓冲透传、HTML 首屏 `<title>`/`og:site_name` 预替换与 `window.__TREE_EVAL_CONFIG__` XSS 安全注入、`/brand/*` 只读 BFF 与静态资源 ETag/防穿越、v4 OTel+REST 幂等中文演示数据灌入、Compose env 收口 | 不改前端 CSS/DOM 逻辑、不改 Langfuse 镜像与 Schema、不触碰宿主机另一套 `langfuse` 容器 |
| **前端（UI Shell + Sanitizer + i18n + E2E）** | `apps/gateway/public/`、`tests/e2e/` | 3 层 CSS Tokens（`tokens.css` / `layout-shell.css` / `components-fix.css`）、6 模块原生 ESM（水合门禁、去痕净化、侧栏零搬移重排、增量汉化、空态增强）、`dictionary.json` 全量补齐、Playwright 9 页 × 2 视口视觉与零残留门禁 | 不改网关反代与 Compose、不引入重前端构建链、严禁违反 React 18 水合红线 |

### 冻结契约 C-002

1. **HTML 注入契约（由后端 `html-rewriter.js` 保证）**：
   - `<head>` 末尾注入：`window.__TREE_EVAL_CONFIG__` 内联配置（转义 `<`/`>`/`&`/`\u2028`/`\u2029`）+ 3 个按序 `<link rel="stylesheet">`：`/brand/css/tokens.css?v=<v>`、`/brand/css/layout-shell.css?v=<v>`、`/brand/css/components-fix.css?v=<v>`。
   - `<body>` 末尾注入：`<script type="module" src="/brand/js/boot.js?v=<v>"></script>`。
2. **`/brand/*` 只读端点契约（仅允许 `GET`/`HEAD`，非 `/brand/*` 透传上游，未知 `/brand/*` 返回 404 JSON）**：
   - `GET /brand/health` → `{ status: "ok"|"degraded", service: "tree-eval-gateway", version, timestamp, upstream: { ok, status, latencyMs } }`
   - `GET /brand/config.json` → `{ version, brandName, brandShortName, locale: "zh-CN", apiBase: "/brand", publicOrigin, defaultProjectId, features: { debrand, navRestructure, i18n, emptyStateEnhance }, hiddenNavPaths, blockedDomains }`
   - `GET /brand/i18n/dictionary.json` → `{ version, exact, patterns, titles, placeholders }`（带 ETag）
   - `GET /brand/templates/datasets` → `{ items: [{ id, name, description, rowCount, columns, downloadUrl }] }`
   - `GET /brand/templates/datasets/:id/download` → `id` 支持 `qa` / `agent`，返回 UTF-8 BOM CSV + `Content-Disposition: attachment`
   - `GET /brand/templates/evaluators` → `{ items: [{ id, name, category, scoreType, scoreRange, prompt, scoreReasoningPrompt, variables, description }] }`
   - `GET /brand/{css,js,assets}/*` → 静态资源（ETag + 304 + 防路径穿越 + `X-Content-Type-Options: nosniff`）

---

## 4. 子 Spec 索引

1. 后端 Spec：[feat-backend-gateway-bff.md](./feat-backend-gateway-bff.md)
2. 前端 Spec：[feat-frontend-ui-shell.md](./feat-frontend-ui-shell.md)
