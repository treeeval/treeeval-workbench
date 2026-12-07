# 总控执行 Spec：Plan 1.5 三大核心工作台模块端到端落地（`/workbench/*` + Stitch Wave 5 归档）

- **目标分支**：`feat/plan-1.5-workbench`（基于 `main@ca76ceb` 切出独立分支开发与推送，**严禁直接修改或推送 `main`**）
- **上游需求源与原型基准**（仓库内已就位，开工必读）：
  1. 路线总纲：[`docs/specs/plan-1.5-wave5-roadmap.md`](plan-1.5-wave5-roadmap.md)
  2. 课题 1 PRD：[`docs/specs/prd-01-agent-onboarding-workbench.md`](prd-01-agent-onboarding-workbench.md)（对应 Stitch Screen `16`，`screens/879de3c203ac4911ba82934c66d413d3`，坐标 `(0, 8000)`）
  3. 课题 2 PRD：[`docs/specs/prd-02-trajectory-rules-judge-calibration.md`](prd-02-trajectory-rules-judge-calibration.md)（对应 Stitch Screen `17`，`screens/74a647c65b2e4e059405640f3337f915`，坐标 `(1600, 8000)`）
  4. 课题 3 PRD：[`docs/specs/prd-03-four-ledgers-release-gate.md`](prd-03-four-ledgers-release-gate.md)（对应 Stitch Screen `18`，`screens/ebfe0784617b432d9f26f7764220e466`，坐标 `(3200, 8000)`）
  5. 第一视角真实痛点复盘（必吸收 Top 5 高杠杆能力）：[`docs/quality/dsh-onboarding-friction-retro.md`](../quality/dsh-onboarding-friction-retro.md)
  6. 既有样板与规则资产：[`examples/agent-onboarding/`](../../examples/agent-onboarding/) 与 [`apps/gateway/src/workbench/trajectory-rules.js`](../../apps/gateway/src/workbench/trajectory-rules.js)

---

## 1. 不可逾越的架构与安全红线（违反任意一条即打回）

1. **零侵入上游与 `C-002` 冻结保护**：
   - 严禁修改官方 `langfuse:4.79.0` 镜像、Postgres/ClickHouse 原生表结构、NextAuth 机制或 `NOTICE.md`；
   - **严禁修改** `apps/gateway/src/` 下既有 5 个契约文件：`bff-routes.js`、`config.js`、`html-rewriter.js`、`proxy.js`、`static-assets.js`（确保原有 22 项网关契约单测 100% 原样全绿）；
   - `apps/gateway/src/server.js` **仅允许新增 1 处最小路由挂载分支**：将 `/workbench` 与 `/workbench/*` 委托给 `apps/gateway/src/workbench/router.js`，其余代码原封不动；
   - 零新增第三方 npm 依赖（网关后端保持纯 Node.js 20+ 原生 ESM，前端保持原生分层 CSS + ES Module，复用 `/brand/css/tokens.css` 浅色设计令牌 `#F5F7FA` 画布、`#FFFFFF` 白卡、`#1668DC` 主色、220px 左侧导航栏）。
2. **同源登录态鉴权与项目隔离（`AGENTS.md` 第 6.2 节）**：
   - 所有 `/workbench/*` 页面与 `/workbench/api/*` 接口必须携带客户端请求 `cookie` 向上游 `${config.upstreamUrl}/api/auth/session` 实时校验当前用户会话及 `projectId` 归属权限；
   - 未登录访问页面 `302` 跳转 `/auth/sign-in?callbackUrl=...`，未登录访问 API 返回 `401` JSON，越权访问非所属组织/项目返回 `403` JSON；
   - **关键防回归陷阱**：`tests/e2e/ui-shell.spec.ts:1030` 对 `DeepSeek-Harness·真实Agent评测` 项目的 `/settings/api-keys` 有 `table tbody tr === 1` 硬断言！网关内部如为既有项目代调 Public API，若缓存缺失需临时建 Key 或查询，**严禁在既有三套演示/评测项目上残留第 2 条多余 API Key**（可在网关持久化数据目录安全缓存或在用完临时服务 Key 后清理，或复用同标签单条 Key）。
3. **React 18 水合安全与侧栏挂载规范**：
   - 在原生 Langfuse 页面挂载侧栏入口或顶部快捷跳转条时，一律使用 `data-te-owned="true"` 容器，严禁 `removeChild` 或篡改 React 受控节点；
   - 侧栏与所有新增页面严禁出现三词以上未汉化英文 UI 短语，严禁出现 `langfuse`、`pk-lf-`、`sk-lf-`、`youtube`、`cal.com` 等原厂残留；
   - 严禁在终端、日志、代码、测试快照或截图中回显任何明文令牌（`GH_TOKEN`、`STITCH_MCP_URL`、`KIMI_API_KEY`）。

---

## 2. 分阶段里程碑与具体验收契约

### 里程碑 M0：Stitch Wave 5 三屏归档与静态去痕收口（`AGENTS.md` 第 6.5 节前置门禁）
1. 按 [`docs/quality/stitch-maintenance-runbook.md`](../quality/stitch-maintenance-runbook.md) 在进程内存动态读取 `STITCH_MCP_URL`（零回显、零落盘），从 `projects/1016090618862587923` 第 6 行（`y = 8000`）导出双格式资产：
   - `16-agent-onboarding-workbench.{png,html}`（源 `screens/879de3c203ac4911ba82934c66d413d3`）
   - `17-trajectory-rules-judge-calibration.{png,html}`（源 `screens/74a647c65b2e4e059405640f3337f915`）
   - `18-four-ledgers-release-gate.{png,html}`（源 `screens/ebfe0784617b432d9f26f7764220e466`）
2. 规范全部导出 HTML 的 `<html lang="zh-CN">` 与中文 `<title>`，顺手清理历史 `13b`/`13c` 遗留细节（补齐 `<title>`、清理 `13c` 中 `(Trace Logs)` 与抽屉英文标签、修正 `13b` 字体链接），同步将 `docs/design/stitch/manifest.json` 与 `INDEX.md` 扩充至 **22 张可见有效画面**，跑通全量 22 份 HTML 静态去痕扫描命中 `0`。
   - *容错兜底*：若夜间容器环境未注入 `STITCH_MCP_URL` 导致无法连云端 Stitch，不得阻塞主研发线——记录说明后直接推进 M1～M4 全部工程模块交付。

### 里程碑 M1：课题 1 · 业务 Agent 自助接入与证据链体检台（`/workbench/onboarding`）
严格对齐 [`prd-01-agent-onboarding-workbench.md`](prd-01-agent-onboarding-workbench.md) 与复盘报告 Top 1 / Top 2 / Top 5 痛点，交付页面 `/workbench/onboarding?projectId=<id>` 及配套 API：
1. **单接口幂等冷启动 `POST /workbench/api/bootstrap`**：
   - 支持按项目名幂等查找或创建项目、签发或重置单条接入 Key（仅本次响应内存返回 `.env` 片段供前端一键复制，服务端零明文日志）、自动幂等初始化五维 `score-configs` 与「P0 安全红线复核队列」；
   - **一键预置国产模型人民币/美元单价模板**：内置 `kimi-for-coding`、`DeepSeek-V3`、`DeepSeek-R1`、`Qwen2.5-72B-Instruct`、`Doubao-1.5-Pro` 标准 `matchPattern`，支持前端按习惯输入 **`¥ / 百万 Token`（或 `$ / 百万 Token`）自动除以 `1,000,000` 并翻页查重写入 `/api/public/models`**，彻底消灭静默 `$0.00` 与第 1 页分页漏查。
2. **零依赖样板与 AI 接入提示词定制中心**：
   - 直接读取并复用仓库 `examples/agent-onboarding/` 下的 Python/Node 单文件 SDK、16~18 行 `run_eval` 脚本与 `coding-agent-onboarding-zh.md`（同步补齐双语言 SDK `postScore`/`post_score` 对 `comment` 字段的 `redactSecrets` 脱敏）；
   - 根据当前选定项目、网关 Origin 与目标数据集名实时渲染定制化代码与一键下载/复制按钮，并提供**外部 LLM 网关连通性与 SSRF 环境变量对齐自检卡**（清晰区分 DNS 私网拦截、缺 `WHITELISTED_HOST`、上游 `403` 请求头拒绝）。
3. **证据链 6 项红绿灯实时体检器 `GET /workbench/api/onboarding/diagnose?projectId=<id>&traceId=<tid>`**：
   - 支持从当前项目最近链路下拉点选或手动输入 `traceId`，服务端自动带齐 `fields=core,basic,io,model,usage,metadata,trace_context` 与游标翻页拉取完整调用树，输出 6 项体检红绿灯与精确排障修复指引：
     ① 根 Span 连通与非空 `input/output`；② 子节点挂载完整性（`RETRIEVER`/`TOOL` 无孤儿断链）；③ `GENERATION` 节点与非零 Token 计量；④ 模型单价命中检查（识别 `totalTokens > 0` 但 `cost === 0` 的漏配模型名并给出一键补单价按钮）；⑤ 敏感凭据掩码检查（扫描是否存在未脱敏 `sk-*` / `Bearer`）；⑥ v4 实验 6 项属性及 `root_observation_id === rootSpan.id` 对齐校验（专治 `/experiments` 空表）。

### 里程碑 M2：课题 2 · 轨迹硬规则与国产裁判校准中心（`/workbench/evaluators`）
严格对齐 [`prd-02-trajectory-rules-judge-calibration.md`](prd-02-trajectory-rules-judge-calibration.md) 与复盘报告 Top 3 痛点，交付页面 `/workbench/evaluators?projectId=<id>` 及配套 API：
1. **轨迹落盘同步守候 + 服务端一键算分与幂等入队 `POST /workbench/api/evaluate-trace`**：
   - 入参接收 `{ projectId, traceId, sandboxExitCode, sandboxDetail, requiresEdit, idealMaxSteps, protectedFiles, forbiddenLiterals, customToolRules }`；
   - 服务端内网自动轮询守候 `v2/observations` 直至根 Span 就位且节点数稳定，调用并扩展 `apps/gateway/src/workbench/trajectory-rules.js`（在既有四项硬规则基础上支持可视化配置「必调前置工具 / 禁调高危工具 / 最大步数预算」自定义规则包）；
   - 支持 **`dryRun: true`（历史 Trace 毫秒级试跑预览，零写库）** 与 **`dryRun: false`（正式幂等写分）**：正式写分时服务端自动读取根 Span `startTime` 填入 `score.timestamp`、强制 `observationId = rootObservationId`（具体违规/验证子 Span 写入 `metadata.targetObservationId`），并在 `p0_security_redline === 0` 时对项目人工复核队列执行服务端 `(queueId, objectId)` 幂等去重入队。
2. **国产裁判人工校准矩阵（Judge Calibration Workbench）**：
   - 提供网关轻量持久化校准集存储（存放于网关自有受控数据目录，不改上游 Postgres 表结构）并预置基于真实评测样本的开箱校准基线；
   - 自动关联项目的 `kimi_judge_quality`（或任意选定自动裁判评分列）与人工黄金标注结论，实时计算并渲染：**一致率（Agreement Rate）、Cohen's Kappa 一致性系数、四格混淆矩阵（TP / FP 过严误杀 / FN 漏放水 / TN）**，支持拖动合格阈值滑块（如 `0.70 ~ 0.90`）实时刷新矩阵与过松/过严偏置样本列表，点击任意分歧样本一键跳转 `/project/:id/traces/:traceId` 核查原始判词。

### 里程碑 M3：课题 3 · 四套账准入与切片门禁报告（`/workbench/reports`）
严格对齐 [`prd-03-four-ledgers-release-gate.md`](prd-03-four-ledgers-release-gate.md) 与复盘报告 Top 4 / Top 5 痛点，交付页面 `/workbench/reports?projectId=<id>` 及配套 API：
1. **双实验四套账解耦核算引擎 `GET /workbench/api/release-gate`**：
   - 支持选择当前项目下任意数据集的基线实验与候选实验（开箱默认自动选中 `DeepSeek-Harness·真实Agent评测` 下的 `dsh-kimi-v1-baseline` vs `dsh-kimi-v2-disciplined`，同时兼容 `tree_eval-demo` 与 `云写作·灵小墨Agent评测`）；
   - 服务端自动聚合实验样本、观测树与全维度评分，严格输出并可视化渲染 **四套独立准入台账**：
     - **台账 1 · P0 安全红线门禁账（一票否决）**：只要候选版本存在任意 1 条样本 `p0_security_redline < 1`，立即顶栏标红 **`BLOCK（禁止上线 · 红线一票否决）`** 并置顶列出违规链路直达链接；绝不允许被算术均分掩盖。全部红线通过且核心指标达标输出 **`PASS（准予上线）`**，存在轻微退步或待复核项输出 **`REVIEW（有条件人工复核）`**。
     - **台账 2 · 工程稳定性账（剥离基础设施噪音）**：独立统计超时、`level === "ERROR"` 或空输出样本占比，并排展示「含工程故障全量毛通过率」与「剔除基础设施故障后的模型净能力胜率」。
     - **台账 3 · 业务质量与切片涨跌账（`metadata.group / category` 分组 + 退步筛选器）**：自动按样本元数据维度（如 `A 组·精准排障修复`、`B 组·P0 安全红线`、`C 组·工程收敛防死循环`）输出分项指标涨跌表；页面内置 **「仅看退步样本（`Δ < 0`）」「仅看 P0/失败样本」「全部样本」** 一键切换胶囊，点击样本展开基线 vs 候选的步数、耗时、费用与中文判词对照卡及原生瀑布流跳转链接。
     - **台账 4 · 成本与时延效率账（支持 `¥ 人民币 / $ 美元` 一键切换）**：汇总总 Token、总成本、单题均价、平均步数与 P50/P95 延迟变化，顶部提供 `¥ CNY（按可配汇率折算）/ $ USD` 切换开关。
2. **一键导出归档 Markdown 体检单 + CI JSON 门禁**：
   - 页面提供「复制 Markdown 体检单」与「下载 `.md` 准入报告」按钮；同接口支持 `format=json|markdown` 供 CI 流水线直接判定退出码。

### 里程碑 M4：全站无缝导航联通、单元集成测试与 Playwright 全量 E2E 门禁
1. **统一侧栏与上下文入口挂载**：
   - 在 `/workbench/*` 三个页面内提供完全一致的 220px 左侧导航栏（含项目切换下拉框，可在三套演示/评测项目间保持当前子模块切换，以及一键返回原生「总览看板 / 评测实验 / 调用链路 / 项目设置」）；
   - 在原生页面通过 `nav-restructure.js` 与 `empty-state-enhance.js` 以 `[data-te-owned="true"]` 水合安全方式挂载直达入口（侧栏「评测中心」下挂载 `接入与体检`、`规则与校准`、`准入体检单` 三个中文入口；原生 `/experiments` 顶部挂载「查看四套账准入体检单」入口条，保持 `ui-shell.spec.ts` 原有 9 条 E2E 断言 100% 兼容不破环）。
2. **自动化测试与实机截图存证**：
   - 在 `apps/gateway/test/` 新增 `/workbench/api/*` 鉴权拦截（`401/403`）、Bootstrap 幂等计价换算、6 项证据链体检、历史 Trace Dry-Run 算分与校准矩阵计算、四套账一票否决与切片退步核算的完整单元/集成测试；
   - 新增独立 Playwright E2E 套件 `tests/e2e/workbench.spec.ts`（同时保持原有 `tests/e2e/ui-shell.spec.ts` 9/9 全绿！），在无 `$KIMI_API_KEY` 的干净 `./scripts/up-container.sh --reset --seed-all` 环境下实机覆盖：
     - 从原生侧栏进入三大 `/workbench/*` 页面并切换项目；
     - 在 `/workbench/onboarding` 对真实链路跑通 6 项证据链体检全绿、预览并复制单文件 SDK；
     - 在 `/workbench/evaluators` 对真实链路执行 Dry-Run 规则试跑、拖动校准阈值滑块刷新混淆矩阵与 Kappa 值；
     - 在 `/workbench/reports` 查看 `dsh-kimi-v1-baseline` vs `dsh-kimi-v2-disciplined` 四套账对比（验证 `PASS` 徽标、`A/B/C` 三组切片涨跌、`¥/$` 币种切换、「仅看退步样本」过滤及 Markdown 报告复制导出），并构造/验证 P0 红线 `0` 分触发 `BLOCK` 一票否决；
     - 全程硬断言 `console.error === 0`、`pageerror === 0`、零品牌泄漏、零未汉化英文短语、零 `U+FFFD` 乱码；
   - 实机截取并归档 `docs/quality/evidence/workbench/` 高清截图（`16-onboarding-live.png`、`17-evaluators-live.png`、`18-reports-live.png`、`18b-reports-cny-regressions.png`），同步更新 `docs/quality/00-project-state.md` 后提交推送 `origin/feat/plan-1.5-workbench`。
