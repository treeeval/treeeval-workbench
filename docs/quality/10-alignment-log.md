# 对齐台账

## contract_version

C-001

## 记录

| conflict_id | topic | 状态 | 结论 | 契约变更 |
| --- | --- | --- | --- | --- |
| AL-000 | 是否启用无预算长期 Goal | resolved | 有明确截止和候选版本，使用 single-round 长执行。 | continuity_mode=single-round |
| AL-001 | 中文层是否依赖标题以 Langfuse 结尾 | resolved | 旧扩展靠该条件识别页面。本仓库始终注入 brand.js，不使用该条件。 | C-001 注入片段 |
| AL-002 | 镜像标签用浮动 4 还是 4.79.0 | resolved | 注册表存在 4.79.0，固定该标签。浮动 4 留给现有另一套容器。 | C-002 |

导航中文以 REQ-01 为词典输入。视觉字段以 02-interaction-ui.md 为准。

| AL-003 | 现有 3000/9090 是否可复用 | resolved | 已被标签 4 的 Langfuse 占用。知微观测另开端口，不改现有容器。 | C-002 |
