# 决策台账

| ID | 日期 | 决策 | 状态 | 决策人 | 依据 | 影响 |
| --- | --- | --- | --- | --- | --- | --- |
| D-001 | 2026-12-01 | 对外产品名固定为 tree_eval。 | accepted_for_execution | 用户目标文件 | README 与页面均已使用 | 替代历史暂定名 |
| D-002 | 2026-12-01 | 不修改 Langfuse 源码、官方镜像、数据库结构和鉴权。 | accepted_for_execution | 绝对红线 | 网关与 Compose 独立交付 | 上游保持可升级 |
| D-003 | 2026-12-01 | 界面不展示上游品牌，README 保留技术来源说明。 | accepted_for_execution | 作品门面与许可边界 | E2E 去品牌门禁 | 界面和文档分口径 |
| D-004 | 2026-12-01 | 契约 C-002 固定入口 4180、Compose 项目 `zhiwei`、镜像 4.79.0。 | accepted_for_execution | 目标文件 | 最终冷启动 | 不触碰另一套容器 |
| D-005 | 2026-12-01 | 旧词典兼容路径移除，唯一词典为 `public/i18n/dictionary.json`。 | accepted_for_execution | 清理要求 | 静态资源测试 | 简化资源契约 |
| D-006 | 2026-12-01 | 只执行本地 Git 提交，不推送远端。 | superseded | 用户目标文件 | 早期单机封版指令，已被 D-007 替代 | 见 D-007 |
| D-007 | 2026-12-03 | 进入云端 Agent 协作阶段，验证通过后允许提交并推送远端。 | accepted_for_execution | 用户确认 | 云端智能体协作交接 | 允许推送 `origin` |
