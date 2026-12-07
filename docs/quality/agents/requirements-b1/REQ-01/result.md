# REQ-01 界面盘点交接包

## 结论

Langfuse web 4.79.0 的可见导航集中在 `web/src/components/layouts/routes.tsx`。自托管项目内默认主侧栏分四组：可观测性（调用追踪、会话、用户）、上下文管理（技能、提示词、试验场）、评估（评分、评估器、人工标注、数据集、实验）、基础设施（AI 网关）。登录页品牌是 `LangfuseWordmark`，文档标题模板是「页面名 | Langfuse」。现有中文扩展 `langfuse-zh-ui` 有 502 条词典记录、493 个唯一键，用精确字符串匹配，并且故意不翻译表格单元格、输入值、代码和 Markdown。它能覆盖登录、侧栏和设置标题，但没有去掉「Langfuse」品牌，也漏了 Topics、Cloud status、Upgrade plan、部分危险操作和若干列表列名。

## 我的理解

这次盘点只回答「界面上有哪些真实英文，以及现成汉化覆盖到哪」。它不决定知微观测的视觉方案，也不改上游仓库。产品对外名称维持「知微观测」。下面的中文名是建议，供主 agent 冻结，不是已定文案。

## 隐含假设

- 面试演示走的是自托管 OSS，不依赖 Langfuse Cloud 的区域切换、Upgrade plan、Cloud status 和 Book a call。
- `experimentsV4Enabled` 打开时侧栏才出现 Experiments。源码里该入口有 feature flag。
- Topics 只在 `canViewTopics` 为真时出现，默认演示不一定看得到。
- Alerts 只在 v4 写入模式不是 legacy 时出现。
- 词典统计按 `dictionary.js` 顶层双引号键值对计，不执行该文件。

## 能证明的范围

- 能证明源码中的路由、侧栏标题、分组名、设置页 slug、登录页可见文案、标题拼接规则、Logo 组件和扩展的翻译机制。
- 能证明词典对下面列出的导航词和设置标题已有对应中文。
- 能证明扩展用精确匹配，并且用选择器和白名单限制翻译范围。

## 不能证明的范围

- 没有启动页面，不能证明这些字符串在当前 DOM 里的最终渲染顺序、折行或图标。
- 没有逐页打开 Traces、Sessions、Prompts、Datasets、Evaluators、Experiments、Playground、Settings，不能证明动态空态、图表轴和弹窗的全部文案。
- 不能证明 Cloud、SSO 和计费页在本机 OSS 里是否显示。
- 词典里保留「Langfuse」的译文是否出现在演示路径上，没有用浏览器验证。

## 与其他 agent 的冲突

本任务独立完成，没有读取 REQ-02 或 REQ-03 的产物。若他们把「不改技术实现」理解成连文档标题和 favicon 都不能换，那与本盘点冲突：这些品牌信号在源码里，不改源码就只能由外层替换。本任务不裁决该冲突。

## 需要冻结的字段

以下中文名是建议，不是已冻结文案。产品名仍是「知微观测」。

| 英文字段 | 建议中文 | 说明 |
| --- | --- | --- |
| Observability | 可观测性 | 侧栏分组 |
| Tracing | 调用追踪 | 分组内入口，路由仍是 traces |
| Traces | 调用链 | 追踪页签 |
| Observations | 观测记录 | 追踪页签 |
| Sessions | 会话 | |
| Users | 用户 | |
| Context management | 上下文管理 | 侧栏分组 |
| Skills | 技能 | 带 beta 标记 |
| Prompts | 提示词 | |
| Playground | 试验场 | |
| Evaluation | 评估 | 侧栏分组 |
| Scores | 评分 | |
| Evaluators | 评估器 | 路由 `/evals` |
| Human annotation | 人工标注 | 路由 `/annotation-queues` |
| Datasets | 数据集 | |
| Experiments | 实验 | 受 feature flag 控制 |
| AI Gateway | AI 网关 | 分组名是 Infrastructure，建议「基础设施」 |
| Overview | 概览 | 网关页 |
| Providers & Models | 供应商与模型 | |
| Gateway keys | 网关密钥 | |
| Home | 首页 | |
| Dashboards | 仪表盘 | |
| Projects | 项目 | |
| Settings | 设置 | |
| Go to... | 前往… | 命令菜单 |

不建议直接沿用词典里仍含 Langfuse 的句子。那些句子需要改成「知微观测」或改成不出现上游品牌的说法。

## 依据

### 侧栏与路由

文件：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/components/layouts/routes.tsx`

分组枚举原文：Observability、Context management、Evaluation、AI Gateway、Infrastructure。

| 界面英文 | 路由模板 | 分组 | 显示条件 |
| --- | --- | --- | --- |
| Go to... | 无 href，命令菜单 | Main | 始终在路由表 |
| Projects | `/organization/[organizationId]` | Main | 始终 |
| Overview | `/organization/[organizationId]/ai-gateway` | AI Gateway | 网关页可见 |
| Providers & Models | `/organization/[organizationId]/ai-gateway/models` | AI Gateway | 同上 |
| Gateway keys | `/organization/[organizationId]/ai-gateway/api-keys` | AI Gateway | 同上 |
| Tracing | `/project/[gatewayIngestionProjectId]/traces` | AI Gateway | 模型页可见时的外跳 |
| Home | `/project/[projectId]` | Main | 项目内 |
| Dashboards | `/project/[projectId]/dashboards` | Main | 项目内，也匹配 widgets |
| Tracing | `/project/[projectId]/traces` | Observability | 也匹配 observations |
| Sessions | `/project/[projectId]/sessions` | Observability | 项目内 |
| Users | `/project/[projectId]/users` | Observability | 项目内 |
| Topics | `/project/[projectId]/topics` | Observability | `canViewTopics` |
| Alerts | `/project/[projectId]/alerts` | Observability | 非 legacy 的 v4 写入模式，且有 alerts:read |
| Skills | `/project/[projectId]/skills` | Context management | skills:read，带 beta |
| Prompts | `/project/[projectId]/prompts` | Context management | prompts:read |
| Playground | `/project/[projectId]/playground` | Context management | 项目内 |
| Scores | `/project/[projectId]/scores` | Evaluation | 项目内 |
| Evaluators | `/project/[projectId]/evals` | Evaluation | evaluator:read 或 evaluationRule:read；旧路径 `/evals/legacy` |
| Human annotation | `/project/[projectId]/annotation-queues` | Evaluation | annotationQueues:read |
| Datasets | `/project/[projectId]/datasets` | Evaluation | datasets:read |
| Experiments | `/project/[projectId]/experiments` | Evaluation | feature flag `experimentsV4Enabled` |
| AI Gateway | 由过滤逻辑填第一个网关页 | Infrastructure | 有 projectId |
| Update | 无 href | Secondary | v4 升级 UI 可用 |
| Cloud status | 无 href | Secondary | Langfuse Cloud 且有事故 |
| Upgrade plan | 项目或组织 billing | Secondary | cloud hobby 且有计费权限 |
| Settings | `/project/[projectId]/settings` 与组织 settings | Secondary | 组织项还要有设置权限或已有项目 |
| Book a call | 无 href | Secondary | 组件 `BookACallButton` |
| Support | 无 href | Secondary | 组件 `SupportButton` |

追踪页签文件：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/navigation/utils/tracing-tabs.ts`。原文是 Traces、Observations，路径分别为 `/project/${projectId}/traces` 与 `/observations`。

网关 slug 文件：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/ai-gateway/constants/gatewayPageSlugs.ts`。overview 的 slug 是 `index`，models 是 `models`，apiKeys 是 `api-keys`。

### 登录、组织与项目入口

文件：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/auth/SignInPage.tsx`

可见原文包括：Sign in to your account、Email、jsdoe@example.com、Password、forgot password?、Sign in、Continue、Last used、No account yet?、Sign up、Unable to check SSO configuration. Please try again.、Invalid email address、Contact support if this error is unexpected。云环境另有缓存刷新说明和 `support@langfuse.com`。SSO 按钮名包括 Google、GitHub、GitLab、Azure AD、Okta 等，OSS 演示通常不会全部出现。

组织与项目切换的侧栏入口是 Projects。词典另有 Organizations、New organization、New project、Go to project。这些词在扩展白名单里，但本任务没有把组织列表页的每一个按钮逐行标到组件。

### 设置

项目设置文件：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/projects/ProjectSettingsPage.tsx`

标题与 slug：General `index`、API Keys `api-keys`、MCP & CLI `developer-tools`、LLM Connections `llm-connections`、Model Definitions `models`、Protected Labels `protected-prompt-labels`、Scores Configs `scores`、Members `members`、Integrations `integrations`、Exports `exports`、Batch Actions `batch-actions`、Audit Logs `audit-logs`、Notifications `notifications`、Billing `billing`、Organization Settings `organization`、V4 migration `v4-migration`。同文件还有 Transfer ownership、Delete this project。

组织设置文件：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/organizations/OrganizationSettingsPage.tsx`

标题：General、Feature Previews、API Keys、LLM Connections、Members、Audit Logs、Usage、Billing、SSO、Projects、V4 migration，以及 Delete this organization。

### 品牌位置

- 标题：`web/src/components/layouts/app-layout/hooks/useLayoutMetadata.ts` 第 31 行，`activePathName ? \`${activePathName} | Langfuse\` : "Langfuse"`。
- 登录标题：`web/src/components/layouts/default-head/getPageMetadata.ts`，Sign in | Langfuse、Sign up | Langfuse、Reset password | Langfuse。`og:site_name` 在 `DefaultHead.tsx` 写成 Langfuse。
- Logo：`web/src/components/design-system/LangfuseLogo/LangfuseLogo.tsx`，默认渲染 `LangfuseWordmark`，折叠时渲染 `LangfuseIcon`。图片 alt 为 Langfuse Logo。
- 词标：`web/src/components/design-system/LangfuseWordmark/LangfuseWordmark.tsx`，注释和默认 alt 是 Langfuse by ClickHouse。
- 顶栏：`web/src/components/nav/TopbarBrand.tsx`，`aria-label="Langfuse home"`。
- 加载：`web/src/components/layouts/Spinner.tsx` 使用 `LangfuseIcon`。
- favicon：`web/public/favicon.ico`、`web/public/favicon-16x16.png`、`web/public/favicon-32x32.png`，由 `DefaultHead.tsx` 引用。

在排除测试、stories、spec 和 `__tests__`、`__e2e__` 后，`web/src` 仍有 543 个文件出现字符串 Langfuse，合计 1745 次。其中大量是类型名、服务名和注释，不是界面文案。不能把这个数字当成可见品牌次数。

### 中文扩展

- 词典：`/Users/bigtree/Documents/ChatGPT/效果评测/langfuse-zh-ui/extension/dictionary.js`，516 行。顶层键值 502 条，唯一键 493 个。重复键 9 个：System、LLM-as-a-Judge、Categorical Scores、Numeric Scores、Boolean Scores、Create evaluator、New evaluator、Tools、No connections yet。
- 机制：`extension/translate.js`。`translate()` 先 trim 并折叠空白，再要求键精确存在于词典。它不是模糊或模型翻译。
- 扫描范围：按钮、label、th、部分 ARIA 角色、侧栏分组、h1 到 h3。h1 到 h3 还要命中白名单，并且详情页路径不翻译标题。
- 明确不翻译：`script,style,code,pre`、可编辑节点、带 `translate=no` 或 `data-no-translate` 的节点、表格单元格、CodeMirror、Monaco、Markdown、等宽文本、textarea 和 input。
- 识别页面：路径像 Langfuse 应用，并且标题以 Langfuse 结尾，或页面有 `https://langfuse.com` 链接。
- 词典已覆盖本交接列出的主导航和大部分设置标题。未覆盖：Topics、Cloud status、Upgrade plan、No account yet?、Protected Labels、V4 migration、Feature Previews、SSO、Transfer ownership、Delete this project、Delete this organization。
- 抽查列名时，词典缺少 User IDs、First Event、Last Event、Trace Count、Expected Output。Timestamp、Name、Input、Output、Latency、Total Cost、Environment、Tags、User、Status、Created At、User ID、Type 已在词典中。
- 仍保留上游品牌的译文有 7 个键，包括 Langfuse Home、Star Langfuse，以及实验和 AI Gateway 的长句。翻译结果仍含 Langfuse。

## 产物

- 本文件：`docs/quality/agents/requirements-b1/REQ-01/result.md`
- 未改上游仓库，未写其他质量文档。

## 验证

- 阅读了 routes、tracing-tabs、gateway slug、三个设置页、SignInPage、Logo、Wordmark、TopbarBrand、metadata 和扩展的 dictionary.js、translate.js。
- 用 Python 统计词典键、重复键和缺失导航词。
- 用 Python 统计非测试源码中的 Langfuse 字符串次数。
- 写完后用检索确认本文件包含全部交接标题。

## 风险/缺口

- 只换导航仍会从表格列、空态、图表、文档链接和词标认出 Langfuse。
- 精确匹配要求译文和界面空白完全一致。按钮里夹着图标或计数时会漏译。
- 若外层包装把标题改成「知微观测」，扩展现有的页面识别条件会失效，因为它依赖标题以 Langfuse 结尾。
- Experiments、Topics、Alerts、AI Gateway 是否出现取决于功能和部署，演示脚本需要先固定环境。

## 未完成

- 没有浏览器实测。
- 没有把 Playground 的全部按钮逐条列出。源码里能确认 Tools、Variables，以及扩展白名单里的工具、结构化输出和变量说明。
- 没有审计邮件模板和 SDK 报错文案。

## 建议下一步

主 agent 先冻结上表中的导航中文名。演示范围建议收成登录、项目入口、调用链、会话、提示词、数据集、评估器和设置。AI Gateway 只有在 compose 真正启动该服务时才纳入必测。汉化层不要复用「标题必须以 Langfuse 结尾」这个识别条件，也不要保留译文中的 Langfuse。

## 面试演示必须中文化的界面词

这些词都在上述源码或词典已核对的界面字符串中，按页面分组。

### 登录

Sign in to your account、Email、Password、forgot password?、Continue、Sign in、Sign up、No account yet?、Last used、Invalid email address、Reset password、Create an account。

### 组织与项目入口

Organizations、Projects、New organization、New project、Go to project、Home、Go to...、Settings、Support。

### 侧栏

Observability、Tracing、Sessions、Users、Context management、Skills、Prompts、Playground、Evaluation、Scores、Evaluators、Human annotation、Datasets、Experiments、Infrastructure、AI Gateway、Dashboards。

### 调用追踪

Traces、Observations、Timestamp、Name、Input、Output、Latency、Total Cost、Environment、Tags、User、Status、Trace ID、Input Tokens、Output Tokens、Total Tokens。

### 会话与用户

Sessions、Created At、User IDs、Trace Tags、Users、User ID、First Event、Last Event、Trace Count、Total Events、Total Tokens、Total Cost。

### 提示词与试验场

Prompts、Name、Type、Tags、Latest Version Created At、Number of Observations (7d)、All versions、Latest version per prompt、Playground、Tools、Variables、No LLM Connection Configured。

### 数据集、评估与实验

Datasets、Expected Output、Created At、Input Schema、Run Experiment、Evaluators、Name、Status、Score Name、Score Value、LLM-as-a-Judge、Experiments、Prompt & Model、Trace Scores、Observation Scores。

### 项目设置

Project Settings、General、API Keys、Members、LLM Connections、Model Definitions、Integrations、Scores Configs、Audit Logs、Notifications、Exports、MCP & CLI。

### AI Gateway

AI Gateway、Overview、Providers & Models、Gateway keys、Tracing。仅当网关服务可见时纳入演示。
