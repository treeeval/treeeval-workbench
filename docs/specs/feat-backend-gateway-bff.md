# 后端 Spec：`tree_eval` 网关反代、轻量 BFF、演示数据初始化与编排收口

- **总系分与契约基准**：`docs/specs/arch-langfuse-impact-analysis.md`（严格遵守 Contract C-002）
- **改动边界**：仅修改 `apps/gateway/src/`、`apps/gateway/test/`、`apps/gateway/package.json`、`scripts/seed-demo.mjs`、`deploy/.env.example`、`deploy/docker-compose.yml`；**严禁修改** `apps/gateway/public/`（前端负责，仅允许为契约单测提供最小只读静态夹具或读取现有目录）、`NOTICE.md`、上游镜像与宿主机另一套 `langfuse` 容器。
- **运行栈约束**：纯 Node.js 20+ ESM 原生模块（`node:http`、`node:fs/promises`、`node:path`、`node:crypto`、`node:url`、`node:test`、`node:assert/strict`），**零新增第三方 npm 重依赖**。

---

## 1. 后端模块拆分（`apps/gateway/src/`）

将现有单文件 `apps/gateway/src/server.js` 拆分为 6 个职责单一模块：

```text
apps/gateway/
├── package.json                  # "type": "module", scripts: start / test / test:unit / test:int
├── src/
│   ├── server.js                 # 装配配置、路由分发（/brand/* vs 上游反代）、优雅退出
│   ├── config.js                 # 环境变量解析、默认值收敛、启动期强校验
│   ├── proxy.js                  # 反代转发、SSE 零缓冲透传、Location/Cookie 改写、502/503/504 中文兜底
│   ├── html-rewriter.js          # HTML 首屏预替换、window.__TREE_EVAL_CONFIG__ XSS 安全注入、安全头修正
│   ├── bff-routes.js             # /brand/* 只读 BFF 路由（health/config/templates）
│   ├── static-assets.js          # /brand/{css,js,i18n,assets}/* 与 /icon.svg /favicon.ico 静态服务、ETag/304、防路径穿越
│   └── data/
│       ├── evaluators.json       # 4 套预置中文 LLM-as-a-Judge 模板
│       ├── dataset-qa.csv        # 中文问答/RAG 评测集模板（UTF-8 BOM）
│       └── dataset-agent.csv     # 中文 Agent 轨迹评测集模板（UTF-8 BOM）
└── test/
    ├── unit/
    │   ├── html-rewriter.test.js
    │   ├── proxy.test.js
    │   ├── static-assets.test.js
    │   └── bff-routes.test.js
    └── integration/
        └── gateway.integration.test.js
```

### 核心模块硬要求

1. **`config.js`**：
   - 导出 `loadConfig(env = process.env)`，支持 `PORT`（默认 `4180`）、`UPSTREAM_URL`（默认 `http://langfuse-web:3000`）、`PUBLIC_ORIGIN`（默认 `http://localhost:4180`）、`BRAND_NAME`（默认 `tree_eval`）、`ASSET_VERSION`（默认启动时间戳或环境变量）、`UPSTREAM_TIMEOUT_MS`（默认 `30000`）、`MAX_HTML_REWRITE_BYTES`（默认 `5242880`）。
2. **`proxy.js`**：
   - 剔除 hop-by-hop 头部，补齐 `x-forwarded-host`、`x-forwarded-proto`、`x-forwarded-for`。
   - **按需禁用压缩**：仅对 `GET`/`HEAD` 且 `Accept` 含 `text/html`（排除 `/_next/static/`、`/api/`）改写 `accept-encoding: identity`；API 与静态资源保持原样透传。
   - **SSE 与流式零缓冲**：响应为 `text/event-stream`、`application/x-ndjson` 或非 `text/html`、或体量超 `MAX_HTML_REWRITE_BYTES` 时直接 `upstreamRes.pipe(res)`，客户端断开时主动 `upstreamReq.destroy()`。
   - **Location / Set-Cookie 改写**：将上游内部 origin 重写为 `PUBLIC_ORIGIN`；本地 `http://` 下剥离 Cookie `Domain` 与 `Secure` 并将 `SameSite=None` 改为 `SameSite=Lax`。
   - **上游故障兜底**：`/api/*` 或 `Accept: application/json` 返回 `502` JSON；页面请求返回独立中文等待页（每 3 秒轮询 `/brand/health`，上游就绪自动刷新，`Cache-Control: no-store`）。
3. **`html-rewriter.js`**：
   - 导出纯函数 `rewriteHtml(html, runtimeConfig)`：
     - 将 `<title>` 与 `og:site_name` / `og:title` / `application-name` 中的 `Langfuse`（忽略大小写）在服务端首屏预替换为 `tree_eval`，消除首屏闪烁。
     - `<head>` 末尾注入安全序列化后的 `window.__TREE_EVAL_CONFIG__`（必须转义 `<`、`>`、`&`、`\u2028`、`\u2029` 防 XSS）以及按序排列的 3 个 CSS：`/brand/css/tokens.css?v=...`、`/brand/css/layout-shell.css?v=...`、`/brand/css/components-fix.css?v=...`。
     - `<body>` 末尾注入 `<script type="module" src="/brand/js/boot.js?v=..."></script>`（若无 `</body>` 则追加末尾）。
     - 重新计算 `Content-Length`，移除 `Content-Encoding`，附加 `X-Content-Type-Options: nosniff`。
4. **`bff-routes.js` & `static-assets.js`**：
   - 严格实现 Contract C-002 全部 `/brand/*` 只读端点（仅允许 `GET`/`HEAD`，其余返回 `405` JSON；未知 `/brand/*` 返回 `404` JSON，禁止穿透上游）。
   - `GET /brand/health`：2000ms 超时探测 `${UPSTREAM_URL}/api/public/health`，始终返回 `200`（`status: "ok" | "degraded"`、`upstream.ok`）。
   - `GET /brand/templates/datasets/:id/download`：`qa` 与 `agent` 必须以 UTF-8 BOM（`\uFEFF`）开头，带 `Content-Disposition: attachment`。
   - `GET /brand/templates/evaluators`：返回 4 套中文模板（回答准确性校验、幻觉与事实核查、JSON 结构合规校验、客服满意度与情绪评分）。
   - `static-assets.js`：保留 `/icon.svg`、`/favicon.ico`、`/icon256.png`、`/apple-touch-icon.png` 图标拦截；防路径穿越（`decodeURIComponent` 校验、拒绝 `\0`、`path.resolve` 越界一律 `403`）；弱 ETag + `If-None-Match` 返回 `304`；带 `?v=` 响应 `max-age=31536000, immutable`。

---

## 2. 幂等中文演示数据脚本（`scripts/seed-demo.mjs`）

- **零外部依赖**（纯 Node.js 原生 `fetch`），使用 HTTP Basic Auth（`LANGFUSE_INIT_PROJECT_PUBLIC_KEY` / `SECRET_KEY`）。
- **必须遵循 Langfuse v4.79.0 API 规范**（禁止调用已弃用的 `POST /api/public/ingestion` 与 `POST /api/public/dataset-run-items`）：
  1. 启动前轮询 `GET /api/public/health`（最长 60s）探活；
  2. **Datasets**：`POST /api/public/v2/datasets` 创建 2 个数据集（ASCII slug 如 `kf-rag-benchmark`、`agent-ticket-eval`，中文业务名与说明写入 `description`/`metadata`），已存在直接复用；
  3. **Dataset Items**：`POST /api/public/dataset-items` 传入确定性 `id`（前缀 `te-demo-item-`）幂等 Upsert，各写 6–8 条真实中文客服/RAG 样本；
  4. **Prompts**：先查 `GET /api/public/v2/prompts/{name}`，不存在时 `POST /api/public/v2/prompts` 创建 `kf-rag-answer` 与 `agent-ticket-router` 各 2 个版本（`staging` / `production`）；
  5. **Traces / Observations / Sessions**：通过 `POST /api/public/otel/v1/traces`（**必须带请求头 `x-langfuse-ingestion-version: 4`**）写入确定性 ID 的 12+ 条中文客服/RAG Span（含 3 组多轮 `sessionId`、国产模型名 `DeepSeek-V3` / `Qwen2.5-72B` / `Doubao-1.5-Pro`、Token 与耗时、2 条错误/高耗时样本）；
  6. **Scores**：`POST /api/public/scores`（传确定性 `id`）写入准确性、忠实度与满意度评分；
  7. **Annotation Queues（可选降级）**：尝试创建 1 个中文质检标注队列，上游不支持时打印 `[WARN]` 跳过不阻断。
- **幂等红线**：连续执行 2 次退出码均为 `0`，Datasets 与 Prompts 数量严格不变。

---

## 3. Compose 与环境变量收口（`deploy/`）

- 保持 `name: zhiwei`、对外网关入口 `4180`，不修改或停止宿主机另一套 `langfuse` 容器。
- 在 `deploy/.env.example` 与 `deploy/docker-compose.yml` 中补齐官方去痕与国产模型兼容变量：
  - `TELEMETRY_ENABLED=false`（web 与 worker 均关闭）
  - `LANGFUSE_DISABLE_SIGNUP_ONBOARDING=true`（关闭注册后 `langfuse.com` 外联引导）
  - `AUTH_DISABLE_SIGNUP=true`（关闭公开注册，保留 `LANGFUSE_INIT_USER_*` 登录）
  - 预留 `LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST`（注释说明内网国产模型网关放行用法）
  - `LANGFUSE_INIT_ORG_NAME=华东研发中心`、`LANGFUSE_INIT_PROJECT_NAME=客服大模型项目`（**Docker Compose 中严禁给 `LANGFUSE_INIT_*` 值加双引号**）。
- 可选新增 `profiles: ["seed"]` 服务方便 `docker compose --profile seed run --rm seed` 一键灌入演示数据。

---

## 4. 后端自动化验收门禁（全部通过方可交付）

1. `node --test apps/gateway/test/unit/*.test.js`：覆盖 HTML 首屏去痕 + XSS 转义、Location/Cookie 改写、路径穿越 `403` + ETag `304`、全部 `/brand/*` 端点 Schema 与 `405`/`404`。
2. `node --test apps/gateway/test/integration/*.test.js`：Mock 上游验证首屏改写与 `Content-Length` 精确匹配、SSE 逐块零缓冲透传、上游宕机 `502` 中文等待页与 `/brand/health` `degraded` 状态。
3. `docker compose -f deploy/docker-compose.yml --env-file deploy/.env.example config -q` 退出码 `0`。
4. 容器重建 `docker compose -f deploy/docker-compose.yml up -d --build zhiwei-gateway` 后冒烟校验：`/brand/health`、`config.json`、`templates/datasets`、`templates/datasets/qa/download`（首 3 字节 `EF BB BF`）、`templates/evaluators`，以及连续两次运行 `node scripts/seed-demo.mjs` 幂等通过。
