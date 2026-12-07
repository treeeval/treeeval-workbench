# Plan 1.5（`/workbench/*`）三大落地课题与原型映射总览

- **定位**：在不修改上游 `langfuse:4.79.0` 容器镜像、不改 Postgres/ClickHouse 表结构、不破坏 `apps/gateway/src/` 原有 6 个 `C-002` 冻结文件的前提下，于网关独立命名空间 `/workbench/*` 构建真正解决业务 Agent 评测闭环卡点的三大能力。
- **云盘图文评审总目录**：[Google Drive `01-项目/tree_eval-国产化评测工作台`](https://drive.google.com/drive/folders/1he1YBPcZN4Ezaajb5963aJxkbbsxIVs2)
- **Stitch 原型项目**：`projects/1016090618862587923`（设计系统 `assets/37aa066512374808890d99e6d0b83b13`，排布于画布第 6 行 `y = 8000`）

## 1. 三大课题清单与多端资产索引

| 课题编号与名称 | 网关路由 | Stitch Wave 5 原型（第 6 行） | 仓库需求文档 | 云盘图文评审版（含架构图与界面全览图） | 关联代码分支 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **课题 1：业务 Agent 自助接入向导与证据链体检台** | `/workbench/onboarding` | `16 接入向导与证据链体检台`<br>`879de3c203ac4911ba82934c66d413d3` `(0, 8000)` | `docs/specs/prd-01-agent-onboarding-workbench.md` | [01-课题1 需求评审文档](https://docs.google.com/document/d/1gEF5TFClAHkki7tWIPsqjm10dQtLRx-YCH6pqQAu5gI/edit) | `feat/agent-onboarding-kit` (`6c4b31b`) |
| **课题 2：轨迹硬规则断言与国产裁判校准中心** | `/workbench/evaluators` | `17 轨迹规则与裁判校准中心`<br>`74a647c65b2e4e059405640f3337f915` `(1600, 8000)` | `docs/specs/prd-02-trajectory-rules-judge-calibration.md` | [02-课题2 需求评审文档](https://docs.google.com/document/d/1VRBi_ro_bfnjOV8FZfyhbxm1FVGBWy_mrhHCPPpjcXg/edit) | `feat/dsh-kimi-live-eval` (`f7167f4` 已验证规则内核) |
| **课题 3：四套账上线准入与防偏科切片门禁报告** | `/workbench/reports` | `18 四套账准入与切片门禁报告`<br>`ebfe0784617b432d9f26f7764220e466` `(3200, 8000)` | `docs/specs/prd-03-four-ledgers-release-gate.md` | [03-课题3 需求评审文档](https://docs.google.com/document/d/1VUQ-G9-xQGGIAUovLzT8CZhluXYSH3I7dRcv-dAkwPs/edit) | 待评审拍板后切分支施工 |

## 2. 上游 `v4.79.0`（`events_only` 默认模式）强制技术护栏

1. **严禁调用 13 个在 `events_only` 下返回 HTTP 404 的旧版接口**（源码见 [createAuthedProjectAPIRoute.ts](https://github.com/langfuse/langfuse/blob/v4.79.0/web/src/features/public-api/server/createAuthedProjectAPIRoute.ts)）：
   - 禁用：`GET/POST /api/public/traces*`、`GET /api/public/observations*`（v1）、`GET /api/public/scores*`（v1/v2）、`GET /api/public/dataset-run-items`、`GET /api/public/datasets/[name]/runs*`。
   - 统一改用：`POST /api/public/otel/v1/traces`（`x-langfuse-ingestion-version: 4`）、`GET /api/public/v2/observations`、`GET /api/public/v2/datasets`、`GET /api/public/experiments`、`GET /api/public/experiment-items`（必传 `fromStartTime`）、`POST /api/public/scores`、`GET /api/public/v3/scores`。
2. **实验根观测点显式绑定铁律**（源码见 [OtelIngestionProcessor.ts](https://github.com/langfuse/langfuse/blob/v4.79.0/packages/shared/src/server/otel/OtelIngestionProcessor.ts)）：
   - OTLP 摄入不会自动补填 `langfuse.experiment.item.root_observation_id`，CLI 独立子进程必须显式绑定根观测点 ID，否则实验对比视图查询为空。
3. **ClickHouse `scores` 跨午夜幂等写分铁律**（源码见 [0003_scores.up.sql](https://github.com/langfuse/langfuse/blob/v4.79.0/packages/shared/clickhouse/migrations/canonical/0003_scores.up.sql)）：
   - `scores` 表按 `ORDER BY (project_id, toDate(timestamp), name, id)` 去重，`POST /api/public/scores` 必须将 `timestamp` 锚定为目标根观测点的 `startTime`，严禁使用重跑当天的系统时间导致跨 UTC 零点产生双份重复评分。
4. **Stitch 历史补充稿顺手收敛备忘（来自 `676e8bf` 复审）**：
   - 下次执行 Wave 5 三屏导出归档（`16/17/18` 写入 `docs/design/stitch/`）时，一并同步 `01b` 云端 `lang="zh-CN"`/`<title>`、清理 `13c` 抽屉残留英文 Tab（`Input/Output/Metadata/(Trace Logs)`）、移除 `13b` 非法 Google Fonts 回退栈参数并对齐 `manifest.json` 3 个旧标题。
