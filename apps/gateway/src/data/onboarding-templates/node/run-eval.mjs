import { askOrderAgent } from "./demo-agent.mjs";
import { runExperiment } from "./tree-eval-sdk.mjs";

const ruleScore = ({ expectedOutput = {}, output = {} }) => [
  { name: "decision_accuracy", value: Number(output.can_refund === expectedOutput.can_refund && output.action === expectedOutput.action) },
  { name: "policy_keyword_hit", value: Number(String(output.reply || "").includes(expectedOutput.must_include || "")) },
];

const summary = await runExperiment({
  datasetName: process.env.TREE_EVAL_DATASET || "onboarding-order-eval",
  runName: process.env.TREE_EVAL_RUN_NAME || `node-${process.env.AGENT_VARIANT || "v1"}`,
  // 👇 唯一需要替换的一行：改成调用你自己的业务 Agent 入口（HTTP / RPC / 本地函数均可）
  task: (item) => askOrderAgent(item.input.query, item.input.order_id),
  evaluators: [ruleScore],
});
console.log(JSON.stringify({ runName: summary.runName, itemCount: summary.itemCount, traceIds: summary.traceIds, compareUrl: summary.compareUrl }));
