# 课题 1 需求评审：业务 Agent 自助接入向导与证据链体检台

- **所属模块**：`tree_eval` Plan 1.5 `/workbench/onboarding`（左侧导航：`评测中心 -> 接入与体检`）
- **Stitch 原型**：`projects/1016090618862587923` 第 6 行 `(0, 8000)` · `16 接入向导与证据链体检台`（`screenId: 879de3c203ac4911ba82934c66d413d3`）
- **云盘图文评审文档**：[01-课题1_业务Agent自助接入与证据链体检台_需求评审文档](https://docs.google.com/document/d/1gEF5TFClAHkki7tWIPsqjm10dQtLRx-YCH6pqQAu5gI/edit)
- **一句话定位**：放弃造「平台托管式通用重放器」的伪需求，改为提供**业务侧 15 行拉题跑测脚手架 + 首条链路四项落库证据实时体检仪 + 50/30/20 题库回流守卫**，让带本地工具链或独立进程的真实业务 Agent 在 10 分钟内跑通可对比实验。

> **评审前置边界（什么时候不该用本模块）**：纯单轮无工具的 Prompt 问答模板直接使用「11 在线调试（Playground）」即可；本模块专门面向带本地文件/终端工具链、多轮状态或 CLI 独立子进程的业务 Agent（如 `DeepSeek-Harness`）。

## 一、为什么要做：三个让评测平台沦为空壳的真实卡点

```text
[反模式：网页端通用 HTTP Agent Runner]          [课题 1：控制反转 + 落库体检闭环]
  ├─ CLI/多进程 Agent 无法靠单接口触发            1. 业务仓 15 行拉题脚本 (dryRun=3 / retryErrorsOnly)
  ├─ CLI 退出漏刷盘 & 漏传 root_observation_id ──▶ 2. OTLP v4 上报本地网关 :4180
  └─ 脏样本盲目回流冲垮黄金题库配比               3. 四项证据实时体检仪 + 50/30/20 题库配比守卫
```

1. **网页端托管重放行不通**：真实业务 Agent 强依赖本地代码仓、终端沙箱或内网 RPC 上下文。采用控制反转（参考 [Braintrust Advanced Tracing](https://docs.braintrust.dev/instrument/advanced-tracing) 与 [Arize Phoenix Experiments](https://arize.com/docs/phoenix/datasets-and-experiments/how-to-experiments/running-experiments)），平台只管发题、收 OTLP 链路与对账，触发入口留在业务仓库自己的 15 行脚本里。
2. **源码级空表暗坑**：上游 [OtelIngestionProcessor.ts](https://github.com/langfuse/langfuse/blob/v4.79.0/packages/shared/src/server/otel/OtelIngestionProcessor.ts) 不会自动回填 `langfuse.experiment.item.root_observation_id`；漏传会导致实验对比页查询出 `0` 条记录，叠加 CLI 退出漏调 `forceFlush()` 与父子 Span 重复计费，人工排障成本极高。
3. **错题无序回流污染基准集**：线上异常链路一键入集时，必须守护 **50% 主干常规 / 30% 边界高频错题 / 20% P0 安全红队** 的题库结构，防止同质化简单题冲淡高危用例。

## 二、做成什么样：三大核心模块规格（对齐 Stitch 第 16 屏）

### 1. 左栏（7 列）：三景自助接入与 15 行拉题跑测向导
- 顶部三步状态条：① 自动生成/回填掩码公钥（`te_pk_****`） → ② 选择业务接入形态 → ③ 验证四项证据体检。
- 三种接入切换页签：
  - **CLI 独立进程环境变量绑实验（默认激活）**：提供 15 行拉题跑测脚本，内置 `dryRun: 3`（本地仅跑前 3 题冒烟）与 `retryErrorsOnly: true`（仅原地补跑工程报错题，参考 [Promptfoo CLI](https://www.promptfoo.dev/docs/usage/command-line/)），高亮业务入口调用行并显式透传根观测点 ID。
  - **Python / Node 三节点无侵入装饰器**：映射 `根任务 -> Agent 轮次 -> 模型/工具步骤`。
  - **复制给 AI 编程助手的中文自动埋点提示词**：零上游原厂域名泄漏，一键发给 Cursor / Codex 自动完成仓库插桩。

### 2. 右栏上方（5 列）：首条链路「四项证据完整度实时体检仪」
| 体检项 | 绿灯达标条件 | 黄/红灯拦截与一键修复指引 |
| :--- | :--- | :--- |
| **根链路连通与首尾载荷** | 根观测点落盘且 `input` / `output` 非空 | 提示在进程退出前补齐 `await forceFlush()` |
| **过程工具子节点捕获** | 识别到 `fs_search`、`str_replace_editor`、`bash` 等工具步骤且父子不断链 | 提示检查异步上下文传播或工具包装位置 |
| **模型计费与凭据脱敏** | Token 用量与人民币折算正常，无父子重复累加，密钥已掩码为 `[REDACTED]` | 检出 `sk-` / 手机号明文或重复累加时标红告警 |
| **实验归属 6 项绑定** | `experiment.id`、`dataset_item_id` 及 `root_observation_id` 全部齐备 | 醒目提示漏传 `root_observation_id` 会导致实验列表为空并给出透传示例 |

### 3. 右栏下方（5 列）：错题回流「50 / 30 / 20 题库配比守卫」
- 读取目标数据集样本的 `metadata.bucket` 分桶占比，渲染分段进度条，在回流异常链路前校验配比健康度。

## 三、零侵入接口边界与双面成本账本

- **只读与模拟接口**：聚合调用 `GET /api/public/v2/observations`、`GET /api/public/v2/datasets` 与 `POST /api/public/otel/v1/traces`（`x-langfuse-ingestion-version: 4`）。
- **取舍账本**：放弃网页一键触发业务 Agent 换取零鉴权穿透与 100% 本地工具链兼容性；MVP 仅维护 TypeScript 与零依赖 Python 两套模板以控制维护面。

## 四、待评审拍板项

1. **导航位置**：将「接入与体检」置于左侧栏「评测中心」下，并在空项目首次进入时自动引导至此页，是否确认？
2. **模板语言收敛**：首期仅提供 TypeScript 与零依赖 Python 两套 15 行脚手架，砍掉 Java / Go 模板，是否同意？
3. **配比守卫策略**：回流偏离 `50/30/20` 超过 `±15%` 时采用黄灯软提示而不硬锁死按钮，是否合理？
