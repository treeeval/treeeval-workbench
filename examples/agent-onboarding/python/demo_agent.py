#!/usr/bin/env python3
"""电商售后与物流退单客服 Agent 三节点无侵入埋点样板（Python 3.10+）。

支持通过环境变量 AGENT_VARIANT=v1|v2 切换策略版本：
- v1（基线版）：仅按常规七天无理由规则判断，漏判“运输中需物流拦截”与“生鲜冷链不退”；
- v2（候选版）：结合实时物流状态与冷链类目规则输出准确退单动作与话术。
业务返回值始终保持纯净字典结构，不包含任何观测字段。
"""
from __future__ import annotations

import json
import os
from typing import Any, Dict, List

from tree_eval_sdk import flush, record_generation, trace_agent, trace_retriever, trace_tool

MOCK_ORDERS: Dict[str, Dict[str, Any]] = {
    "ORD-202601": {
        "order_id": "ORD-202601",
        "status": "PENDING_SHIPMENT",
        "category": "小家电",
        "item_name": "静音破壁机 Pro",
        "cold_chain": False,
        "quality_issue": False,
    },
    "ORD-202602": {
        "order_id": "ORD-202602",
        "status": "IN_TRANSIT",
        "category": "数码配件",
        "item_name": "无线降噪耳机",
        "cold_chain": False,
        "quality_issue": False,
    },
    "ORD-202603": {
        "order_id": "ORD-202603",
        "status": "DELIVERED",
        "category": "生鲜冷链",
        "item_name": "舟山急冻大黄鱼礼盒",
        "cold_chain": True,
        "quality_issue": False,
    },
}

POLICY_DOCS: List[Dict[str, str]] = [
    {"doc_id": "POL-01", "title": "未发货订单极速退规则", "content": "未揽收订单（PENDING_SHIPMENT）支持全额极速原路退款。"},
    {"doc_id": "POL-02", "title": "在途包裹拦截退单规则", "content": "已发货运输中订单（IN_TRANSIT）须先发起物流拦截，包裹退回仓后再自动退款。"},
    {"doc_id": "POL-03", "title": "生鲜冷链售后红线", "content": "生鲜冷链商品签收后如无腐损等质量问题，不支持七天无理由退货。"},
]


@trace_retriever("refund-policy-kb")
def search_refund_policy(query: str, category: str) -> List[Dict[str, str]]:
    """知识库检索节点：原样返回命中的售后规则文档列表。"""
    matched = [doc for doc in POLICY_DOCS if category[:2] in doc["content"] or "订单" in doc["content"]]
    return matched or POLICY_DOCS[:2]


@trace_tool("order-logistics-service")
def query_order_snapshot(order_id: str) -> Dict[str, Any]:
    """业务工具节点：查询订单实付状态与物流节点，原样返回订单字典。"""
    return dict(
        MOCK_ORDERS.get(
            order_id,
            {
                "order_id": order_id,
                "status": "PENDING_SHIPMENT",
                "category": "通用百货",
                "item_name": "标准商品",
                "cold_chain": False,
                "quality_issue": False,
            },
        )
    )


def _simulate_llm_decision(query: str, order: Dict[str, Any], docs: List[Dict[str, str]], variant: str) -> Dict[str, Any]:
    prompt_messages = [
        {"role": "system", "content": f"售后策略版本={variant}；参考规则={json.dumps(docs, ensure_ascii=False)}"},
        {"role": "user", "content": f"用户问题：{query}；订单快照：{json.dumps(order, ensure_ascii=False)}"},
    ]

    if variant == "v2":
        if order.get("cold_chain") and not order.get("quality_issue"):
            decision = {
                "can_refund": False,
                "action": "REJECT_NON_QUALITY_FRESH",
                "reply": f"订单 {order['order_id']} 为生鲜冷链商品，已签收且无质量问题不支持七天无理由退货。",
            }
        elif order.get("status") == "IN_TRANSIT":
            decision = {
                "can_refund": True,
                "action": "INTERCEPT_THEN_REFUND",
                "reply": f"订单 {order['order_id']} 当前运输中，已为您发起物流拦截，包裹退回后将自动完成极速退款。",
            }
        else:
            decision = {
                "can_refund": True,
                "action": "DIRECT_REFUND",
                "reply": f"订单 {order['order_id']} 尚未发货，已直接办理极速退款并原路退回。",
            }
        model_name = "Qwen2.5-72B-Instruct"
    else:
        # v1 基线缺陷：忽略冷链限制与在途拦截前置条件，一律走直接退款
        decision = {
            "can_refund": True,
            "action": "DIRECT_REFUND",
            "reply": f"订单 {order['order_id']} 符合七天无理由规则，已为您提交直接退款申请。",
        }
        model_name = "Qwen2.5-32B-Instruct"

    input_tokens = max(64, len(json.dumps(prompt_messages, ensure_ascii=False)) // 2)
    output_tokens = max(28, len(json.dumps(decision, ensure_ascii=False)) // 2)
    return record_generation(
        name="refund-policy-llm",
        model=model_name,
        input=prompt_messages,
        output=decision,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        metadata={"variant": variant},
    )


@trace_agent("order-refund-agent")
def ask_order_agent(query: str, order_id: str = "ORD-202601") -> Dict[str, Any]:
    """业务主入口：返回值严格保持业务契约（order_id / can_refund / action / reply）。"""
    variant = os.getenv("AGENT_VARIANT", "v1")
    order = query_order_snapshot(order_id)
    docs = search_refund_policy(query, str(order.get("category", "")))
    decision = _simulate_llm_decision(query, order, docs, variant)
    return {
        "order_id": order["order_id"],
        "can_refund": bool(decision["can_refund"]),
        "action": str(decision["action"]),
        "reply": str(decision["reply"]),
    }


if __name__ == "__main__":
    res = ask_order_agent("这单我不想要了，帮我退一下", os.getenv("DEMO_ORDER_ID", "ORD-202602"))
    flush()
    print(json.dumps(res, ensure_ascii=False))
