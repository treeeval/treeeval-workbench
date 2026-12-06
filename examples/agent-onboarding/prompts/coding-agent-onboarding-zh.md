# tree_eval 业务仓库自助埋点与跑测接入提示词模板（复制给 Cursor / Claude Code / Codex）

> **使用方法**：将下方代码块完整复制给你的 AI 编程助手（Cursor、Claude Code、Codex 等），把头部的 4 个 `{{...}}` 占位符替换为你从 `tree_eval`「设置 -> API 密钥」与「数据集」页面拿到的真实配置，AI 助手即可在不破坏现有业务返回值的前提下完成自动改造与连通性自检。

```markdown
请帮我把当前业务仓库的 Agent 接入内网 `tree_eval` 评测与观测工作台，严格遵守以下架构红线与步骤：

## 一、接入环境参数
- `TREE_EVAL_HOST`: `{{TREE_EVAL_HOST}}`（例如 `http://localhost:4180`）
- `TREE_EVAL_PUBLIC_KEY`: `{{PUBLIC_KEY}}`
- `TREE_EVAL_SECRET_KEY`: `{{SECRET_KEY}}`
- `TREE_EVAL_DATASET`: `{{DATASET_NAME}}`

> 安全约束：请通过环境变量读取密钥，严禁将明文密钥硬编码提交到 Git 仓库。

## 二、不可逾越的架构红线
1. **严禁污染业务返回值**：所有检索结果、工具调用入参出参、大模型 Token 用量只能通过上下文（Python `contextvars` / Node `AsyncLocalStorage`）在旁路异步上报，业务函数原本的入参签名、返回值类型、字段结构与异常行为必须 100% 保持原样。
2. **零外部依赖侵入**：直接将 `tree_eval` 提供的零依赖单文件 SDK 放入仓库（Python 3.10+ 用 `tree_eval_sdk.py`，Node 20+ 用 `tree-eval-sdk.mjs`），不要引入重型第三方 SDK，也不要访问任何公网 SaaS 域名。
3. **砍掉通用跑测器幻想**：用 15~20 行标准评测脚本拉取 `{{DATASET_NAME}}` 数据集样本，直接调用本仓库真实的业务 Agent 入口函数 / 本地 HTTP / RPC 接口。

## 三、分步执行清单

### 第 1 步：识别本仓库的核心三节点位置
请先扫描当前仓库代码，定位以下四个关键函数并列出文件路径与行号：
1. **Agent 主入口函数**（接收用户请求并返回最终业务响应的顶层入口）；
2. **知识库 / 向量检索函数**（RAG / ES / 规则检索，若无则标注跳过）；
3. **业务工具 / 外部服务调用函数**（Function Calling / RPC / 数据库查询工具）；
4. **大模型调用封装处**（拿到 `model`、Prompt 输入、模型输出及 `input_tokens` / `output_tokens` 的位置）。

### 第 2 步：挂载零侵入三节点探针
引入 `tree_eval_sdk.py`（Python）或 `tree-eval-sdk.mjs`（Node.js），按对应语言挂载探针：

- **Python 仓库**：
  - 在 Agent 主入口函数上添加 `@trace_agent("业务Agent名称")`；
  - 在检索函数上添加 `@trace_retriever("检索器名称")`，在工具函数上添加 `@trace_tool("工具名称")`；
  - 在大模型响应返回处旁路调用 `record_generation(name="...", model=..., input=..., output=..., input_tokens=..., output_tokens=...)`（该函数原样返回 `output`，不改动原有逻辑）。
- **Node.js / TypeScript 仓库**：
  - 用 `traceAgent("业务Agent名称", fn)` 包装主入口；
  - 用 `traceRetriever("检索器名称", fn)` 与 `traceTool("工具名称", fn)` 包装检索与工具函数；
  - 在大模型响应返回处调用 `recordGeneration({ name, model, input, output, inputTokens, outputTokens })`。

改完后请先编写一个最小断言，验证主入口函数的返回值结构与接入前完全一致（不含 `traceId`、`spanId` 等任何观测字段）。

### 第 3 步：生成 ≤20 行的拉题跑测脚本
在 `scripts/run_eval.py`（或 `scripts/run-eval.mjs`）新建一个不超过 20 行的离线评测脚本：
1. 调用 `run_experiment` / `runExperiment`，传入 `dataset_name="{{DATASET_NAME}}"` 与 `run_name`（支持通过环境变量区分 `v1-baseline` 与 `v2-candidate`）；
2. 在 `task=lambda item: ...` 这一行直接调用本仓库真实的业务 Agent 入口；
3. 在 `evaluators=[...]` 中编写 1~2 个确定性本地规则评分函数（如关键结论精确匹配、必含策略词命中、JSON 结构合法性），自动把 `Score` 回写到对应样本 Trace；
4. 打印跑测摘要与 `compare_url` 实验对比页面地址。

### 第 4 步：执行四项证据链自动体检（必过门禁）
请在终端配置环境变量试跑一次 `run_eval` 脚本，取出输出的任意一条 `trace_id`，调用 SDK 内置的 `diagnose_trace(trace_id)` / `diagnoseTrace(traceId)`，确保以下四项检查全部返回 `true` 后再向我汇报：
1. `root_connected_with_io` / `rootConnectedWithIo`：根 Span 已连通且输入、输出均非空；
2. `has_retriever_or_tool` / `hasRetrieverOrTool`：根 Span 下挂接了至少一个 `RETRIEVER` 或 `TOOL` 子节点；
3. `has_generation_with_tokens` / `hasGenerationWithTokens`：根 Span 下挂接了 `GENERATION` 子节点且 Token 用量大于 0；
4. `experiment_binding_complete` / `experimentBindingComplete`：实验模式下全部 6 项实验绑定属性齐全，可在 `compare_url` 直接并排对比两轮实验指标。
```
