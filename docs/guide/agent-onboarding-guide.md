# 业务方 Agent 自助接入与实验评测指南（离线中文工程版）

本指南面向需要将自有业务 Agent 接入 `tree_eval`（`:4180`）的研发与算法团队，提供**零第三方依赖、零业务返回值污染、15 行拉题跑测**的完整工程闭环。仓库内配套提供可直接运行的 Python 与 Node.js 双语言样板包（位于 `examples/agent-onboarding/`）。

---

## 1. 核心设计理念：为什么不提供“平台通用跑测器”？

在真实企业生产环境中，各业务团队的 Agent 触发形态高度异构：
- 有的通过内部 gRPC / Dubbo 接口接收结构化上下文；
- 有的依赖消息队列、长连接多轮会话态或桌面客户端本地环境；
- 有的需要先注入企业内网登录态、沙箱数据库快照或特定租户权限。

如果强行由评测平台去回调一个“统一 HTTP 格式”，业务方不得不专门维护一套容易失真的适配网关；如果为了拿到内部检索片段和工具入参而把调试字段塞进业务接口返回值，又会直接污染线上接口契约。

因此，`tree_eval` 统一采用**旁路上下文采集 + 业务侧 15 行拉题跑测**架构：
1. **旁路无侵入埋点**：利用 Python `contextvars` 与 Node.js `AsyncLocalStorage`，在业务进程内部静默串联「根入口 Span -> 知识库检索 Retriever -> 工具调用 Tool -> 大模型生成 Generation」，异步上报至 `:4180` 的 OpenTelemetry v4 接口，**业务函数返回值原封不动**；
2. **业务侧 15 行拉题跑测**：由业务仓库自带的极简脚本从 `:4180` 拉取评测数据集题目，直接调用业务自己的真实入口（本地函数 / RPC / HTTP 均可），SDK 自动补齐实验绑定属性并把本地规则评分挂回同一条调用链。

---

## 2. 四步完成业务 Agent 接入

### 第一步：在 `tree_eval` 创建项目 API 密钥与评测集

1. 浏览器访问 `http://localhost:4180`（或团队内网部署地址），进入目标项目的 **项目设置 -> API 密钥**，点击创建密钥对，记录生成的公钥（Public Key）与私钥（Secret Key）。
2. 进入左侧导航 **数据集**，新建评测数据集（例如 `onboarding-order-eval`），录入若干条标准测试样本（`input` 填业务入参 JSON，`expectedOutput` 填期望决策或参考答案）。
3. 在业务运行环境中注入环境变量：

```bash
export TREE_EVAL_HOST="http://localhost:4180"
export TREE_EVAL_PUBLIC_KEY="<替换为项目公钥>"
export TREE_EVAL_SECRET_KEY="<替换为项目私钥>"
export TREE_EVAL_DATASET="onboarding-order-eval"
```

---

### 第二步：挂载三节点零侵入埋点（不改业务返回值）

将零依赖单文件接入层拷贝到你的业务仓库中：
- **Python 3.10+ 业务**：复制 `examples/agent-onboarding/python/tree_eval_sdk.py`（仅依赖标准库 `urllib` + `contextvars`）；
- **Node.js 20+ 业务**：复制 `examples/agent-onboarding/node/tree-eval-sdk.mjs`（仅依赖原生 `fetch` + `AsyncLocalStorage`）。

#### Python 三节点挂载示例

```python
from tree_eval_sdk import record_generation, trace_agent, trace_retriever, trace_tool

@trace_retriever("refund-policy-kb")
def search_policy(query: str) -> list[dict]:
    return [{"doc_id": "POL-02", "content": "在途包裹须先发起物流拦截后再退款"}]

@trace_tool("order-logistics-service")
def get_order(order_id: str) -> dict:
    return {"order_id": order_id, "status": "IN_TRANSIT"}

@trace_agent("order-refund-agent")
def ask_order_agent(query: str, order_id: str) -> dict:
    order = get_order(order_id)
    docs = search_policy(query)
    llm_reply = record_generation(
        name="refund-policy-llm",
        model="Qwen2.5-72B-Instruct",
        input={"query": query, "order": order, "docs": docs},
        output={"can_refund": True, "action": "INTERCEPT_THEN_REFUND", "reply": "已发起物流拦截"},
        input_tokens=128,
        output_tokens=42,
    )
    # 业务返回值保持纯净，不含任何 trace_id / span_id 字段
    return {"order_id": order_id, **llm_reply}
```

#### Node.js 三节点挂载示例

```javascript
import { recordGeneration, traceAgent, traceRetriever, traceTool } from "./tree-eval-sdk.mjs";

const searchPolicy = traceRetriever("refund-policy-kb", async (query) => [
  { doc_id: "POL-02", content: "在途包裹须先发起物流拦截后再退款" },
]);

const getOrder = traceTool("order-logistics-service", async (orderId) => ({
  order_id: orderId,
  status: "IN_TRANSIT",
}));

export const askOrderAgent = traceAgent("order-refund-agent", async (query, orderId) => {
  const order = await getOrder(orderId);
  const docs = await searchPolicy(query);
  const llmReply = recordGeneration({
    name: "refund-policy-llm",
    model: "Qwen2.5-72B-Instruct",
    input: { query, order, docs },
    output: { can_refund: true, action: "INTERCEPT_THEN_REFUND", reply: "已发起物流拦截" },
    inputTokens: 128,
    outputTokens: 42,
  });
  return { order_id: orderId, ...llmReply };
});
```

> **默认安全脱敏**：双语言 SDK 序列化层已内置敏感凭据掩码（自动将上报属性中的 `sk-*`、`gho_*`、`Bearer <token>` 替换为 `[REDACTED]`），同时**绝不篡改**业务函数在进程内的真实返回值。
>
> **AI 辅助一键接入**：不想手动查找埋点位置时，可直接打开 `examples/agent-onboarding/prompts/coding-agent-onboarding-zh.md`，替换 4 个参数占位符后发给 Cursor / Claude Code / Codex 自动完成改造与自检。

---

### 第三步：用 15~20 行脚本拉题跑测并挂回实验评分

无需搭建任何回调服务，直接在业务仓库运行 `examples/agent-onboarding/python/run_eval.py`（或 `node/run-eval.mjs`）。核心代码仅十余行，团队只需替换标注的**唯一一行业务入口调用**：

```python
import json, os
from demo_agent import ask_order_agent
from tree_eval_sdk import run_experiment

def rule_score(ctx: dict) -> list[dict]:
    exp, out = ctx["expected_output"] or {}, ctx["output"] or {}
    decision_ok = float(out.get("can_refund") == exp.get("can_refund") and out.get("action") == exp.get("action"))
    keyword_ok = float(exp.get("must_include", "") in str(out.get("reply", "")))
    return [{"name": "decision_accuracy", "value": decision_ok}, {"name": "policy_keyword_hit", "value": keyword_ok}]

summary = run_experiment(
    dataset_name=os.getenv("TREE_EVAL_DATASET", "onboarding-order-eval"),
    run_name=os.getenv("TREE_EVAL_RUN_NAME", f"py-{os.getenv('AGENT_VARIANT', 'v1')}"),
    # 👇 唯一需要替换的一行：改成调用你自己的业务 Agent 入口（HTTP / RPC / 本地函数均可）
    task=lambda item: ask_order_agent(item["input"]["query"], item["input"]["order_id"]),
    evaluators=[rule_score],
)
print(json.dumps({"run_name": summary["run_name"], "item_count": summary["item_count"], "trace_ids": summary["trace_ids"], "compare_url": summary["compare_url"]}, ensure_ascii=False))
```

对比策略或模型升级前后效果时，只需切换分支或配置连跑两轮：

```bash
# 第 1 轮：跑基线版本 v1
AGENT_VARIANT=v1 TREE_EVAL_RUN_NAME=v1-baseline python3 examples/agent-onboarding/python/run_eval.py

# 第 2 轮：跑候选修复版本 v2
AGENT_VARIANT=v2 TREE_EVAL_RUN_NAME=v2-candidate python3 examples/agent-onboarding/python/run_eval.py
```

---

### 第四步：执行证据链体检并在工作台查看实验对比

#### 1. 代码级四项自动体检（`diagnose_trace` / `diagnoseTrace`）

接入完成后，可对任意实验样本 `trace_id` 调用 SDK 自带的体检函数验证上报质量：

```python
from tree_eval_sdk import diagnose_trace
print(diagnose_trace("<替换成刚生成的 trace_id>"))
```

当返回 `ok: True` 时，代表以下四项核心证据链已全部达标：
- `root_connected_with_io`：根 Span 已落库且输入、输出均完整非空；
- `has_retriever_or_tool`：调用树中已包含挂接在父节点下的 `RETRIEVER` 或 `TOOL` 节点；
- `has_generation_with_tokens`：调用树中已包含 `GENERATION` 节点且准确记录了模型名称与非零 Token 用量；
- `experiment_binding_complete`：全部 6 项 v4 实验绑定属性已完整写入，数据集实验视图可直接聚合成表。

#### 2. 在 `tree_eval` 工作台定位根因

打开脚本输出的 `compare_url`（形如 `http://localhost:4180/project/<projectId>/datasets/<datasetId>/experiments`）：
1. **横向看版本涨跌**：在数据集实验对比视图中并排查看 `v1-baseline` 与 `v2-candidate` 在 `decision_accuracy`、`policy_keyword_hit`、延迟与 Token 消耗上的逐题差异；
2. **纵向看瀑布流证据链**：点击任意失分样本即可下钻展开单条 Trace 瀑布流（根节点类型为 `AGENT`），逐层核查 `refund-policy-kb` 检索命中的规则片段、`order-logistics-service` 返回的实时订单状态以及 `refund-policy-llm` 的完整 Prompt 与输出，快速区分“检索漏召回”“工具参数错误”还是“模型推理幻觉”。

---

## 3. 附录：仓库内置自动化验收命令

在本地 `:4180` 服务栈已启动的前提下，可执行以下命令一键创建隔离临时项目、实机跑通 Python + Node.js 双语言两轮对比实验并自动清理临时项目（不触碰任何既有演示数据）：

```bash
node examples/agent-onboarding/verify-onboarding.mjs
```
