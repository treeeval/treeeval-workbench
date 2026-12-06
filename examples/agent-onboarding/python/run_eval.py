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
