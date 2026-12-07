# IMP-04 词典缺口复核

## 结论

按 Langfuse web 4.79.0 源码逐项核对后，`apps/gateway/public/dictionary.json` 已覆盖侧栏和设置标题，译文值中没有 Langfuse。原扩展词典 `/Users/bigtree/Documents/ChatGPT/效果评测/langfuse-zh-ui/extension/dictionary.js` 仍有 7 个译文值带 Langfuse；网关 JSON 中对应译文已改为“知微观测”或去掉品牌。

当前词典还不能直接达到 REQ 演示路径的完整中文覆盖。登录页缺 2 个提示词，五个演示列表合计缺 17 个表头或操作词。侧栏词和设置标题没有缺项。报告只复核词典，不改词典。

## 我的理解

本任务只回答两件事：一是词典译文里是否还露出 Langfuse，二是 REQ 演示会看到的真实英文词是否已有精确词典键。中文建议只作为补词候选，不是已冻结文案。产品名继续使用「知微观测」。

## 隐含假设

- 演示入口走 `/Users/bigtree/Documents/ChatGPT/langfuseCN/apps/gateway/public/brand.js` 加载 `/brand/dictionary.json`。
- 评估器演示使用当前 `/project/[projectId]/evals` 的 v2 页面。旧版评估日志表中的 `Score Name`、`Score Value` 不列入核心缺词。
- AI Gateway、Cloud status、Upgrade plan、Topics 等条件入口仍按词典覆盖处理，但不纳入核心演示主流程。
- 词典匹配按折叠空白后的精确键处理；大小写不同的键必须分别存在。

## 能证明的范围

- 能证明 `dictionary.json` 有 510 个键，值里没有 Langfuse 或 langfuse。
- 能证明原扩展词典有 502 条键值、493 个唯一键，其中 7 个译文值仍带 Langfuse。
- 能证明 `routes.tsx` 的全部路由标题和项目/组织设置页标题都能在 `dictionary.json` 找到精确键，包括 `Human annotation` 与 `Human Annotation` 两个大小写变体。
- 能证明下列 19 个英文词真实存在于 REQ 演示路径对应源码，且 `dictionary.json` 没有对应键。

## 不能证明的范围

- 没有启动 Docker 或浏览器，不能证明这些词在最终 DOM 的渲染顺序、默认列宽和折行。
- 不能证明所有动态 toast、错误提示和图表说明，因为本次只抽查登录、侧栏、五个列表和设置标题。
- 不能证明 `Last used` 在正常账号状态下是否每次显示，源码中有 `hidden/block` 条件。

## 与其他 agent 的冲突

REQ-01 按原扩展词典统计出 7 个 Langfuse 译文残留，这个结论对 `dictionary.js` 仍成立。当前网关 `dictionary.json` 已补齐 `Topics`、`Cloud status`、`Upgrade plan`、`No account yet?`、`Protected Labels`、`V4 migration`、`Feature Previews`、`SSO`、`Transfer ownership`、删除项目/组织等键，并清掉译文品牌。两份文件不能混用统计口径。REQ-01 的演示词清单还漏了若干当前列表表头，本报告按源码补齐。

## 需要冻结的字段

以下中文均为建议，需主 agent 确认后再进词典：

| 场景 | 英文原文 | 建议中文 | 源码 |
| --- | --- | --- | --- |
| 登录 | Last used | 上次使用 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/auth/SignInPage.tsx:969` |
| 登录 | Invalid email address | 邮箱地址无效 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/auth/SignInPage.tsx:772` |
| 调用链列表 | Observation Levels | 观测级别 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/traces/TracesTable.tsx:818` |
| 调用链列表 | Session | 会话 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/traces/TracesTable.tsx:1001` |
| 调用链列表 | Action | 操作 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/traces/TracesTable.tsx:1249` |
| 会话列表 | Add to Annotation Queue | 加入人工标注队列 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/sessions/SessionsTable.tsx:565` |
| 提示词列表 | Versions | 版本数 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/prompts/components/PromptTable.tsx:325` |
| 提示词列表 | Latest Version Created At | 最新版本创建时间 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/prompts/components/PromptTable.tsx:343` |
| 提示词列表 | Number of Observations (7d) | 观测数（近 7 天） | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/prompts/components/PromptTable.tsx:357` |
| 提示词列表 | Latest version per prompt | 每个提示词的最新版本 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/prompts/PromptsPage.tsx:143` |
| 提示词列表 | All versions | 所有版本 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/prompts/PromptsPage.tsx:149` |
| 数据集列表 | Items | 条目 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/datasets/components/DatasetsTable.tsx:378` |
| 数据集列表 | Last Run | 最近运行 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/datasets/components/DatasetsTable.tsx:398` |
| 数据集列表 | Input Schema | 输入结构 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/datasets/components/DatasetsTable.tsx:404` |
| 数据集列表 | Expected Output Schema | 期望输出结构 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/datasets/components/DatasetsTable.tsx:421` |
| 评估器列表 | Cost (7d) | 费用（近 7 天） | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/evals/v2/pages/EvaluatorsPage.tsx:433` |
| 评估器列表 | Created by | 创建者 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/evals/v2/pages/EvaluatorsPage.tsx:465` |
| 评估器列表 | Created at | 创建时间 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/evals/v2/pages/EvaluatorsPage.tsx:474` |
| 评估器列表 | Updated at | 更新时间 | `/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/evals/v2/pages/EvaluatorsPage.tsx:484` |

原扩展词典仍有 Langfuse 的 7 个译文值：

| 键 | 原扩展译文 | 网关 JSON 当前译文 |
| --- | --- | --- |
| Langfuse Home | Langfuse 首页 | 首页 |
| Star Langfuse | 在 GitHub 收藏 Langfuse | 在 GitHub 收藏这个项目 |
| Test single prompts and model configurations via Langfuse UI. | 通过 Langfuse 界面测试单个提示词和模型配置。 | 在知微观测里测试单个提示词和模型配置。 |
| Set up an experiment webhook to start remote experiments from Langfuse. Your service receives the selected dataset and run config, executes the experiment, and posts results back. | 设置实验 Webhook，从 Langfuse 启动远程实验。你的服务会接收所选数据集和运行配置，执行实验并回传结果。 | 设置实验 Webhook，从知微观测启动远程实验。你的服务会收到数据集和运行配置，执行后把结果传回来。 |
| Keep experiment results in Langfuse | 将实验结果保留在 Langfuse 中 | 将实验结果保留在知微观测中 |
| On self-hosted Langfuse, the AI Gateway runs as a separate service. Deploy it next to your Langfuse instance to configure provider connections, models and gateway keys. | 在自托管 Langfuse 中，AI 网关作为独立服务运行。请将它部署到 Langfuse 实例旁，以配置供应商连接、模型和网关密钥。 | 自托管时，AI 网关是独立服务。部署好之后，可以配置供应商、模型和网关密钥。 |
| Get your API keys first, then ask your coding agent to add observability with Langfuse to your application. | 先获取 API 密钥，然后让你的编程智能体为应用接入 Langfuse 可观测性。 | 先拿到 API 密钥，再让编程助手把观测接到你的应用里。 |

## 依据

- 侧栏标题：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/components/layouts/routes.tsx`。
- 登录页：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/auth/SignInPage.tsx`。
- 项目设置：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/projects/ProjectSettingsPage.tsx`。
- 组织设置：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/organizations/OrganizationSettingsPage.tsx`。
- 调用链列表：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/traces/TracesTable.tsx`。
- 会话列表：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/sessions/SessionsTable.tsx`。
- 提示词列表：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/prompts/components/PromptTable.tsx` 与 `PromptsPage.tsx`。
- 数据集列表：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/datasets/components/DatasetsTable.tsx`。
- 评估器列表：`/Users/bigtree/Documents/ChatGPT/langfuse/web/src/features/evals/v2/pages/EvaluatorsPage.tsx`。
- 原扩展词典：`/Users/bigtree/Documents/ChatGPT/效果评测/langfuse-zh-ui/extension/dictionary.js`。
- 当前网关词典：`/Users/bigtree/Documents/ChatGPT/langfuseCN/apps/gateway/public/dictionary.json`。

## 产物

- 复核报告：`docs/quality/agents/implementation-b1/IMP-04/result.md`
- 机器可读证据：`docs/quality/agents/implementation-b1/IMP-04/evidence/dictionary-gap-check.json`

## 验证

- 用 Python 解析 `dictionary.js`，统计 502 条键值、493 个唯一键，并列出 7 个译文值含 Langfuse 的条目。
- 用 Python 解析 `dictionary.json`，确认 510 个键，且没有任何译文值含 Langfuse 或 langfuse。
- 用 Python 对 `routes.tsx`、两个设置页和五个列表源码做精确键比对，确认侧栏和设置标题无缺项，19 个缺词均有源码行号。
- 证据文件保存了两个字典的 SHA-256、品牌残留清单和核心缺词清单。

## 风险/缺口

- 补词后仍依赖精确匹配。界面里多出图标、计数或不可见空白时，键可能不命中。
- `brand.js` 的 `translate` 对超过 180 字符的文本直接返回空，长说明句即使进词典也不会翻。
- `Invalid email address` 是表单错误消息，当前 JSON 缺键；即使补键，也要确认网关脚本会扫描错误文本节点。
- 旧版评估器页 `/evals/legacy` 仍有 `Generated Score Name`、`Total Cost (7d)`、`Result`、`Logs` 等英文列。当前路由默认走 v2 页面，旧页是否开放需要演示环境确认。
- REQ-01 清单中的 `Score Name`、`Score Value`、`Prompt & Model` 属于评估日志或实验表单，不在本次五个列表核心范围，未纳入 19 个核心缺词。

## 未完成

- 未启动浏览器实测。
- 未改词典。
- 未审计动态 toast、图表说明和长帮助文案的全量覆盖。

## 建议下一步

先冻结上表 19 个建议译文并补进 `dictionary.json`。补完后用同一脚本重跑精确键比对，再启动浏览器抽查登录、五个列表和设置页，确认缺词消失且译文没有重新出现 Langfuse。
