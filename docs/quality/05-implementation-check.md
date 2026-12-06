# 实现检查

## 结论

tree_eval 已完成四阶段精修并通过干净冷启动与全量门禁。最终候选版本可从 `http://localhost:4180` 登录并完整演示。

## 改了什么

- `scripts/seed-demo.mjs` 重构为模型定价先行、OTel 写入、实验、评分、标注队列和 30 秒强校验。
- `scripts/up.sh --reset` 支持只重建 `zhiwei` 项目并自动播种。
- `deploy/.env.example` 与 `deploy/docker-compose.yml` 固定组织 `tree_eval`、项目 `tree_eval-demo` 和入口 4180。
- 网关侧栏改为 52px Logo 行加 32px 组织胶囊，导航为中文分组。
- 自动评估器提供 2×2 中文模板卡、四类 Pill 和真实表单预填。
- 设置页提供紧凑型 Python、TypeScript、cURL SDK 卡，并在成员页自动卸载。
- 调用链路快捷筛选使用原生筛选编码，并清理取消时的浏览器查询状态。
- 分页器以独立组件显示“第 N 页 / 共 M 页”。
- 旧根目录词典和 fallback 已移除，唯一词典是 `apps/gateway/public/i18n/dictionary.json`。
- README 已改为 tree_eval 成品门面。

## 数据结果

- 48 条 Trace。
- 116 条 Observation。
- 36 个会话 ID，其中 4 组为 4 轮中文客服会话。
- 4 组原生评测实验。
- 38 条评分。
- 7 条人工标注任务，5 条待处理，2 条已完成。
- 数据集字段包含“已发货订单直接退款”。

## 已跑检查

- `./scripts/up.sh --reset` 成功。
- `cd apps/gateway && npm test` 返回 22 passed。
- `docker compose -p zhiwei -f deploy/docker-compose.yml config --quiet` 成功。
- `cd tests/e2e && npx playwright test` 返回 4 passed。
- 网关健康检查 `/brand/health` 成功。

## 已知边界

上游信息架构、URL 路径和深层弹窗仍保持原样。本次目标是以零侵入包装完成中文作品集演示，不改变上游业务源码。
