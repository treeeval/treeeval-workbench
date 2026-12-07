# Spec: tree_eval 国产化 AI 评测工作台全量 Stitch 交互稿与需求规格

- **项目路径**：`/Users/bigtree/Documents/ChatGPT/langfuseCN`
- **产品名称**：`tree_eval`
- **目标产物**：在现有 Stitch 项目中补全并打磨 **15 屏高保真桌面端交互稿**（覆盖全功能闭环、空态、列表态、详情抽屉与配置弹窗），全部导出截图与 HTML 至 `docs/design/stitch/`，作为下一阶段 `apps/gateway` 代码重构的唯一视觉与交互验收基准。
- **既有 Stitch 基准（必须复用，严禁另起炉灶）**：
  - Stitch Project ID：`1016090618862587923`（`tree_eval 国产化AI评测工作台`）
  - Stitch Design System ID：`assets/37aa066512374808890d99e6d0b83b13`（`Tree Eval Precision Workbench`）
  - 已有 6 屏初稿（按本 Spec 核对、精修或补齐深层交互态）：登录工作台、总览看板、数据集管理、自动评估器、调用链路、提示词管理。

---

## 1. 架构与工程可行性红线（防返工）

1. **反代注入兼容约束**：`tree_eval` 底层为官方 `langfuse:4.79.0` 镜像，前端改造通过 `apps/gateway` 注入 CSS/JS 完成。所有 Stitch 交互稿必须贴合 Langfuse 4.79.0 原生骨架（左侧固定导航 + 52px 顶栏面包屑 + 主画布卡片/表格/右侧抽屉），不得设计需要重写后端 API 或破坏 Next.js 路由的虚构布局。
2. **统一视觉令牌（国内主流克制 B 端）**：
   - 模式：仅浅色模式（Light Mode），无渐变、无深色侧栏、无装饰插画、无紫色原版链接。
   - 色板：画布 `#F5F7FA`｜卡片 `#FFFFFF`｜边框 `1px solid #E5E6EB`｜主色 `#1668DC`（选中浅底 `#EEF5FF`）｜文本 `#1D2129` / `#4E5969` / `#86909C`｜低饱和语义色（绿 `#00B42A`、橙 `#FF7D00`、红 `#F53F3F`）。
   - 尺寸与字体：侧栏 `220px`（`#FFFFFF`）｜顶栏 `52px`｜主圆角 `6px`（标签 `4px`）｜字体 `Inter, 'PingFang SC', 'Microsoft YaHei', sans-serif`｜表格数字强制 `tabular-nums`。
3. **统一左侧导航 IA（所有业务屏强制一致）**：
   - 顶部：`tree_eval` 单字标（无版本号）
   - **评测中心**：数据集、评测实验、自动评估器、人工标注、评分记录
   - **提示词与调试**：提示词管理、在线调试
   - **调用观测**：总览看板、调用链路、多轮会话
   - 底部：项目设置、工作空间切换器（如「华东研发中心 / 客服大模型项目」）
   - **强制隐藏/清零项**：`AI 网关`、`技能(Beta)`、`告警`、`用户`、`仪表盘`、GitHub 收藏卡片、`v4.79.0 OSS`、`预约交流`、`帮助与支持`、组织页 `Claude Code/Codex` 横幅、一切 `<video>` / YouTube / `langfuse.com` 外链与 `Configure Tracing` 按钮。

---

## 2. 全量 15 屏交互稿清单与分 Wave 交付计划

### Wave 1：空间入口与基础壳层（2 屏）
| 编号 | 文件名 | 页面 / 交互态 | 核心功能与细节要求 |
| --- | --- | --- | --- |
| 01 | `01-login` | 登录工作台 | 400px 居中纯白卡、单字标 `tree_eval` + 副标题、邮箱/密码输入框（带密码显隐）+ 行内错误提示条范例；无注册/找回密码紫链、无 OAuth、无版本号 |
| 02 | `02-org-projects` | 组织与项目空间页 | 顶部面包屑 +「+ 新建项目」主按钮；项目卡片网格（展示项目名、近 7 天调用量、数据集数、评估器数、快捷进入/设置入口）；移除顶部推广横幅与侧栏外链 |

### Wave 2：评测中心全链路（6 屏，核心重点）
| 编号 | 文件名 | 页面 / 交互态 | 核心功能与细节要求 |
| --- | --- | --- | --- |
| 03 | `03-datasets-empty` | 数据集管理（空态引导） | 彻底替换原版演示视频；顶部 3 步中文引导条 + 居中 3 张场景化建表卡（问答/理想输出集、Agent 轨迹评测集、CSV/JSONL 批量导入含「下载 UTF-8 模板」） |
| 04 | `04-datasets-detail` | 数据集详情与样本抽检 | 复用「样本 Items / 实验 Runs」双 Tab 骨架；样本列表 + 右侧滑出样本详情抽屉（Input / Expected Output / Metadata 结构化查看与单条编辑、一键发起实验） |
| 05 | `05-experiments-compare` | 评测实验与多版本对比矩阵 | 核心闭环页：顶部基线实验 vs 候选实验选择条（如 `Prompt v13 + Qwen2.5` vs `Prompt v14 + DeepSeek-V3`）；指标对比卡（准确率/忠实度/均耗时/单次成本 Delta）；下方样本级并排输出 Diff 与分差高亮表 |
| 06 | `06-evaluators-list` | 自动评估器（模板 + 规则列表） | 运行状态摘要条 + 4 张中文预置模板卡（回答准确性校验、幻觉与事实核查、JSON 结构合规校验、客服满意度评分）+ 已配置评估器表格（含作用范围、采样率、启停开关、执行数、均分） |
| 07 | `07-evaluator-drawer` | 自动评估器配置与试跑抽屉 | 列表背景 + 右侧 640px 抽屉：裁判模型选择、中文评分 Prompt 编辑器（高亮 `{{input}}`/`{{output}}`/`{{expected_output}}` 变量）、作用范围与采样率设置、底部「单条中文样例试跑」结果预览区 |
| 08 | `08-annotation-workbench` | 人工标注队列与分屏工作台 | 左侧待标注样本队列（含进度 `12/50` 与筛选）；中间用户输入与模型完整回复对照区；右侧多维度打分项（准确性/流畅度/安全合规 + 修正参考答案输入框 + 快捷键「提交并下一条」） |

### Wave 3：提示词工程与在线调试（3 屏）
| 编号 | 文件名 | 页面 / 交互态 | 核心功能与细节要求 |
| --- | --- | --- | --- |
| 09 | `09-prompts-list` | 提示词管理（列表态） | 搜索框 + 环境/业务标签胶囊（`production`/`staging`/业务标签）+ Chat/Text 分段切换 + 列表（版本、生效标签、变更说明、近 7 天调用、在线调试/版本操作） |
| 10 | `10-prompt-version-diff` | 提示词详情与版本 Diff | 左栏 260px 纵向版本时间轴（勾选两版对比）；右栏顶部操作栏（设为 `production`、版本对比 Diff、在线调试打开、新建版本），主体为 System/User 双版本红绿行级 Diff 与变量高亮 |
| 11 | `11-playground` | 在线调试（Playground） | 左栏 System/User 消息编辑与变量值面板；右栏支持双模型并排对比输出（如 `DeepSeek-V3` vs `Qwen2.5-72B`，显示耗时/Token/成本）；顶部提供「加载提示词」「保存到提示词库」「对数据集批量跑测」按钮 |

### Wave 4：调用观测、评分记录与系统设置（4 屏）
| 编号 | 文件名 | 页面 / 交互态 | 核心功能与细节要求 |
| --- | --- | --- | --- |
| 12 | `12-overview` | 总览看板 | 3 张 KPI 卡（总调用量/模型总成本/平均评测分）+ 双轴趋势图 + 国产模型用量与成本分布 + 评估维度均分 + 待关注异常链路 Top 5；无 `Configure Tracing` 外链 |
| 13 | `13-traces-drawer` | 调用链路与树状 Span 抽屉 | 搜索语法框 + 快捷筛选胶囊（低分/慢响应/高耗时/仅看报错）+ 左筛选树 + 表格 + 右侧 680px 详情抽屉（左 Span 调用树瀑布流、右 Input/Output/评测分理由/Metadata Tab + 顶栏「一键加入数据集」按钮） |
| 14 | `14-sessions-scores` | 多轮会话回放与评分记录 | 分两块或独立两屏呈现（优先拆为 `14a-sessions` 多轮对话气泡回放页 + `14b-scores` 评分流水统计表，确保会话与评分均有清晰落点） |
| 15 | `15-project-settings` | 项目设置 | 左侧二级设置菜单（常规信息 / API 密钥 / 成员与权限 / 裁判模型连接）；右侧以「API 密钥与 SDK 接入」为主视图（展示本地接入地址 `http://localhost:4180`、公钥/密钥脱敏与新建密钥按钮，彻底移除海外云计费与 Langfuse 官网链接） |

---

## 3. 落盘目录与自动化验收门禁（每 Wave 必跑）

1. **导出路径**：
   - 所有 Stitch 截图（PNG）与源码（HTML）通过 Stitch `download_file` 导出到：
     - `docs/design/stitch/screens/<编号>-<名称>.png`
     - `docs/design/stitch/html/<编号>-<名称>.html`
   - 维护总索引：`docs/design/stitch/manifest.json`（记录 `screenId`、`title`、`wave`、`pngPath`、`htmlPath`）和 `docs/design/stitch/INDEX.md`（带相对路径缩略图预览与设计验收状态表，方便人工在本地/VS Code 一键总览）。
2. **自动化自检门禁（每 Wave 结束必跑）**：
   - 文件完整性检查：当前 Wave 所有 `.png` 与 `.html` 均存在且文件体积 > 10KB。
   - 去痕静态扫描：对 `docs/design/stitch/html/*.html` 执行正则检索，确认 `langfuse`、`youtube`、`youtu.be`、`cal.com`、`github.com/langfuse`、`Configure Tracing`、`v4.79.0` 命中数均为 `0`。
   - 视觉一致性检查：确认 HTML 中不包含暗色侧栏背景、未出现英文空态大段正文，且 100% 复用 `Tree Eval Precision Workbench` 令牌。
3. **本阶段边界**：本 Spec **只产 Stitch 交互稿、导出视觉资产与索引**，不改动 `apps/gateway` 运行代码；等用户验收完 `docs/design/stitch/INDEX.md` 全部交互稿后，再进入下一阶段代码实现 Spec 与开发派单。
