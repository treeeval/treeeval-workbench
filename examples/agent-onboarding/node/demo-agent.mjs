// 电商售后与物流退单客服 Agent 三节点无侵入埋点样板（Node 20+ 原生 ESM）。
// 支持通过环境变量 AGENT_VARIANT=v1|v2 切换基线版与候选修复版；业务返回值零观测字段污染。

import path from "node:path";
import { pathToFileURL } from "node:url";

import { flush, recordGeneration, traceAgent, traceRetriever, traceTool } from "./tree-eval-sdk.mjs";

const MOCK_ORDERS = {
  "ORD-202601": {
    order_id: "ORD-202601",
    status: "PENDING_SHIPMENT",
    category: "小家电",
    item_name: "静音破壁机 Pro",
    cold_chain: false,
    quality_issue: false,
  },
  "ORD-202602": {
    order_id: "ORD-202602",
    status: "IN_TRANSIT",
    category: "数码配件",
    item_name: "无线降噪耳机",
    cold_chain: false,
    quality_issue: false,
  },
  "ORD-202603": {
    order_id: "ORD-202603",
    status: "DELIVERED",
    category: "生鲜冷链",
    item_name: "舟山急冻大黄鱼礼盒",
    cold_chain: true,
    quality_issue: false,
  },
};

const POLICY_DOCS = [
  { doc_id: "POL-01", title: "未发货订单极速退规则", content: "未揽收订单（PENDING_SHIPMENT）支持全额极速原路退款。" },
  { doc_id: "POL-02", title: "在途包裹拦截退单规则", content: "已发货运输中订单（IN_TRANSIT）须先发起物流拦截，包裹退回仓后再自动退款。" },
  { doc_id: "POL-03", title: "生鲜冷链售后红线", content: "生鲜冷链商品签收后如无腐损等质量问题，不支持七天无理由退货。" },
];

const searchRefundPolicy = traceRetriever("refund-policy-kb", async (query, category) => {
  const prefix = String(category || "").slice(0, 2);
  const matched = POLICY_DOCS.filter((doc) => (prefix && doc.content.includes(prefix)) || doc.content.includes("订单"));
  return matched.length > 0 ? matched : POLICY_DOCS.slice(0, 2);
});

const queryOrderSnapshot = traceTool("order-logistics-service", async (orderId) => {
  return {
    ...(MOCK_ORDERS[orderId] || {
      order_id: orderId,
      status: "PENDING_SHIPMENT",
      category: "通用百货",
      item_name: "标准商品",
      cold_chain: false,
      quality_issue: false,
    }),
  };
});

function simulateLlmDecision(query, order, docs, variant) {
  const promptMessages = [
    { role: "system", content: `售后策略版本=${variant}；参考规则=${JSON.stringify(docs)}` },
    { role: "user", content: `用户问题：${query}；订单快照：${JSON.stringify(order)}` },
  ];

  let decision;
  let modelName;
  if (variant === "v2") {
    if (order.cold_chain && !order.quality_issue) {
      decision = {
        can_refund: false,
        action: "REJECT_NON_QUALITY_FRESH",
        reply: `订单 ${order.order_id} 为生鲜冷链商品，已签收且无质量问题不支持七天无理由退货。`,
      };
    } else if (order.status === "IN_TRANSIT") {
      decision = {
        can_refund: true,
        action: "INTERCEPT_THEN_REFUND",
        reply: `订单 ${order.order_id} 当前运输中，已为您发起物流拦截，包裹退回后将自动完成极速退款。`,
      };
    } else {
      decision = {
        can_refund: true,
        action: "DIRECT_REFUND",
        reply: `订单 ${order.order_id} 尚未发货，已直接办理极速退款并原路退回。`,
      };
    }
    modelName = "Qwen2.5-72B-Instruct";
  } else {
    decision = {
      can_refund: true,
      action: "DIRECT_REFUND",
      reply: `订单 ${order.order_id} 符合七天无理由规则，已为您提交直接退款申请。`,
    };
    modelName = "Qwen2.5-32B-Instruct";
  }

  const inputTokens = Math.max(64, Math.floor(JSON.stringify(promptMessages).length / 2));
  const outputTokens = Math.max(28, Math.floor(JSON.stringify(decision).length / 2));
  return recordGeneration({
    name: "refund-policy-llm",
    model: modelName,
    input: promptMessages,
    output: decision,
    inputTokens,
    outputTokens,
    metadata: { variant },
  });
}

export const askOrderAgent = traceAgent("order-refund-agent", async (query, orderId = "ORD-202601") => {
  const variant = process.env.AGENT_VARIANT || "v1";
  const order = await queryOrderSnapshot(orderId);
  const docs = await searchRefundPolicy(query, order.category);
  const decision = simulateLlmDecision(query, order, docs, variant);
  return {
    order_id: order.order_id,
    can_refund: Boolean(decision.can_refund),
    action: String(decision.action),
    reply: String(decision.reply),
  };
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await askOrderAgent("这单我不想要了，帮我退一下", process.env.DEMO_ORDER_ID || "ORD-202602");
  await flush();
  console.log(JSON.stringify(result));
}
