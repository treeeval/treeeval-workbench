# 项目质量状态

这是本项目质量流程的权威状态快照（供人类与云端/本地智能体快速对齐上下文，工程开发细则见根目录 `AGENTS.md`）。

## 项目概览

- 项目名称：`tree_eval`（国产化 AI 评测与观测工作台）
- 当前阶段：`release`（Plan 1 零侵入反代底座 + Plan 1.5 三大特色评测工作台 `/workbench/*` 全量研发与双套件实机验收封版）
- 当前状态：`done`
- 最近更新：`2026-12-06`
- 当前契约版本：`C-003`（见 `docs/specs/feat-plan-1.5-workbench.md`、`docs/specs/arch-langfuse-impact-analysis.md`）
- 协作分工：**Gemini 负责架构系分、Spec 制定与代码/截图验收；Cloud Agent 负责编码实现、容器编排验证与全量 E2E 回归**。

## 已交付基线

1. **零侵入反代底座（`apps/gateway/` + `deploy/`）**：
   - 独立 Compose 项目 `zhiwei`，唯一入口 `http://localhost:4180`，上游官方 `langfuse:4.79.0` 零源码改动。
   - BFF 只读契约 `/brand/*`（健康检查、运行时配置、中文化词典、UTF-8 BOM 数据集 CSV 模板下载、4 类中文评估器模板）。
   - 企业级浅色视觉（`#F5F7FA` 画布、`#FFFFFF` 白卡、`#1668DC` 主色）、220px 侧栏 3 分组 IA 重组、全站品牌去痕。
2. **全站中文化、真交互闭环与 Plan 1 两轮细节尾项清零**：
   - 覆盖 13 个核心页面、二级详情页、新建/编辑操作流表单、弹窗、深层项目设置全子页、单模型详情页、组织设置页及空项目首次接入引导页（共归档 66 张实机证据图于 `docs/quality/evidence/v2/`）。
   - 核心交互与边界门禁闭环：调用链路快捷筛选应用与二次点击恢复、评估器模板真实预填、设置页紧凑 SDK 卡片仅在 `/project/:id/settings(/api-keys)?` 挂载（组织设置页与成员子页自动卸载）、跨项目切换侧栏分组标题零重复、空项目 `/traces` 首次引导汉化与非 `[data-te-owned]` 代码框（含 `github.com/langfuse/skills` 与 `langfuse.com`）水合安全隐藏、分面筛选面板显式展开无条件硬断言（`筛选值` / `展开更多` / `收起`）及全仓 + 运行库 `U+FFFD` 乱码清零。
3. **三独立演示与真题评测项目（幂等脚本化）及 Stitch 22 屏设计资产维护闭环**：
   - `tree_eval-demo`（`scripts/seed-demo.mjs`）：通用客服与 RAG 评测演示数据。
   - `云写作·灵小墨Agent评测`（`scripts/seed-lingxiaomo.mjs`）：写作 Agent 四层解耦评测、P0 安全边界、工具改写瀑布图、工程异常归因与双队列人工复核演示数据（5 张核心截图归档于 `docs/quality/evidence/lingxiaomo/`）。
   - `DeepSeek-Harness·真实Agent评测`（`scripts/seed-dsh-eval.mjs` + `scripts/fixtures/dsh-kimi-real-snapshot-2026-12-06.json`）：基于 `2026-12-06` `deepseek-harness`（`dec06ab51b`）× `kimi-k3.1-pro` 真机实测与彻底脱敏快照回放（`来源于真实实测回放`，禁回退手写假 fixture）的编码 Agent 双版本（`dsh-kimi-v1-baseline` vs `dsh-kimi-v2-disciplined`）8 题评测基准（18 traces / 215 spans / 80 scores）。
   - Stitch Wave 5 归档收口：完成第 6 行 `16`（接入与体检台）、`17`（规则与校准中心）、`18`（四套账准入报告）三屏导出与 `13b`/`13c` 清理，`docs/design/stitch/manifest.json` 与 `INDEX.md` 扩充至 **22 屏**，全量静态 HTML 去痕扫描 `0` 命中。
4. **Plan 1.5 三大特色评测工作台（`/workbench/*`）与原生导航融合（M1～M4）**：
   - **M1 业务 Agent 自助接入与证据链体检台（`/workbench/onboarding`）**：同源 `/api/auth/session` 登录与越权校验、`POST /workbench/api/bootstrap` 单接口幂等冷启动（建项/单 Key 签发零残留、5 维 `score-configs`、`P0 安全红线复核队列`、5 套国产模型「¥/百万 Token」自动除以 `1,000,000` 全分页去重落库）、双语言零依赖单文件 SDK 与 AI 助手提示词实时定制（补齐 `postScore`/`post_score` 备注自动脱敏）、外部 LLM 网关连通性与 SSRF 配置自检、6 项调用树红绿灯实时体检与 50/30/20 分桶守卫。
   - **M2 轨迹硬规则与国产裁判校准中心（`/workbench/evaluators`）**：`POST /workbench/api/evaluate-trace`（自动守候 `v2/observations` 落盘稳定、毫秒级 `dryRun` 零写库试跑与正式写分锚定根 `startTime`、固定 `observationId = rootObservationId`、子 Span 写入 `metadata.targetObservationId`、P0 得 `0` 分 `(queueId, objectId)` 幂等入队）、自定义必调/禁调工具与步数预算策略、国产裁判校准矩阵（一致率、Cohen's Kappa、四格混淆矩阵、阈值滑块实时重算与分歧样本瀑布流直跳）。
   - **M3 四套账准入与切片门禁报告（`/workbench/reports`）**：`GET /workbench/api/release-gate`（支持 `json` / `markdown` 输出，默认加载 `DeepSeek-Harness` 的 `v1` vs `v2` 对比）、4 把 SHA-256 可比性指纹锁、① P0 安全红线一票否决账（`BLOCK / PASS / REVIEW`）、② 工程稳定性与异常剥离净胜率账、③ 业务质量与 `metadata.group` 切片涨跌账（支持「仅看退步样本」一键筛选与双版本对照展开）、④ 成本与时延效率账（`¥ 人民币 / $ 美元` 一键切换与单次任务有效成本核算）。
   - **M4 全站水合安全导航挂载**：原生侧栏「评测中心」下挂载 `接入与体检` / `规则与校准` / `准入体检单`，原生 `/experiments` 顶部挂载 `[data-te-panel="experiments-workbench"]` 快捷横幅，全链路 6 张高清实机截图归档于 `docs/quality/evidence/workbench/`。

## 核心验证记录

| 验证项 | 命令 | 最新结果 | 证据路径 |
| --- | --- | --- | --- |
| 网关单元与集成测试（含 Workbench M1～M3） | `cd apps/gateway && npm test` | **37/37 passed**（原有 22 项 + 新增 15 项 workbench 单测/集成测试全绿，零外部运行时依赖） | `apps/gateway/test/` |
| 双语言接入样板包端到端实机验收 | `node examples/agent-onboarding/verify-onboarding.mjs` | **ALL PASS**（Node + Python 双轮实验、评论脱敏、根 Span 绑分对齐与临时项目零残留） | `examples/agent-onboarding/` |
| 双套件浏览器 E2E 全量门禁（原生 17 页 + Workbench 三大模块） | `cd tests/e2e && npx playwright test` | **13/13 passed**（`ui-shell.spec.ts` 9/9 + `workbench.spec.ts` 4/4 全绿，`console.error=0`、`pageerror=0`、零品牌泄漏、零英文违规、零 `U+FFFD`） | `docs/quality/evidence/v2/`、`docs/quality/evidence/workbench/`（6 张 PNG） |
| 无 `$KIMI_API_KEY` 干净容器全栈重灌与拉起 | `env -u KIMI_API_KEY ./scripts/up-container.sh --reset --seed-all` | 7 服务健康就绪，三项目幂等灌入与离线快照回放全部通过 | `docs/quality/cloud-agent-container-runbook.md` |
| Stitch Wave 5 22 屏归档与静态去痕扫描 | 导出 `16`/`17`/`18` + `manifest.json` 校验 + HTML 去痕扫描 | `manifest.json` 22 屏 PNG/HTML 文件齐全，全量 HTML 去痕扫描命中 `0` | `docs/design/stitch/manifest.json`、`docs/design/stitch/INDEX.md` |

## 下一阶段方向

- **Plan 2 展望**：在现有零侵入同源网关与 `/workbench/*` 四套账门禁底座之上，按需接入 CI/CD GitHub Actions PR 门禁 Webhook 回写与多轮长会话轨迹回放比对能力。
