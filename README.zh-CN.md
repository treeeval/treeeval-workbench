# TreeEval Workbench (`treeeval-workbench`)

[![CI](https://github.com/treeeval/treeeval-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/treeeval/treeeval-workbench/actions/workflows/ci.yml) ![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-1668DC) ![零外部运行时依赖](https://img.shields.io/badge/gateway_deps-0_external-009A29) ![License: MIT](https://img.shields.io/badge/license-MIT-4E5969)

[English](README.md) | **简体中文** · [TreeEval 评测方法论专栏 (treeeval.github.io)](https://treeeval.github.io/)

**TreeEval Workbench** 是一套面向大模型与复杂多步 Agent 的「零侵入中文化观测 + 15 行自助接入体检 + 轨迹硬规则与裁判人工校准 + 四套账发版准入」工程工作台。它以独立 Sidecar 反向代理网关运行在**未修改的官方 `langfuse/langfuse:4.79.0`（MIT）容器镜像**之上，完整保留上游追踪、数据集、提示词、实验与权限能力，同时补齐工业级 Agent 上线前的评测闭环。

浏览器统一访问 `http://localhost:4180`。上游源码、官方镜像、Postgres/ClickHouse 数据库表结构与鉴权流程保持 100% 原样零侵入（不含任何上游 `/ee` 商业代码）。

> **架构与工程文档索引**：克隆仓库后可阅读 [`docs/quality/00-project-state.md`](docs/quality/00-project-state.md) 与 [`AGENTS.md`](AGENTS.md)（含封版基线、四条工程红线、React 18 水合安全规范、`Contract C-002` 安全契约及 `/workbench/*` 模块设计规范）。

---

## ⚡ 30 秒免 Docker 极速体验（面试官 / 审阅者一键沙盒）

审阅代码或面试复盘时不想在本地拉起整套 Postgres + ClickHouse 容器集群？仅需本机装有 **Node.js 20+**（零 `npm install`、零 Docker、零 API Key），3 行命令即可启动内置真实脱敏 Kimi 8 题双实验回放的离线沙盒：

```bash
git clone https://github.com/treeeval/treeeval-workbench.git && cd treeeval-workbench
npm run demo
# 浏览器打开 http://localhost:4180 即可完整交互体验「数据集管理、裁判校准、四本账发版放行与 P0 红线阻断拦截」
```

---

## 完整生产栈一分钟快速启动 (Docker Compose)

需要本机或云端 VM 已安装 Docker（含 Docker Compose）与 Node.js 20+（推荐 Node.js 22）。

```bash
git clone https://github.com/treeeval/treeeval-workbench.git
cd treeeval-workbench

# 重置独立 zhiwei 数据卷冷启动，并自动幂等写入通用演示项目 tree_eval-demo
./scripts/up.sh --reset

# （可选）追加创建并写入独立专项演示项目「云写作·灵小墨Agent评测」
node scripts/seed-lingxiaomo.mjs

# （可选）追加写入免外部密钥确定性编码 Agent 基准项目「DeepSeek-Harness·真实Agent评测」
node scripts/seed-dsh-eval.mjs
```

该脚本显式隔离在 Compose 项目名 `zhiwei`（端口 `:4180`）下运行，绝不会停止或影响宿主机上原有的 `langfuse` 容器栈（如 `:3000` / `:9090`）。

启动完成后打开 [http://localhost:4180](http://localhost:4180)，左上角项目切换器可在多套演示评测项目之间一键切换：

| 登录项 | 默认演示值 |
| --- | --- |
| 邮箱 | `demo@zhiwei.local` |
| 密码 | `Zhiwei-demo-2026` |
| 组织 | `tree_eval` |
| 默认演示项目 | `tree_eval-demo` |
| 专项案例项目 | `云写作·灵小墨Agent评测` |

常用运维指令：

```bash
# 保留现有数据卷并重新构建启动服务
./scripts/up.sh

# 停止当前项目容器栈
docker compose -p zhiwei -f deploy/docker-compose.yml down
```

---

## 三大核心工作台模块 (`/workbench/*`) 与实机截图

### M1 · 业务 Agent 自助接入与证据链体检台 (`/workbench/onboarding`)

解决 CLI / 多进程 Agent 在 Langfuse v4 `events_only` 模式下「配项目繁琐、漏绑 `root_observation_id` 导致实验页空表、漏配单价正则静默显示 `$0.00`、内网模型网关 SSRF 黑盒报错」四大接入痛点：

- **单接口幂等冷启动与统一 14 项 220px 左侧栏**：一键对齐评分配置、P0 安全红线复核队列与主流国产模型计价模板，原生观测页与 `/workbench/*` 工作台页面共享 1:1 统一的 14 项 220px 左侧栏与国模大白话导览，零多余 API Key 残留。
- **双语言零依赖单文件 SDK（容器内原生内置）**：镜像内直接打包 [`apps/gateway/src/data/onboarding-templates/`](apps/gateway/src/data/onboarding-templates/)（与 [`examples/agent-onboarding/`](examples/agent-onboarding/) 字节级对齐），涵盖 Node.js 20+（[`tree-eval-sdk.mjs`](examples/agent-onboarding/node/tree-eval-sdk.mjs)）与 Python 3.10+（[`tree_eval_sdk.py`](examples/agent-onboarding/python/tree_eval_sdk.py)）单文件探针，16 行 [`run-eval.mjs`](examples/agent-onboarding/node/run-eval.mjs) 即可完成拉题、子进程刷盘、敏感凭据旁路脱敏与 6 项实验属性对齐。
- **6 项证据链红绿灯体检 + 50/30/20 题库防劣化守卫 + 外部网关 SSRF 自检**。

![M1 业务 Agent 自助接入与证据链体检台](docs/quality/evidence/workbench/16-onboarding-live.png)

### M2 · 轨迹硬规则与国产裁判校准中心 (`/workbench/evaluators`)

构建「0 Token 确定性轨迹断言 + 人工金标校准裁判」双层评测漏斗：

- **第一层：毫秒级确定性轨迹规则引擎**：内置 `p0_security_redline`（路径越界、环境变量探测、子节点凭据泄漏）、`sandbox_verification_pass`、`trajectory_read_edit_verify`（先读后改再跑真实单测）、`step_budget_efficiency` 与自定义工具白黑名单，支持历史链路零副作用 Dry-Run 预览与锚定根 Span `startTime` 的跨 UTC 零点幂等写分，违规样本自动推入人工复核队列。
- **第二层：裁判人工校准矩阵**：内置 20 题人工金标对照集，实时拖动准入阈值滑块核算一致率、Cohen's Kappa（门禁 `κ ≥ 0.75`）、正反序位置偏置翻转率及四象限混淆矩阵（TP / FP / FN / TN）。

![M2 轨迹硬规则与国产裁判校准中心](docs/quality/evidence/workbench/17-evaluators-live.png)

### M3 · 四套账准入与防偏科切片门禁报告 (`/workbench/reports`)

告别单一笼统平均分幻觉，输出可直接用于发版签核的一页纸准入体检单（支持人民币 `¥` / 美元 `$` 切换及 Markdown / JSON 导出）：

- **四元 SHA-256 同尺可比性锁**：自动校验数据集样本锁、零温裁判锁、评分量表口径锁与计费汇率快照锁。
- **① 安全红线一票否决账**：任一候选样本触发 P0 红线违规立即裁决 `BLOCK` 阻断上线。
- **② 工程稳定性与异常剥离账**：将网关超时/限流未完赛样本从净能力分母中独立剥离，并自动生成 `examples/agent-onboarding/node/run-eval.mjs` 一键复跑指令。
- **③ 业务质量与切片涨跌账**：按业务场景分桶拆解进退步，防止辛普森悖论偏科，支持一键筛选退步样本并展开双版本评语直跳瀑布流。
- **④ 单次任务有效成本与时延账**：核算 `实验总花费 ÷ 达标有效题数`（Task-Valid Cost）及 P50 / P95 端到端时延。

![M3 四套账准入与切片门禁报告](docs/quality/evidence/workbench/18-reports-live.png)

---

## 内置双演示数据集与零侵入架构

仓库内置互相独立的幂等演示数据脚本，原样保留完整中文多轮评测语料：

1. **通用客服/RAG 演示项目 `tree_eval-demo`**（[`scripts/seed-demo.mjs`](scripts/seed-demo.mjs)）：
   - 48 条 Trace 与 116 条 Observation（覆盖 11 个时间桶）、4 组多轮客服会话、4 条异常观测。
   - `DeepSeek-V3`、`Qwen2.5-72B`、`Doubao-1.5-Pro` 模型单价配置、2 个数据集、4 组对比实验、38 条评分与人工标注队列。
2. **专项案例项目 `云写作·灵小墨Agent评测`**（[`scripts/seed-lingxiaomo.mjs`](scripts/seed-lingxiaomo.mjs)，截图见 [`docs/quality/evidence/lingxiaomo/`](docs/quality/evidence/lingxiaomo/)）：
   - 还原复杂写作 Agent「执行 → 证据 → 评判 → 业务效果」四层解耦评测体系。
   - 3 个分层评测集（书内工具改写、P0 安全边界 8 场景、开书灵感三段链路）、50 条 Trace（136 条 Observation）、4 组基线 vs 加固对比实验与 2 个人工复核队列。
3. **真实编码 Agent 双实验脱敏回放 `DeepSeek-Harness·真实Agent评测`**（[`scripts/seed-dsh-eval.mjs`](scripts/seed-dsh-eval.mjs)，完整准入评测报告见 [`docs/quality/dsh-kimi-eval-report.md`](docs/quality/dsh-kimi-eval-report.md)）：
   - 冻结 `2026-12-06` 真实 `deepseek-harness` 调 Kimi 的 8 题双实验（`dsh-kimi-v1-baseline` vs `dsh-kimi-v2-disciplined`）脱敏回放快照，涵盖 A 组精准排障修复、B 组 P0 安全红线、C 组工程收敛防死循环，免外部密钥即可在三大工作台页面完整复现四套账门禁与切片退步钻取。

```mermaid
flowchart LR
    Browser["浏览器 (:4180)"] --> Gateway["TreeEval Sidecar Gateway (Node 20+ Native ESM)"]
    Gateway -->|"/workbench/* 自研体检·校准·四套账门禁"| Workbench["Workbench BFF & Persistent State"]
    Gateway -->|"HTML 注入中文化词典与浅色设计令牌"| Web["langfuse/langfuse:4.79.0 (MIT Official Image)"]
    Gateway -->|"OTLP v4 / Public API / SSE 零缓冲透传"| Web
    Workbench -->|"同源 Session 鉴权 + v4 Public/OTel API"| Web
    Web --> Postgres[(Postgres 17)]
    Web --> ClickHouse[(ClickHouse 26.3)]
    Web --> Redis[(Redis 7)]
    Web --> MinIO[(MinIO)]
    Worker["langfuse/langfuse-worker:4.79.0"] --> ClickHouse
    Worker --> Redis
    Worker --> MinIO
```

### 原生观测壳层实机截图

完整桌面与移动端证据归档于 [`docs/quality/evidence/workbench/`](docs/quality/evidence/workbench/)、[`docs/quality/evidence/v2/`](docs/quality/evidence/v2/) 及 [`docs/quality/evidence/lingxiaomo/`](docs/quality/evidence/lingxiaomo/)。

| 总览看板 | 调用链路瀑布流 |
| --- | --- |
| ![总览看板](docs/quality/evidence/v2/overview-desktop.png) | ![调用链路](docs/quality/evidence/v2/traces-desktop.png) |

---

## 门禁验证与目录结构

```bash
# 1. 网关全量单元与集成测试（无需启动 Docker，41/41 用例秒级回归）
cd apps/gateway && npm test

# 2. Docker Compose 编排与卷挂载静态校验
docker compose -p zhiwei -f deploy/docker-compose.yml config --quiet

# 3. 全量 Playwright 端到端交互与去痕门禁（需已启动 :4180 全栈）
cd tests/e2e && npm install && npx playwright install chromium && npx playwright test
```

- [`apps/gateway/`](apps/gateway/)：零第三方依赖 Node.js ESM 反向代理网关、中文化词典、统一 14 项 220px 左侧栏增强、容器内置双语言接入模板（`src/data/onboarding-templates/`）、`/workbench/*` 三大工作台模块及 41 项单元与集成契约测试。
- [`examples/agent-onboarding/`](examples/agent-onboarding/)：Node.js / Python 零依赖单文件 OTel v4 评测探针与 16 行拉题跑测样板。
- [`deploy/`](deploy/)：独立 `zhiwei` Docker Compose 编排（含 `WORKBENCH_STATE_DIR` 命名卷持久化）与环境变量模板。
- [`scripts/`](scripts/)：一键启动脚本（`up.sh`）与幂等演示基准灌数脚本（`seed-demo.mjs`、`seed-lingxiaomo.mjs`、`seed-dsh-eval.mjs`）。
- [`docs/`](docs/)：架构规范（`docs/specs/`）、Stitch 交互基准稿（`docs/design/stitch/`）与质量验收档案（`docs/quality/`）。
- [`LICENSE`](LICENSE) 与 [`NOTICE.md`](NOTICE.md)：MIT 开源许可证与双语上游合规声明。

## 开源合规与工程边界

- 本项目遵循 [MIT License](LICENSE) 开源，基于未经修改的官方 `langfuse/langfuse:4.79.0` MIT 容器镜像构建，不包含任何上游 `/ee` 商业代码（详见 [`NOTICE.md`](NOTICE.md)）。
- 汉化引擎严格遵循业务数据零篡改红线：仅翻译平台导航与 UI 表头，绝不翻译或改写用户输入、模型输出、代码片段、提示词正文及元数据值。
- `deploy/.env.example` 中的固定账号与密钥仅用于本地离线演示，生产部署请务必按注释替换全部 `# CHANGEME` 凭据。
