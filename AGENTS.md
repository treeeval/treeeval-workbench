# tree_eval 研发与智能体协作手册（AGENTS.md）

本文档是 `tree_eval` 仓库的工程开发细则与智能体执行准则。接手研发前请先结合 [`README.md`](README.md) 与 [`docs/quality/00-project-state.md`](docs/quality/00-project-state.md) 对齐当前项目阶段。

---

## 1. 项目定位与协作模式

- **对外产品名**：`tree_eval`（面向中文大模型与复杂 Agent 的企业级评测与观测工作台）
- **底层内核**：官方镜像 `langfuse:4.79.0`（`langfuse-web` + `langfuse-worker` + `langfuse-ai-gateway` + `postgres` + `clickhouse` + `redis` + `minio`）
- **唯一访问入口**：浏览器与 E2E 只访问网关 `http://localhost:4180`（Docker Compose 项目名固定为 `zhiwei`）
- **角色分工**：
  - **架构与验收侧**：负责需求拆解、架构系分、Spec 契约制定及代码/实机截图验收。
  - **Cloud Agent（研发执行侧）**：负责按 Spec 编码实现、容器编排验证、网关单测与 Playwright 全量 E2E 回归，验证通过后提交并推送远端仓库。
- **云端环境资源与容器内沙箱指引**：
  - 全栈包含常驻组件（含 ClickHouse 与 Next.js 服务）及 Chromium 自动化截图门禁，建议运行全量冷启动与 E2E 的云端实例配置 **≥ 4 vCPU、12～16 GiB RAM**。若处于轻量环境（如 2C/8G），可优先运行网关单测/集成测试与静态配置校验。
  - **若 Cloud Agent 自身操作环境已处于无 `dockerd` 的 Docker 容器中**：切勿强装 `apt` 数据库或从零编译 Langfuse 源码，请先阅读 [`docs/quality/cloud-agent-container-runbook.md`](docs/quality/cloud-agent-container-runbook.md)，直接执行 `./scripts/up-container.sh --reset --seed-all`（基于 `crane` 解包官方 OCI 镜像 + `chroot` 原生拉起全栈，常驻内存仅约 2.7 GiB）。

### 1.1 无状态协作门禁（跨会话 / 跨端强制契约）

本地架构验收侧（Gemini 专席对话）与云端研发执行侧（Cloud Agent）采用**完全无状态解耦协作**，任何接手本仓库的会话均须遵守以下五道硬门禁：

1. **唯一跨端事实源门禁（零口头记忆假设）**
   - 严禁依赖跨会话口头上下文或未推送的本地改动；一切需求边界、系统基线与核销状态均以远端 `origin/main`、派单锚定的 `docs/specs/feat-*.md`、[`docs/quality/00-project-state.md`](docs/quality/00-project-state.md) 与本文件为唯一权威源。
2. **派单追溯锚点与开工前自检门禁（Pre-Flight Gate）**
   - 每次派单提示词首行固定携带 `[Gemini: <对话名>] [Spec: <spec路径>]` 追溯锚点。
   - Cloud Agent 接单开工第一步必须执行 `git fetch origin && git status -sb` 对齐最新远端基线并通读目标 Spec 全文；若云端沙箱曾因闲置回收重建，先按 [`docs/quality/cloud-agent-container-runbook.md`](docs/quality/cloud-agent-container-runbook.md) 与 [`docs/quality/stitch-maintenance-runbook.md`](docs/quality/stitch-maintenance-runbook.md) 恢复内存态凭据及全栈运行态。
3. **Spec 白名单边界与交互稿先行门禁（Scope & Design Gate）**
   - 多文件研发或尾项收口严格限定在目标 Spec 声明的改动边界内施工，严禁顺手触碰黑名单（已封版 `apps/gateway/src/` 契约 `C-002`、上游镜像、宿主机 `3000/9090` 容器栈及 Stitch 既有 16 张封版画面）。
   - 进入 Plan 1.5（`/workbench/*`）新增页面或结构性交互改版前，必须先按第 6.5 节与 [`docs/quality/stitch-maintenance-runbook.md`](docs/quality/stitch-maintenance-runbook.md) 完成交互稿落盘、清单更新与 HTML 静态去痕清零门禁后方可编码。
4. **凭证纯内存注入与防污染门禁（Zero-Plaintext & Taint Gate）**
   - `GH_TOKEN` 与 `STITCH_MCP_URL` 仅允许在运行时进程内存中动态读取（`gh auth login --with-token`、`gh variable get STITCH_MCP_URL -R "$TARGET_REPO"`），**严禁终端回显（`echo` / `set -x` / `curl -v`），严禁写入任何仓库文件、日志、测试快照、截图或提交历史**。
   - 本地架构会话在读写本仓库文件或落盘 Spec 时不调用外部第三方 Stitch 工具，避免触发会话级写保护污染；云端 Stitch 探活与导出统一由 Cloud Agent 在内存态按手册独立完成。
5. **真断言自证与无状态闭环交付门禁（Pre-Push & Handoff Gate）**
   - **严禁条件跳过假断言**：E2E 用例中严禁使用 `if (await locator.isVisible()) { await expect(locator).toBeVisible(); }` 这类未展开组件即静默放过的软包裹；必须显式触发交互态并执行无条件硬断言。
   - 完工前必须跑通网关单测（`cd apps/gateway && npm test`）、双演示项目强校验与 Playwright 全量 E2E（`console.error === 0`、`pageerror === 0`、零品牌泄漏、零英文 UI 违规）；`git commit` 前核验暂存区**零 `.cache/`、零 `/opt` 运行时产物、零明文令牌/私有代理 URL、零 `U+FFFD` 乱码**，同步刷新实机证据图与 [`docs/quality/00-project-state.md`](docs/quality/00-project-state.md) 后推送 `origin/main`，使无状态验收侧仅凭 `git pull --ff-only` 即可独立复核。

---

## 2. 四条工程红线（违反即不通过）

1. **上游零侵入**
   - 严禁 Fork 或修改 Langfuse 源码、官方镜像内容、Postgres / ClickHouse 数据库结构及 NextAuth 鉴权实现。
   - 一切品牌替换、中文化、视觉皮肤、导航重组与扩展能力均在本仓库 `apps/gateway/` 与 `deploy/` 内完成，确保上游镜像可平滑升级。
2. **宿主机容器隔离**
   - 所有容器命令必须显式指定 `-p zhiwei -f deploy/docker-compose.yml`。
   - 严禁停止、删除、重建或改写宿主机上项目名为 `langfuse`（或占用宿主机默认 `3000`/`9090` 端口）的其他容器与数据卷。
3. **业务与用户数据零篡改**
   - 汉化引擎仅翻译平台 UI 壳层、导航、表头、状态枚举、表单标签与占位符。
   - **严禁翻译或改写**用户输入、模型输出、代码片段、Markdown、提示词正文、表格业务单元格（`td` / `[role="cell"]` / `[role="gridcell"]`，特定系统枚举白名单除外）及 `metadata` 字段值（参见 [`isSkipTranslateZone`](apps/gateway/public/js/dom-guard.js)）。
4. **原生轻量栈与冻结契约 `C-002`**
   - `apps/gateway/src/` 保持纯 Node.js 20+ 原生 ESM（`node:http`、`node:fs/promises`、`node:test` 等），不引入重型第三方运行时依赖。
   - `apps/gateway/public/` 保持原生分层 CSS + 原生 ES Module（`<script type="module">`），不引入 Webpack/Vite 等前端构建打包链。
   - 严格遵守 `C-002` 注入与安全契约：`window.__TREE_EVAL_CONFIG__` XSS 字符转义、CSP `script-src` 内联脚本 `sha256` 哈希补齐、静态资源路径防穿越（`403`）与 `X-Content-Type-Options: nosniff`。

---

## 3. React 18 / Next.js 水合安全规范

前端注入脚本运行在 Langfuse Next.js（React 18）客户端之上，任何 DOM 操作必须遵守以下水合安全约束：

1. **水合门禁（严禁抢跑）**
   - 入口 [`boot.js`](apps/gateway/public/js/boot.js) 必须等待 [`whenHydrated()`](apps/gateway/public/js/dom-guard.js) 放行（检测到根容器挂载 `__reactContainer$` / `__reactFiber$` 且经过 2 个 `requestAnimationFrame`）后才可执行首轮 DOM 扫描与挂载，严禁引发 React `#418` / `#423` / `#425` 水合错误。
2. **零节点破坏与零跨父搬移**
   - **隐藏节点**：统一调用 `hideNode(node, reason)` 写入 `data-te-hidden` 属性并由 CSS `display: none !important` 控制隐藏；**严禁**对 React 托管节点调用 `node.remove()` 或 `removeChild()`。
   - **侧栏重排**：[`nav-restructure.js`](apps/gateway/public/js/nav-restructure.js) 必须按 `<a href>` 的 `pathname` 后缀匹配（禁止依赖文本匹配），通过 CSS `display: contents` + Flex `order` + `::before` 分组标题完成视觉重排；**严禁**跨父节点 `appendChild` 搬移菜单项。
   - **自建挂载区**：所有自建引导卡、快捷筛选胶囊、模板卡与 SDK 接入面板必须挂载在带 `data-te-owned="true"` 和 `data-te-panel="<id>"` 的独立容器中；**严禁**覆写 React 托管节点的 `innerHTML`。
   - **受控表单预填**：向原生 `input` / `textarea` 填值必须使用 [`setNativeValue()`](apps/gateway/public/js/dom-guard.js) 调用原型原生 setter 并派发冒泡 `input` / `change` 事件；CodeMirror 编辑器通过选区与 `insertText` 写入。
3. **单一 Observer 与 SPA 软路由清理**
   - 全站共享唯一 `MutationObserver`（[`createDomGuard`](apps/gateway/public/js/dom-guard.js)），内置 `isMutating` 重入锁、忽略 `[data-te-owned]` 子树、`attributeFilter` 严格固定为 `["class", "href", "placeholder", "aria-label", "title"]`（严禁监听 `style` 或 `data-te-*` 以防死循环）。
   - 通过 `wrapHistory()` 监听 `pushState` / `replaceState` / `popstate` 并派发 `te:route-change`，每次路由变化必须调用 `cleanupOwned()` 清理不属当前路由的自建面板。

---

## 4. Spec 索引与常用研发命令

### 4.1 核心文档与 Spec 索引

- 项目权威状态快照：[`docs/quality/00-project-state.md`](docs/quality/00-project-state.md)
- 系统影响面与总架构（含契约 `C-002`）：[`docs/specs/arch-langfuse-impact-analysis.md`](docs/specs/arch-langfuse-impact-analysis.md)
- 后端网关反代、BFF 与灌数 Spec：[`docs/specs/feat-backend-gateway-bff.md`](docs/specs/feat-backend-gateway-bff.md)
- 前端注入层、去痕与 UI Shell Spec：[`docs/specs/feat-frontend-ui-shell.md`](docs/specs/feat-frontend-ui-shell.md)
- Plan 1 细节收口与 Stitch 维护基线 Spec：[`docs/specs/feat-plan1-backlog-and-stitch-maint.md`](docs/specs/feat-plan1-backlog-and-stitch-maint.md)
- Stitch 16 屏交互与视觉设计稿：[`docs/specs/feat-tree-eval-stitch-ux.md`](docs/specs/feat-tree-eval-stitch-ux.md) 及 [`docs/design/stitch/`](docs/design/stitch/)
- Stitch MCP 受控探活与交互稿维护手册：[`docs/quality/stitch-maintenance-runbook.md`](docs/quality/stitch-maintenance-runbook.md)
- 云端无 Docker 沙箱容器全栈运行手册：[`docs/quality/cloud-agent-container-runbook.md`](docs/quality/cloud-agent-container-runbook.md)

### 4.2 常用开发与验证命令

```bash
# 1. 网关单元与集成测试（无需启动 Docker，秒级回归 22 项契约测试）
cd apps/gateway && npm test

# 2. Compose 编排配置静态校验
docker compose -p zhiwei -f deploy/docker-compose.yml config --quiet

# 3. 干净冷启动全栈并幂等灌入通用演示项目 tree_eval-demo
./scripts/up.sh --reset

# 4. 追加创建并幂等灌入专项演示项目「云写作·灵小墨Agent评测」
node scripts/seed-lingxiaomo.mjs

# 5. 修改网关源码、中文词典或前端 CSS/JS 后单独快速热重建网关容器
docker compose -p zhiwei -f deploy/docker-compose.yml up -d --build zhiwei-gateway

# 6. 运行全量 Playwright 视觉、零品牌残留、零英文违规与真交互门禁
cd tests/e2e && npm install && npx playwright install chromium && npx playwright test
```

### 4.3 Langfuse v4.79.0 关键避坑提示

- **v4 写入接口**：Langfuse v4 默认运行于 `events_only` 模式，旧版 `POST /api/public/ingestion` 与 `POST /api/public/dataset-run-items` 已弃用；写入 Traces / Observations / Sessions / Experiment Runs 必须调用 `POST /api/public/otel/v1/traces` 并携带请求头 `x-langfuse-ingestion-version: 4`。
- **初始化环境变量引号陷阱**：`deploy/.env` 与 `deploy/docker-compose.yml` 中的 `LANGFUSE_INIT_*` 变量值**严禁包裹双引号**，否则上游容器会把引号当作字面量写入组织/项目/账号配置。
- **灵小墨灌数幂等跳过陷阱**：[`scripts/seed-lingxiaomo.mjs`](scripts/seed-lingxiaomo.mjs) 第 `636–649` 行 `ingestSpansIdempotent()` 在检测到已有 Observation 数 `>= spans.length` 时会直接跳过重灌；若修改了样本正文（如清理乱码），验证时必须执行 `./scripts/up-container.sh --reset --seed-all`（或先调用 `deleteSeededTraces` 清理旧 Trace）强制重灌，否则 ClickHouse 运行库仍会残留旧数据。

---

## 5. 当前封版基线与 Backlog

### 5.1 Plan 1 已交付基线

- **零侵入反代与 BFF**：`apps/gateway/` 完整实现 HTML 首屏品牌重写、SSE 流式零缓冲透传、上游异常中文等待页及 `/brand/*` 全部只读契约端点（`22/22` 测试通过）。
- **全站浅色视觉与汉化闭环**：`#F5F7FA` 画布 + `#FFFFFF` 白卡 + `#1668DC` 主色、220px 侧栏 3 分组 IA 重构、全站去痕与长尾汉化，并完成 3 条真交互闭环（调用链路快捷筛选应用/二次点击恢复、自动评估器模板真实预填、项目设置紧凑型 SDK 卡片 Tab 切换/复制/子路由卸载），归档 65 张实机证据图于 `docs/quality/evidence/v2/`。
- **双独立演示项目**：`scripts/seed-demo.mjs`（`tree_eval-demo`）与 `scripts/seed-lingxiaomo.mjs`（`云写作·灵小墨Agent评测`，归档 5 张证据图于 `docs/quality/evidence/lingxiaomo/`）均支持幂等重跑与末尾强校验。

### 5.2 Plan 1 细节 Backlog 核销台账（已全部清零）

本节原列 4 项细节 Backlog 已按 [`docs/specs/feat-plan1-backlog-and-stitch-maint.md`](docs/specs/feat-plan1-backlog-and-stitch-maint.md) 全部收口并纳入 `tests/e2e/ui-shell.spec.ts` 自动化回归门禁（当前待清理项：`0`）：

1. **[已核销] `enhanceSettings` 排除组织设置页**
   - [`apps/gateway/public/js/empty-state-enhance.js`](apps/gateway/public/js/empty-state-enhance.js) 已将匹配正则收窄为 `/^\/project\/[^/]+\/settings(?:\/api-keys)?\/?$/`，访问 `/organization/:orgId/settings` 自动执行 `cleanupOwned("settings")`（E2E 断言 `[data-te-panel="settings"]` 计数为 `0`，并刷新 `docs/quality/evidence/v2/org-settings-desktop.png`）。
2. **[已核销] 跨项目切换侧栏分组标题防重**
   - [`apps/gateway/public/js/nav-restructure.js`](apps/gateway/public/js/nav-restructure.js) 在计算 `leaders` 前统一清理 `[data-te-nav-leader], [data-te-nav-group]` 残留属性；E2E 覆盖 `tree_eval-demo` 与 `云写作·灵小墨Agent评测` 双向软跳转，验证 `评测中心`、`提示词与调试`、`调用观测` 各组标题严格唯一。
3. **[已核销] 空项目 `/traces` 首次引导页汉化与代码框去痕**
   - [`apps/gateway/public/i18n/dictionary.json`](apps/gateway/public/i18n/dictionary.json) 已补齐空项目引导双变体词条，[`apps/gateway/public/js/debrand-sanitizer.js`](apps/gateway/public/js/debrand-sanitizer.js) 对含 `github.com/langfuse/skills` 的步骤卡片调用 `hideNode(..., "external")` 水合安全隐藏，归档 `docs/quality/evidence/v2/traces-empty-onboarding-desktop.png` 并通过 `expectNoBrandLeak` 与 `expectNoEnglishUi`。
4. **[已核销] 样本单字乱码与筛选面板词条修补**
   - 修复 [`scripts/seed-lingxiaomo.mjs`](scripts/seed-lingxiaomo.mjs) 及历史质量文档中的 `U+FFFD` 乱码（全仓 `U+FFFD` 计数为 `0`），补齐筛选面板 `Filter values` / `Show more values` / `Show less values` 中文词条并刷新 `docs/quality/evidence/lingxiaomo/traces.png`。

---

## 6. Plan 1.5 功能扩展准则（`/workbench/*`）

在进入 Plan 1.5 构建国内特色评测编排与评测报告模块时，遵守以下架构约束：

1. **命名空间隔离与向后兼容**
   - 保持上游 `langfuse:4.79.0` 零改动继续承担底层追踪存储、数据集/Prompt 资产管理与权限基座。
   - 新增自研编排页面与写操作/聚合 API 统一收敛在网关自有路由 `/workbench/*`（例如页面 `/workbench/...` 与接口 `/workbench/api/...`），**严禁破坏或变更既有 `/brand/*` 只读契约 `C-002`**。
2. **统一鉴权与上下文透传**
   - 复用同源 `:4180` 下的上游登录态 Cookie，网关处理 `/workbench/*` 请求时应向上游校验当前用户/项目会话权限，严禁绕过鉴权暴露内部项目数据或另建割裂的第二套登录体系。
3. **数据归属优先复用上游资产**
   - 数据集样本、Prompt 版本、评测实验 Trace 与多维得分优先通过 Langfuse v4 Public API / OTel API 落入原生存储，使原生看板、调用链路瀑布图与 `/workbench/*` 评测报告共享同一份事实源。
   - 若需存储自研任务编排配置或结构化评测报告快照，在网关侧采用独立轻量存储并做好容器卷持久化，严禁直接修改 Langfuse Postgres / ClickHouse 表结构。
4. **一致的视觉与侧栏入口**
   - `/workbench/*` 界面直接复用 `/brand/css/tokens.css` 浅色企业设计令牌（`#F5F7FA` 画布、`#FFFFFF` 白卡、`#1668DC` 主色、220px 侧栏骨架），可通过 `nav-restructure.js` 在「评测中心」分组安全挂载入口，保持与原生页面无割裂切换体验。
5. **交互稿先行门禁（Stitch 维护闭环）**
   - 新增 `/workbench/*` 页面或发生结构性交互变更前，必须严格执行 [`docs/quality/stitch-maintenance-runbook.md`](docs/quality/stitch-maintenance-runbook.md)：先在同一 Stitch 项目（`projects/1016090618862587923`）与冻结设计系统（`assets/37aa066512374808890d99e6d0b83b13`）下生成或更新交互稿 -> 导出 PNG 至 `docs/design/stitch/screens/`、HTML 至 `docs/design/stitch/html/` -> 同步更新 `docs/design/stitch/manifest.json` 与 `docs/design/stitch/INDEX.md` -> 静态去痕扫描（`langfuse`、`youtube`、`cal.com`、`github.com/langfuse`、`Configure Tracing`、`v4.79.0` 命中均为 `0`）通过后，方可进入编码实现。
6. **测试门禁与提交流程**
   - 后端新增路由必须在 `apps/gateway/test/` 补齐单元与集成测试；前端页面与交互必须在 `tests/e2e/` 补齐无报错、无品牌泄漏与核心流程 E2E 用例。
   - 本地门禁通过后正常执行 `git commit` 与 `git push` 同步至远端（早期单机阶段 `D-006`“只本地提交不推送远端”已由云端协作阶段解除）。
