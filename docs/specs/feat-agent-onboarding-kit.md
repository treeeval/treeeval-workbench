# 专项 Spec：业务方 Agent 自助接入样板包与离线接入指南（Plan 1.5 前置底座）

- 目标分支：feat/agent-onboarding-kit（基于最新 origin/main 切出独立分支并推送 origin/feat/agent-onboarding-kit，严禁改动或推送 main）
- 架构与门禁基准：严格遵守 AGENTS.md 第 1.1 节无状态协作门禁与第 4.3 节 Langfuse v4.79.0（events_only 模式）协议要求
- 核心设计原则：
  1. 砍掉通用跑测器（No Universal Runner）：各业务触发方式异构（RPC / MQ / 桌面端 / 私有会话），统一采用「业务侧用 15 行标准脚手架拉题、调自有入口、自动挂回实验」模式；
  2. 严禁污染业务返回值：内部检索、工具入参出参、模型 Token 一律通过上下文（Python contextvars / Node AsyncLocalStorage）旁路异步上报至 :4180，业务函数返回值保持原样。
- 允许新增范围（白名单，与 main 在途任务零文件交集）：
  - docs/specs/feat-agent-onboarding-kit.md
  - examples/agent-onboarding/python/（零第三方依赖单文件封装 tree_eval_sdk.py、三节点埋点样板 demo_agent.py、≤20 行拉题跑测脚本 run_eval.py）
  - examples/agent-onboarding/node/（零第三方依赖单文件封装 tree-eval-sdk.mjs、三节点埋点样板 demo-agent.mjs、≤20 行拉题跑测脚本 run-eval.mjs）
  - examples/agent-onboarding/prompts/coding-agent-onboarding-zh.md（复制给 Cursor / Claude Code / Codex 自动帮业务仓库完成埋点与跑测接入的中文提示词模板）
  - examples/agent-onboarding/verify-onboarding.mjs（实机连 :4180 跑通双语言样板并校验证据链完整度的自动化验收脚本）
  - docs/guide/agent-onboarding-guide.md（替代被去痕隐藏的海外外链文档的平台离线中文接入指南）
- 严禁触碰黑名单：严禁修改 apps/gateway/、deploy/、docs/design/stitch/、docs/quality/00-project-state.md、AGENTS.md 或官方镜像。

---

## 第 2 轮审查修复契约（针对 `6c4b31b` 检出的 5 项漏洞，修完即合入 `main`）

开工前先在 `feat/agent-onboarding-kit` 分支执行 `git fetch origin && git rebase origin/main` 同步最新主线，仅在本分支白名单文件范围内完成以下 5 项修复（严禁触碰黑名单文件）：

1. **[P1-1] 修正 `compareUrl` / `compare_url` 指向 v3 废弃路由 `/datasets/<datasetId>/compare` 的错误**：
   - **现状漏洞**：`examples/agent-onboarding/node/tree-eval-sdk.mjs:561`、`examples/agent-onboarding/python/tree_eval_sdk.py:794`、`docs/guide/agent-onboarding-guide.md:163` 与 `examples/agent-onboarding/verify-onboarding.mjs:267` 均拼装了旧版 v3 路由 `/project/<projectId>/datasets/<datasetId>/compare`；在当前 v4 `events_only` 模式下实验落入 ClickHouse `events` 表，真实可查看路由为 `/project/<projectId>/datasets/<datasetId>/experiments`（或项目级 `/project/<projectId>/experiments`）。
   - **修复标准**：统一修正为 `/project/${projectId}/datasets/${datasetId}/experiments`，并在 `verify-onboarding.mjs` 中携带登录 Cookie 实机 `GET` 请求该 URL，断言 HTTP `200` 且非 404 错误页。
2. **[P2-1] 修复 Python `_invoke_with_timeout` 被 `with ThreadPoolExecutor` 阻塞锁死导致超时失效**：
   - **现状漏洞**：`examples/agent-onboarding/python/tree_eval_sdk.py:668-673` 使用 `with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:` 包裹 `fut.result(timeout=timeout_sec)`；一旦业务函数卡死触发 `TimeoutError`，退出 `with` 块时 Python 标准库 `__exit__` 自动执行 `pool.shutdown(wait=True)` 无限阻塞等待卡死线程结束，`timeout_ms` 完全失效。
   - **修复标准**：移除 `with` 上下文管理器，显式创建 `pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)`，在 `finally` 中调用 `pool.shutdown(wait=False, cancel_futures=True)`，并在 `verify-onboarding.mjs` 增加 1 条 Python 卡死函数在 `timeout_ms=300` 内按时返回超时记录的实测断言。
3. **[P2-2] 补齐 `postScore` / `post_score` 根观测点 `timestamp` 锚定与 v4 实验根 `observationId` 对齐**：
   - **现状漏洞**：双语言 SDK 调 `POST /api/public/scores` 未传 `timestamp`（跨 UTC 零点复用同一 `runId` 重跑会因 ClickHouse `toDate(timestamp)` 分区不同产生双份重复分数），且若评估器返回子 `observationId` 会导致 `/experiments` 视图漏聚合。
   - **修复标准**：`postScore` / `post_score` 支持传入 ISO `timestamp`；`runExperiment` / `run_experiment` 写分时显式将根 Span `startNs` 转换的 UTC ISO 字符串作为 `timestamp` 传入，并将写往平台的 `observationId` 统一固定为 `rootObservationId`（若自定义评估器传入了子 `observationId`，保留在 `score.metadata.targetObservationId` 中）。
4. **[P2-3] 修正 `traceAgent` / `@trace_agent` 根节点观测类型为 `"agent"` 并内置基础敏感凭据脱敏**：
   - **现状漏洞**：`node/tree-eval-sdk.mjs:267,503` 与 `python/tree_eval_sdk.py:415,481,738` 将顶层入口的 `langfuse.observation.type` 硬编码为 `"span"` 而非 `"agent"`；且 `serializePayload` / `_serialize_payload` 未做默认密钥掩码。
   - **修复标准**：顶层根 Span 的 `obsType` 统一改为 `"agent"`（嵌套子 `traceAgent` 仍可为 `"agent"` 或 `"span"`，并在 `verify-onboarding.mjs` 断言根节点 `type === "AGENT"`）；在双语言序列化层内置默认敏感凭据脱敏（自动将 `sk-[A-Za-z0-9_-]{12,}`、`gho_[A-Za-z0-9_]{12,}`、`Bearer <token>` 替换为 `[REDACTED]`，同时严禁修改业务函数真实返回值）。
5. **[P2-4] 补齐 Node SDK 进程退出自动刷盘钩子与入口直跑判断兼容性**：
   - **现状漏洞**：Python 版已注册 `atexit.register(flush)`，但 `node/tree-eval-sdk.mjs` 未注册 `beforeExit` 自动刷盘钩子；`node/demo-agent.mjs:122` 直接用字符串拼接 `file://${process.argv[1]}` 在含空格/软链路径下易失配。
   - **修复标准**：在 `node/tree-eval-sdk.mjs` 注册单次防重入 `process.on("beforeExit", ...)` 自动触发 `flush()`；`node/demo-agent.mjs` 改用 `pathToFileURL(path.resolve(process.argv[1])).href` 判断直跑入口。

## 验收与交付门禁
- 实机运行 `node examples/agent-onboarding/verify-onboarding.mjs` 全绿通过（临时项目自动销毁、既有三套演示/评测基准项目 100% 零污染）；
- 同步跑一遍 `cd apps/gateway && npm test` 与 `cd tests/e2e && npx playwright test` 确认主线门禁全绿；
- 扫描暂存区确保零明文密钥、零原厂外链（`langfuse.com` / `github.com/langfuse` / `pk-lf-` / `sk-lf-`）、零 `.cache/` 后强推或推送 `origin/feat/agent-onboarding-kit` 并回报 commit SHA。
