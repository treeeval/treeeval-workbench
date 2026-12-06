# tree_eval Stitch 交互稿

视觉基准是 Stitch 项目 `1016090618862587923`，设计系统 `Tree Eval Precision Workbench`（`assets/37aa066512374808890d99e6d0b83b13`）。云端画布已完成无损收口与 Plan 1.5 扩展归档：包含 16 张 Wave 1–4 封版主稿、3 张独立交互补充稿及 3 张 Wave 5（`/workbench/*`）核心工作台模块交互稿，共 **22 张**可见有效画面（其余 54 张历史同态重试废稿统一设为 `hidden: true` 软隐藏）。全量 22 份 HTML 去痕静态扫描（`langfuse`、`youtube`、`cal.com`、`github.com/langfuse`、`Configure Tracing`、`v4.79.0`、`pk-lf-`、`sk-lf-`）命中数均为 `0`。

## Wave 1

| 编号 | 画面 | 验收状态与说明 |
| --- | --- | --- |
| 01 | [登录工作台（报错校验态）](screens/01-login.png) | 第 2 轮验收通过（已重新挂载至画布第 1 行第 1 列）。移除右侧安全卡与底部延迟条，保留居中 400px 纯白单卡与行内红字错误提示。 |
| 02 | [组织与项目空间](screens/02-org-projects.png) | 首轮验收通过，保持不变。白侧栏与项目卡规范。 |

## Wave 2

| 编号 | 画面 | 验收状态与说明 |
| --- | --- | --- |
| 03 | [数据集空态](screens/03-datasets-empty.png) | 首轮验收通过，保持不变。三步引导与三张建表卡规范。 |
| 04 | [数据集详情](screens/04-datasets-detail.png) | 第 2 轮验收通过。补全左栏「数据集」高亮激活态，`理想输出` 列规范单行省略号不硬裁切。 |
| 05 | [评测实验对比](screens/05-experiments-compare.png) | 第 2 轮验收通过。`样本` 列 5 行灰色引用框改为规范 2 行截断并留足底内边距，消除汉字腰斩。 |
| 06 | [自动评估器](screens/06-evaluators-list.png) | 第 2 轮验收通过。补齐左上角蓝底图标与 `#1668DC` 主按钮；第 3 模板卡完整显示「JSON 结构合规校验」；`采样率` 单行不折行。 |
| 07 | [评估器配置抽屉](screens/07-evaluator-drawer.png) | 第 2 轮验收通过。640px 抽屉改为纯白不透明底 + 半透明遮罩消除叠字；补齐作用范围/采样率与单条中文样例试跑预览区；恢复蓝底图标与主按钮。 |
| 08 | [人工标注](screens/08-annotation-workbench.png) | 首轮验收通过，保持不变。三栏打分工作台规范。 |

## Wave 3

| 编号 | 画面 | 验收状态与说明 |
| --- | --- | --- |
| 09 | [提示词管理](screens/09-prompts-list.png) | 第 2 轮验收通过。移除 `PROMPT REGISTRY` 徽章；加宽 `更新人 / 时间` 与 `操作` 列并设 `whitespace-nowrap`，消除叠字与竖排。 |
| 10 | [提示词版本 Diff](screens/10-prompt-version-diff.png) | 首轮验收通过，保持不变。时间轴与红绿行级 Diff 规范。 |
| 11 | [在线调试](screens/11-playground.png) | 首轮验收通过，保持不变。双模型并排对比输出规范。 |

## Wave 4

| 编号 | 画面 | 验收状态与说明 |
| --- | --- | --- |
| 12 | [总览看板](screens/12-overview.png) | 第 2 轮验收通过。修复「模型用量与成本分布」右侧 Token 列完整右对齐；移除「账单详情」链接；统一左上角蓝底图标。 |
| 13 | [调用链路与抽屉（输入 Tab）](screens/13-traces-drawer.png) | 第 2 轮验收通过。左侧筛选折叠为 40px 窄条，右侧 640px 抽屉改为浮层覆盖（输入 Tab）；底层全宽列表完整横向展示列头、统计与分页。 |
| 14a | [多轮会话](screens/14a-sessions.png) | 第 2 轮验收通过。补全左栏「多轮会话」高亮激活态；右上角 3 个操作按钮均单行显示不折行。 |
| 14b | [评分记录](screens/14b-scores.png) | 第 2 轮验收通过。移除右上角版本号徽章；左栏「评分记录」去掉右侧粗竖条，统一 `#EEF5FF` 底 + `#1668DC` 字。 |
| 15 | [项目设置与密钥管理](screens/15-project-settings.png) | 第 2 轮验收通过。恢复 `#1668DC` `+ 新建密钥` 主按钮、操作按钮边框与 SDK Tab 样式；密钥前缀统一替换为 `pk-te-****demo` / `sk-te-****demo`。 |

## 独立交互补充稿（画布第 5 行归档）

| 编号 | 画面 | 验收状态与说明 |
| --- | --- | --- |
| 01b | [登录工作台（正常初始态）](screens/01b-login-normal.png) | A 类独立交互补充稿。居中 400px 纯白单卡正常初始输入态（与 `01` 报错校验态互补），落盘 HTML 已统一 `lang="zh-CN"` 与中文标题。 |
| 13b | [调用链路（纯列表与筛选树展开态）](screens/13b-traces-filter-list.png) | A 类独立交互补充稿。左侧多维分面筛选树（环境/模型/评测分维度/业务标签/执行状态）完整展开态与主列表联动展示（与 `13` 抽屉浮层态互补）。 |
| 13c | [调用链路抽屉（评测分理由 Tab）](screens/13c-traces-score-rationale.png) | A 类独立交互补充稿。右侧详情抽屉切换至「评测分理由」Tab 后的综合评定、多维得分条、裁判模型配置与核查评语视图（与 `13` 输入 Tab 互补）。 |

## Wave 5 · Plan 1.5 三大核心工作台（画布第 6 行归档）

| 编号 | 画面 | 验收状态与说明 |
| --- | --- | --- |
| 16 | [业务 Agent 自助接入与证据链体检台](screens/16-agent-onboarding-workbench.png) | Plan 1.5 课题 1 定稿（`/workbench/onboarding`）。左栏三景自助接入向导、双语言零依赖单文件 SDK 与 15 行拉题跑测脚本定制，右栏证据链红绿灯实时体检仪与 50/30/20 题库配比守卫。 |
| 17 | [轨迹硬规则与国产裁判校准中心](screens/17-trajectory-rules-judge-calibration.png) | Plan 1.5 课题 2 定稿（`/workbench/evaluators`）。顶部硬规则与 Kimi-K2 Kappa 校准概览卡，左栏确定性轨迹断言规则编排表，右栏单条真实链路轨迹试跑预览与人工黄金集校准矩阵。 |
| 18 | [四套账准入与切片门禁报告](screens/18-four-ledgers-release-gate.png) | Plan 1.5 课题 3 定稿（`/workbench/reports`）。顶栏 PASS/BLOCK/REVIEW 准入印章与四元 SHA-256 可比性锁，中部四套账独立看板（P0 红线、工程未完赛剥离、正式质量、有效成本），下部业务分桶切片涨跌表与退化样本直达卡。 |
