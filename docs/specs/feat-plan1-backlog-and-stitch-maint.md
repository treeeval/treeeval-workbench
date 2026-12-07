# 专项 Spec：Plan 1 尾项 Backlog 清零与 Stitch 交互资产维护规范

- **总系分与契约基准**：`docs/specs/arch-langfuse-impact-analysis.md`（严格遵守冻结契约 `Contract C-002`，不触碰 `apps/gateway/src/`）
- **前端注入层基准**：`docs/specs/feat-frontend-ui-shell.md` 与根目录 `AGENTS.md`（严格遵守四条工程红线与 React 18 水合安全规范）
- **视觉与交互设计基准**：`docs/design/stitch/INDEX.md` 与 `docs/design/stitch/manifest.json`（Stitch Project `projects/1016090618862587923`、Design System `assets/37aa066512374808890d99e6d0b83b13`，已验收封版 16 屏）
- **改动边界**：仅允许修改 `apps/gateway/public/`、`scripts/seed-lingxiaomo.mjs`、`tests/e2e/`、`docs/` 与 `AGENTS.md`；**严禁修改**官方 `langfuse:4.79.0` 镜像/源码/数据库/NextAuth、`apps/gateway/src/`、`deploy/` 或 `NOTICE.md`。
- **凭据安全红线**：严禁将 `STITCH_MCP_URL` 完整地址（含受控网关域名或鉴权路径）、`GH_TOKEN` 或 `.cache/` 写入任何仓库文件、控制台输出、测试快照、实机截图或 Git 提交历史。

---

## 1. 目标与范围概览

本轮工作在 `origin/main`（`84e78ee`）基线之上完成两项收敛任务，为后续进入 **Plan 1.5（`/workbench/*` 国内特色评测编排与报告模块）** 扫清全部历史尾项并建立设计先行工程闭环：

1. **Stitch 云端交互资产只读探活与维护规范落盘**：
   - 通过 GitHub 受控变量免明文读取 `STITCH_MCP_URL`，对已封版 Stitch 项目执行只读连通性验证；
   - 落盘 `docs/quality/stitch-maintenance-runbook.md` 并在 `AGENTS.md` 建立索引，固化容器重启恢复、MCP Streamable HTTP JSON-RPC 协议规范与 Plan 1.5「先交互稿、过去痕扫描、再编码」硬门禁。
2. **精确清零 `AGENTS.md` 第 5.2 节全部 4 项细节 Backlog**：
   - 收窄设置页 SDK 接入面板挂载路由，排除组织设置页误挂载；
   - 修复跨项目 SPA 软切换时侧栏分组标题属性残留导致的重复标题；
   - 补齐无 Trace 空项目首次进入 `/project/:id/traces` 时的引导页双变体汉化与 `github.com/langfuse/skills` 代码块步骤卡片水合安全隐藏；
   - 修复 `scripts/seed-lingxiaomo.mjs` 单字 `U+FFFD` 乱码（同步清零全仓历史文档 `U+FFFD` 残留）及调用链筛选面板残余英文词条，刷新实机证据截图并补齐 Playwright E2E 回归断言。

---

## 2. Stitch 交互资产基线与维护契约

### 2.1 权威资产标识（只读封版基线）

| 资产维度 | 权威标识 / 路径 | 状态与约束 |
| --- | --- | --- |
| Stitch Project | `projects/1016090618862587923`（Project ID：`1016090618862587923`） | 已封版，本轮仅执行 `get_project` 只读探活，严禁改写现有 16 屏 |
| Design System | `assets/37aa066512374808890d99e6d0b83b13`（`Tree Eval Precision Workbench`） | `#F5F7FA` 画布 + `#FFFFFF` 纯白卡片 + `#1668DC` 品牌主色 + `220px` 侧栏 |
| 资产清单 | `docs/design/stitch/manifest.json`、`docs/design/stitch/INDEX.md` | 登记 Wave 1–4 共 16 张已导出画面（`screens/*.png` 与 `html/*.html`） |
| 维护运行手册 | `docs/quality/stitch-maintenance-runbook.md`（新建） | 在 `AGENTS.md` 第 4.1 节与第 6 节建立双向索引 |

### 2.2 受控变量免明文注入与只读探活契约

1. **受控仓库判定**：
   - 查询 `gh repo view treeeval/treeeval-workbench --json isPrivate -q .isPrivate`；
   - 若返回 `true`，取 `TARGET_REPO="treeeval/treeeval-workbench"`；若返回 `false`，取 `TARGET_REPO="gengzongyuan/zhiwei-agent-vault"`；
   - 在当前 Shell 会话内存中执行 `export STITCH_MCP_URL="$(gh variable get STITCH_MCP_URL -R "$TARGET_REPO")"`，全程禁止打印变量值或写入磁盘。
2. **Streamable HTTP JSON-RPC 探活**：
   - 请求头携带 `Content-Type: application/json` 与 `Accept: application/json, text/event-stream`；
   - 先发送 `initialize` 请求，若响应头返回 `Mcp-Session-Id`（大小写不敏感）则在后续请求头原样透传；
   - 调用 `tools/call` 执行只读工具 `get_project`，参数固定为 `{"name": "projects/1016090618862587923"}`；
   - 验收输出仅允许记录 HTTP 状态码与项目 `title`，严禁回显 URL、Header 令牌或底层 Worker 域名。
3. **Plan 1.5 交互稿先行门禁（写入 `stitch-maintenance-runbook.md` 与 `AGENTS.md` 第 6 节）**：
   - 新增 `/workbench/*` 页面或对既有界面做结构性交互变更前，必须先在 `projects/1016090618862587923` 与设计系统 `assets/37aa066512374808890d99e6d0b83b13` 下调用 `generate_screen_from_text` / `edit_screens` 产出交互稿；
   - 将定稿产物导出至 `docs/design/stitch/screens/<id>.png` 与 `docs/design/stitch/html/<id>.html`，同步更新 `docs/design/stitch/manifest.json` 与 `docs/design/stitch/INDEX.md`；
   - 对导出 HTML 执行静态去痕扫描，确保 `langfuse`、`youtube`、`cal.com`、`github.com/langfuse`、`Configure Tracing`、`v4.79.0` 命中数全部为 `0` 后，方可进入前后端编码阶段。

---

## 3. Plan 1 四项细节 Backlog 精确修改契约

### 3.1 Backlog #1：`enhanceSettings` 排除组织设置页

- **精确代码位置**：`apps/gateway/public/js/empty-state-enhance.js` 第 `560–565` 行 `enhanceSettings()`（对应早期行号基线第 `380` 行附近）。
- **根因**：当前路径判定正则 `/\/settings(?:\/api-keys)?\/?$/` 同时匹配项目设置页（`/project/:id/settings`）与组织设置页（`/organization/:orgId/settings`），导致组织设置页底部被误挂载项目级 `[data-te-panel="settings"]` SDK 接入卡。
- **修改契约**：
  - 将 `onSdkSettings` 正则精确收窄为：
    ```js
    const onSdkSettings = /^\/project\/[^/]+\/settings(?:\/api-keys)?\/?$/.test(window.location.pathname);
    ```
  - 当 `!onSdkSettings` 时统一执行 `cleanupOwned("settings")` 并提前返回。
- **证据与门禁**：
  - 刷新归档 `docs/quality/evidence/v2/org-settings-desktop.png`；
  - 在 `tests/e2e/ui-shell.spec.ts` 中新增硬断言：访问 `/organization/zhiwei-org/settings` 时 `locator('[data-te-panel="settings"]')` 计数为 `0`，访问 `/project/zhiwei-demo/settings` 与 `/project/zhiwei-demo/settings/api-keys` 时计数仍为 `1`。

### 3.2 Backlog #2：跨项目切换侧栏分组标题防重

- **精确代码位置**：`apps/gateway/public/js/nav-restructure.js` 第 `81–125` 行 `runNavRestructure()`（`const leaders = {};` 初始化前）。
- **根因**：通过顶栏/侧栏项目切换器在 `tree_eval-demo` 与 `云写作·灵小墨Agent评测` 之间执行 SPA 软跳转时，React 复用了部分侧栏菜单 DOM 节点；若新一轮各分组首项节点变化而旧节点上的 `data-te-nav-leader` / `data-te-nav-group` 未清除，CSS `::before` 伪元素会同时在多个节点上渲染重复分组标题。
- **修改契约**：
  - 在 `runNavRestructure()` 内初始化 `const leaders = {};` 之前，先遍历清除侧栏内所有历史分组头标记：
    ```js
    content.querySelectorAll("[data-te-nav-leader], [data-te-nav-group]").forEach(function (node) {
      node.removeAttribute("data-te-nav-leader");
      node.removeAttribute("data-te-nav-group");
    });
    ```
  - 严守水合安全红线：仅移除 `tree_eval` 自有 `data-te-nav-*` 属性，不删除、不搬移任何 React 托管节点。
- **证据与门禁**：
  - 在 `tests/e2e/ui-shell.spec.ts` 新增 `tree_eval-demo` 与 `云写作·灵小墨Agent评测` 双向跨项目切换用例，断言切换前后侧栏可见分组标题 `评测中心`、`提示词与调试`、`调用观测` 对应的 `[data-te-nav-leader]` 节点计数恒各为 `1`。

### 3.3 Backlog #3：空项目 `/project/:id/traces` 首次接入引导页汉化与代码框去痕

- **精确代码位置**：
  - `apps/gateway/public/i18n/dictionary.json`（`exact` 词条区）
  - `apps/gateway/public/js/debrand-sanitizer.js`（`debrandTextNodes()` 跳过 `code,pre` 规则及 `runDebrand()` 去痕扫描）
- **根因**：
  1. `debrandTextNodes()` 会先将普通文本节点中的 `Langfuse` 替换为 `tree_eval`，若 `dictionary.json` 仅收录 `Langfuse` 原文而未收录 `tree_eval` 变体（如顶部副标题 `Get your API keys first...`），词典精确匹配将落空；同时步骤 1–3 的标题、说明与按钮文案尚未完整收录。
  2. `debrandTextNodes()` 按规范跳过 `code,pre` 子树，导致引导页步骤 2 代码框内的提示词文本 `Install the Langfuse AI skill from github.com/langfuse/skills ...` 原样暴露上游仓库地址与品牌名。
- **修改契约**：
  1. 在 `apps/gateway/public/i18n/dictionary.json` 的 `exact` 中补齐引导页全套词条及 `Langfuse` / `tree_eval` 双变体：
     - 顶部状态与标题/副标题：`Waiting for first trace`、`Time to log your first trace, it only takes a minute`、`Get your API keys first, then ask your coding agent to add observability with Langfuse to your application.` 与 `... with tree_eval to your application.`；
     - 步骤 1：`Create API keys`、`Your application needs API keys to send traces to Langfuse.` 与 `... to tree_eval.`、`Create new API key`、`Manage API keys`；
     - 步骤 2：`Add tracing with your coding agent`、`Recommended`、`Paste this prompt into Claude, Cursor, Copilot, or another coding agent.`、`Copy prompt`、`or follow our docs to set up tracing manually`；
     - 步骤 3：`Run your app — traces will appear here`、`Once your app makes an LLM call, traces show up within seconds.`。
  2. 在 `apps/gateway/public/js/debrand-sanitizer.js` 的 `runDebrand()` 中显式扫描非 `[data-te-owned]` / 非 `[data-te-hidden]` 的 `code, pre` 节点：一旦文本匹配 `/github\.com\/langfuse\/skills/i`，定位其外层步骤卡片容器（优先匹配引导步骤行容器 `div.flex.gap-4` 或最近卡片容器，且排除 `isPageShell` / `isChromeHost`）并调用 `hideNode(stepCard, "external")`，确保零 `.remove()`、零水合破坏、零上游域名与品牌暴露。
- **证据与门禁**：
  - 在 `tests/e2e/ui-shell.spec.ts` 中通过登录态临时创建无 Trace 空项目，访问 `/project/:emptyId/traces`，执行 `assertDebrand`（零品牌残留）与 `expectNoEnglishUi`（零英文 UI 违规）校验，归档截图 `docs/quality/evidence/v2/traces-empty-onboarding-desktop.png`，并在 `finally` 中自动删除该临时空项目，确保环境保持 `tree_eval-demo` 与 `云写作·灵小墨Agent评测` 双演示项目整洁态。

### 3.4 Backlog #4：灵小墨样本单字 `U+FFFD` 乱码修复与筛选面板词条补齐

- **精确代码位置**：
  - `scripts/seed-lingxiaomo.mjs` `SINGLE_TURNS` 中 `["章节摘要·第 4 章", ...]` 条目（`车主留\uFFFD的工牌`）及历史归档文档中残存的 `U+FFFD` 字符；
  - `apps/gateway/public/i18n/dictionary.json`（`placeholders` 与 `exact`）。
- **修改契约**：
  1. 将 `scripts/seed-lingxiaomo.mjs` 中 `车主留\uFFFD的工牌` 修正为 `车主留下的工牌`，同步修复 `docs/quality/` 下历史文档中的 `U+FFFD` 替换符，使全仓文本文件 `U+FFFD` 扫描计数严格为 `0`；幂等重跑 `node scripts/seed-lingxiaomo.mjs` 更新运行库样本。
  2. 在 `apps/gateway/public/i18n/dictionary.json` 中补充：
     - `placeholders`：`"Filter values": "筛选值"`
     - `exact`：`"Show more values": "展开更多"`、`"Show less values": "收起"`、`"Show fewer values": "收起"`
  3. 刷新归档灵小墨调用链路实机截图 `docs/quality/evidence/lingxiaomo/traces.png`，并在 E2E 中断言筛选面板搜索框占位符与展开/收起按钮汉化生效。

---

## 4. 全量验收门禁与提交流程

| 门禁项 | 执行命令 / 检查手段 | 通过标准 |
| --- | --- | --- |
| Spec 先行独立提交 | `git commit -m "docs(spec): add Plan 1 backlog closure and Stitch maintenance spec"` | 独立位于功能与台账提交之前 |
| Stitch 只读探活 | `$STITCH_MCP_URL` JSON-RPC `tools/call` -> `get_project` | HTTP `200`，返回项目 `title`，16 张封版画面零改动 |
| 全仓乱码清零扫描 | 全仓扫描 `\uFFFD` | 命中数为 `0` |
| 网关契约单测与集成测试 | `cd apps/gateway && npm test` | `22 / 22` 全部通过，`apps/gateway/src/` 零改动 |
| 全量 Playwright E2E 门禁 | `./scripts/up-container.sh` + `cd tests/e2e && npx playwright test` | 核心 17 页双视口、操作流弹窗、深层设置/组织页、3 条既有真交互及本轮新增 4 项回归断言 100% 通过，`console.error === 0`、`pageerror === 0` |
| 敏感信息与缓存泄露审计 | 扫描暂存区与提交补丁（本地缓存目录、访问令牌、`STITCH_MCP_URL` 明文及受控网关域名） | 命中数为 `0`，干净推送至 `origin/main` |

---

## 5. 第 2 轮增量复审补丁契约（针对 `e82e517` 审查尾项收口）

经独立审查 `e82e517` 提交的 `git diff`，4 项 Backlog 主体逻辑、Stitch 只读手册初版及 199 个文本文件零 `U+FFFD` 已就位，但仍需补齐以下 **2 处精确增量尾项** 并完成实机回归验证：

### 5.1 尾项 #1：`debrand-sanitizer.js` 代码框去痕补齐 `langfuse.com` 外链兜底
- **代码定位**：`apps/gateway/public/js/debrand-sanitizer.js` 第 `186–200` 行（`runDebrand()` 内 `code, pre` 扫描逻辑）。
- **问题根因**：当前正则 `/github\.com\/langfuse\/skills/i` 仅拦截了 AI Skill 提示块；若上游空态或帮助代码块（非 `[data-te-owned]`）内出现 `langfuse.com`（如 `cloud.langfuse.com`、`langfuse.com/docs`），仍会因 `debrandTextNodes()` 跳过 `code,pre` 而原样暴露。
- **修改契约**：将匹配条件扩展为 `/(?:github\.com\/langfuse\/skills|langfuse\.com)/i.test(text)`，保持跳过 `[data-te-owned],[data-te-hidden]` 且避开 `isPageShell` / `isChromeHost` 后调用 `hideNode(stepCard, "external")`（严禁影响设置页 `[data-te-owned="true"]` 下的自建 SDK 代码示例）。

### 5.2 尾项 #2：`tests/e2e/ui-shell.spec.ts` 筛选面板软包裹改为强制展开硬断言 + 运行库乱码清零复核
- **代码定位**：`tests/e2e/ui-shell.spec.ts` 第 `824–835` 行（`cross-project switcher keeps sidebar section headers deduplicated and filter popover Chinese` 用例）。
- **问题根因**：当前写法使用 `if (await filterInput.isVisible().catch(() => false))` 与 `if (await showMoreBtn.isVisible().catch(() => false))` 条件包裹——当调用链页面左侧分面筛选抽屉默认折叠或筛选项未展开时，断言被静默跳过，无法真正锁死 `"Filter values" -> "筛选值"` 与 `"Show more values" -> "展开更多"` / `"收起"` 的汉化效果（违反 `AGENTS.md` 第 `1.1` 节第 5 条真断言门禁）。
- **修改契约**：
  1. 移除上述两处 `if (...isVisible())` 条件包裹；
  2. 在 `/project/:lxmoId/traces?dateRange=30d` 页面显式展开筛选面板/筛选项（若 `input[placeholder="筛选值"]` 初始不可见，先点击工具栏「筛选」/ 分面折叠按钮展开多值分面如「名称」），**无条件硬断言** `await expect(page.locator('input[placeholder="筛选值"]').first()).toBeVisible()`；同理显式展开含超过默认条数的分面组，点击 `展开更多` 后**无条件硬断言** `await expect(page.getByRole("button", { name: "收起" }).first()).toBeVisible()`；
  3. 执行 `./scripts/up-container.sh --reset --seed-all` 强制全量重置重灌（绕开 `scripts/seed-lingxiaomo.mjs` 第 `636–649` 行 `ingestSpansIdempotent()` 在 `existing >= spans.length` 时的幂等跳过），在 E2E 中检索或点开 `章节摘要·第 4 章` 断言运行态包含 `"车主留下的工牌"` 且全页零 `\uFFFD`，重新生成归档 `docs/quality/evidence/lingxiaomo/traces.png`。
  4. 跑通 `cd apps/gateway && npm test`（22/22）与 `cd tests/e2e && npx playwright test` 全量绿灯后，更新 `docs/quality/00-project-state.md` 并推送 `origin/main`。
