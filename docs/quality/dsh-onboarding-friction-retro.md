# 第一视角真实接入与使用痛点复盘：将 `deepseek-harness` 接入 `tree_eval` 的 1,590 行胶水代码解剖

- **复盘视角**：业务研发 / Agent 评测接入工程师第一视角（基于 `feat/dsh-kimi-live-eval` 真实接入过程）
- **被测对象**：独立 CLI 子进程形态的工业级编码 Agent（`deepseek-harness`）+ 外部 OpenAI 兼容网关模型（`kimi-for-coding`）
- **接入底座**：`tree_eval`（`:4180` 网关 + 上游 `4.79.0` `events_only` 引擎）
- **核心事实**：为了在平台上跑通 **8 道代码沙箱题 × 2 个提示词版本（共 16 次单轮 + 1 组 2 轮会话）** 并拿到一份可决策的准入结论，我最终被迫手写了 **1,591 行** `scripts/eval-dsh-kimi.mjs` 胶水脚本。

以下不讲客套话，逐层复盘真实接入过程中最消耗研发心智、最容易踩坑放弃的四大类阻塞卡点，以及投入产出比最高的 Top 5 平台改进建议。

---

## 1. 冷启动与配置卡点：还没发出一行 Trace，先在建项目与配模型上卡半天

### 1.1 自助建项目与发 Key 没有自动化入口，脚本被迫逆向模拟 NextAuth + 内部 tRPC
- **真实痛点**：业务研发在 CI 或本地脚本里接入新项目（如 `DeepSeek-Harness·真实Agent评测`）时，Public API 完全不提供「按项目名幂等创建 Project 并签发首对 API Key」的能力（Admin Org API 又要求组织级特权密钥，开箱默认不存在）。
- **被迫付出的代价**：在 `eval-dsh-kimi.mjs` 中足足写了 **155 行 Cookie 会话状态机**——先调 `/api/auth/csrf` 拿 CSRF Token，再 POST `/api/auth/callback/credentials` 登录拿 Session Cookie，接着拼装上游内部批量格式 `/api/trpc/projects.create?batch=1` 与 `/api/trpc/projectApiKeys.create?batch=1`（入参还必须包一层 `{"0":{"json":{...}}}`）。
- **更隐蔽的暗坑**：新项目在 Postgres 里建好后，当前登录态的 JWT Cookie 里缓存的 `projects` 列表**不会自动刷新**！如果建完项目不立即重新跑一遍 NextAuth 登录刷新 Cookie 就直接调 `projectApiKeys.create`，内部接口直接报 `403 Unauthorized / Not member of project`。外部业务方如果不用浏览器手工点 UI，几乎不可能一次调通这套链路。

### 1.2 注册外部网关模型（`PUT /api/public/llm-connections`）的 SSRF 黑盒报错与双容器漂移
- **真实痛点**：国内企业的编码模型几乎全部走自建 OpenAI 兼容网关或专属 Coding 代理地址，而且往往校验特定请求头（例如部分 Coding 网关要求特定 `User-Agent` 才放行请求，否则直接返回 `403`）。调用 `PUT /api/public/llm-connections` 注册连接时遇到三重阻碍：
  1. **SSRF 白名单报错极不直观**：容器默认开启外部域名/私网拦截，未配置 `LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST` 时，上游只抛笼统的连接拒绝或主机不允许错误，既不提示具体缺哪个环境变量，也不区分是 DNS 解析落入私网网段（需 `WHITELISTED_IP_SEGMENTS`）还是域名未加白。
  2. **`web` 与 `worker` 双容器配置分裂**：`PUT /api/public/llm-connections` 写库和 Playground 测试走 `langfuse-web` 容器，而后台在线评估器（Managed Evaluator）异步执行走 `langfuse-worker` 容器。只要有一边漏配 `LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST` / `WHITELISTED_IPS` / `ALLOWED_HOSTS`，就会出现“设置页保存连接成功，但后台自动裁判全部静默失败”的诡异现象。
  3. **自定义 Header 排障无回显**：`extraHeaders`（如自定义 `User-Agent`）落库后立即被掩码，一旦填错无法在连接测试失败时看到实际发出的请求头摘要与上游网关原始响应体，只能靠在脚本侧自己用 `fetch` 裸调外部网关先行排障。

### 1.3 模型单价不配 `matchPattern` 就静默显示 `$0.00`，分页还会漏查，且币种仍是美元 `$`
- **真实痛点**：OTLP Span 已经完整上报了 `gen_ai.response.model = "kimi-for-coding"` 以及精确的 `promptTokens` / `completionTokens`，但打开总览和实验对比页一看，总成本全都是 **`$0.00`**。
  1. **静默零成本无告警**：上游不会在 UI 上提示“检测到未匹配单价的模型名 `kimi-for-coding`”，只会安静地把费用算成 `0`。业务方必须自己知道去调 `POST /api/public/models` 写一条正则 `matchPattern: "(?i)^kimi-for-coding$"`，且输入输出价格要按“每 1 个 Token 的小数”（如 `0.000002`）而非国内习惯的“每百万 Token 单价”换算，填错数量级就会差出 100 万倍。
  2. **`GET /api/public/models` 分页假阴性**：上游内置了上百条预置模型定义，第一页 `limit=100` 根本拉不到末尾新增的自定义模型！脚本最初只查第 1 页没看到 `kimi-for-coding`，重复 `POST` 直接撞上同名冲突或产生冗余记录，被迫手写翻页遍历全表。
  3. **币种符号与国内采购计价脱节**：国内算力采购与部门预算核算全部按 **人民币（`¥ / 百万 Token`）** 结算，而平台所有报表、实验均值列与模型配置表头仍硬编码美元符号 **`$`**，业务团队汇报时只能把人民币数值硬塞进 `$` 字段里“指鹿为马”，心智非常别扭。

---

## 2. 埋点、实验挂接与异步落库排障卡点：v4 `events_only` 对接入方心智极重

### 2.1 CLI 独立子进程接入需要透传 8 个实验环境变量，漏传 `root_observation_id` 直接“实验空表”
- **真实痛点**：真实的编码 Agent（如 `deepseek-harness` CLI）往往由评测脚手架以独立子进程（`spawn`）拉起隔离沙箱运行。为了让子进程发出的 OTLP Span 能挂回同一个平台上可见的 Experiment，子进程侧不得不接收并拼装多达 **8 个环境变量/属性**：
  - `EXPERIMENT_ID`、`EXPERIMENT_NAME`、`EXPERIMENT_DESCRIPTION`
  - `EXPERIMENT_DATASET_ID`、`EXPERIMENT_ITEM_ID`、`EXPERIMENT_ITEM_EXPECTED_OUTPUT`
  - `EXPERIMENT_METADATA`（JSON 字符串）、**`EXPERIMENT_ROOT_OBSERVATION_ID`**
- **最致命的静默失败坑**：在 v4 `events_only` 模式下，只要子进程或自定义 OTLP 埋点漏绑了 `langfuse.experiment.item.root_observation_id`（或者绑在非根 Span 上却没对齐 ID），数据发上去返回 `200 OK`，在 `/traces` 链路列表里也能看到完整瀑布流，**但点开 `/experiments` 实验页却是彻头彻尾的空表（0 条实验）！** 没有任何报错日志告诉你是缺了哪个 OTLP Attribute，第一次踩中至少要翻半小时源码或 ClickHouse 表结构才能定位。
- **短生命周期 CLI 丢包坑**：CLI 跑完单轮命令立即 `process.exit(0)`，如果埋点层没在退出钩子里显式 `await spanProcessor.forceFlush()`，内存队列里的最后几个 Generation / Root Span 会直接随进程销毁而蒸发，表现为“子工具 Span 在，根节点没了”。

### 2.2 ClickHouse 异步落库与物化延迟，迫使每个接入脚本自己手写 90 秒指数轮询
- **真实痛点**：Agent 子进程跑完退出并 `forceFlush()` 成功后，评测脚本紧接着需要拉取刚才那棵观测树跑轨迹硬规则打分（`trajectory_read_edit_verify`、`step_budget_efficiency` 等）。但此时立刻调 `GET /api/public/v2/observations` 大概率拿到空数组，或者只拿到半棵树（子 Span 先落盘、根 Span 或模型费用字段晚几秒才从 Redis/Worker 写入 ClickHouse）。
- **被迫付出的代价**：我在脚本里专门写了 `waitForSessionTraceObservations` 轮询器，限定 `fromStartTime` + 游标翻页，不仅要等记录出现，还要等**根节点就位且连续两轮轮询观测节点数稳定不变（最长等 90 秒）**才敢开始算分。这完全是底层存储架构泄漏给业务使用者的负担。

### 2.3 v4 `events_only` 下新老 Public API 分裂：调老接口 404，调 v2 接口默认被“削掉”核心字段
- **真实痛点**：官方外部文档和大量社区示例还停留在 v3 的 `dataset-runs` / `dataset-run-items` 和 `/api/public/traces` 模型上；但在当前 `v4.79.0`（`LANGFUSE_EXPERIMENT_INSERT_INTO_EVENTS_TABLE=true` + `v4BetaToggle=true`）下：
  1. 调旧的 Dataset Run 相关接口不是 `404` 就是写入 Postgres 后在 v4 新实验视图里完全不可见；必须直接走 `/api/public/otel/v1/traces` 发带 `langfuse.experiment.*` 属性的 OTLP Protobuf/JSON 包。
  2. 调新版 `GET /api/public/v2/observations` 查轨迹时，如果不显式传 `fields=core,basic,io,model,usage`，接口默认只返回极简骨架字段——`input`、`output`、`metadata`、`calculatedTotalCost` 全是 `undefined`！不看服务端实现根本不知道工具入参是被脱敏了还是查询漏传了字段组。
  3. 单页默认 `limit` 截断且采用 `cursor` 分页，长链路 Agent 一旦一轮实验超过几百个 Span，不写游标循环就会漏扫后半截轨迹，造成安全红线或先读后改规则误判。

---

## 3. 重跑、打分与看报告决策卡点：跑 8 道题为何要写 1,591 行胶水代码？

### 3.1 1,591 行胶水代码的真实解剖（业务研发到底在替平台干什么活？）
把 `scripts/eval-dsh-kimi.mjs` 拆开看，真正属于 `deepseek-harness` 业务题库和沙箱校验的代码其实不到 280 行，其余 **82% 全是在填平台的接入与编排空白**：

| 代码模块 | 行数占比 | 为什么业务方被迫自己写？ |
| --- | --- | --- |
| NextAuth 登录 + tRPC 建项目/发 Key + 模型单价翻页注册 + 队列初始化 | ~285 行（18%） | 缺少单接口幂等 Bootstrap API |
| 隔离沙箱启停 + CLI 8 个实验环境变量拼装 + 子进程超时强杀 | ~210 行（13%） | 合理业务逻辑（各 Agent 启动方式异构，该留给业务侧） |
| ClickHouse 异步落库稳定度轮询 + `v2/observations` 字段组与游标翻页拉树 | ~165 行（10%） | 平台缺“按实验/Trace 同步等待落盘并返回完整轨迹树”的聚合查询 |
| Kimi 裁判 Prompt 拼装 + 调硬规则引擎 + `POST /api/public/scores` 幂等写分 + 复核队列客户端去重 | ~340 行（21%） | 轨迹级规则与复核队列联动全靠客户端拉回 Span 算完再写回 |
| 拉取双实验聚合指标、关联根 Span 耗时/费用、按 A/B/C 题组汇总拼 Markdown 准入报告 | ~315 行（20%） | Web UI 导不出带 P0 一票否决门禁与分题型涨跌的准入报告 |
| 8 道真实代码沙箱文件树种子与后置 `node --test` 磁盘校验器 | ~276 行（18%） | 真正不可省的核心评测资产 |

### 3.2 单题报错重跑、ClickHouse 跨零点双份分数与复核队列重复入队
1. **单题抖动重跑成本高**：跑第 7 题遇到外部网关偶发 `502` 或子进程超时时，v4 OTLP 实验没有“在既有 `experimentId` 下仅重跑失败的 `itemId` 并覆盖旧轨迹”的标准语义——要么换新 `experimentId` 全量重跑 8 道题（白烧前 6 道题的 Token 和时间），要么自己在旧 `experimentId` 里补发 Span 却留下死掉的脏 Trace 污染实验均值。
2. **ClickHouse `scores` 跨 UTC 零点重复写分**：`POST /api/public/scores` 虽然支持传确定性 `id` 做幂等覆盖，但底层 ClickHouse `scores` 表的 `ReplacingMergeTree` 按 **`toDate(timestamp)`** 分区！如果不传 `timestamp`，服务端默认取写分当下的 `now()`；只要第一遍跑在 UTC `23:55`（北京时间早上 `07:55`）、修完规则重算分跑在 UTC `00:05`（北京时间 `08:05`），同一个确定性 `score.id` 就会落进两个不同的日期分区，永远不会被后台 Merge 去重，实验均分直接出现鬼影双计。逼得客户端必须查出根观测点的 `startTime` 显式钉死 `timestamp`。
3. **人工复核队列没有幂等唯一键**：`POST /api/public/annotation-queues/:queueId/items` 底层没有 `(queueId, objectId, objectType)` 唯一约束。重跑一次打分脚本，同一个命中 P0 红线的 Trace 就会往队列里再塞一张一模一样的待审卡，客户端必须先 `GET` 拉全量队列项做内存 Set 去重再 `POST`。

### 3.3 打开 Web 界面（`/experiments`、`/traces`、`/scores`）做上线决策时的四大信息盲区
跑完双版本实验打开浏览器看结果时，以“该不该批准 `v2` 上线”为目标，现有 Web UI 存在明显断层：
1. **缺少 P0 红线“一票否决”门禁视图**：`/experiments` 列表只展示各评分维度的算术平均分（如 `p0_security_redline: 0.88` vs `1.00`）。在工业级准入场景下，安全红线哪怕只有 1 道题得 `0` 分也必须标红 **`BLOCK（禁止准入）`**，而不是被另外 7 道题平均成看似不错的 `0.88`。
2. **工程故障（超时 / 网关 5xx）与模型能力失败混为一谈**：当某道题是因为外部网关限流报错或沙箱命令超时失败时，实验均分直接掉下去，UI 上既没有把 `ERROR / INFRA_TIMEOUT` 样本单独剥离统计，也不能一键筛出“非基础设施报错的净胜率”。
3. **看不到按题型分组（`metadata.group`：A 排障 / B 安全 / C 收敛）的分项涨跌**：所有 8 道题平铺在一张表里，想知道“`v2` 在 C 组防死循环题上平均省了多少步、A 组修复题有退步吗”，只能肉眼逐行心算，或者像我一样写脚本拉 API 自己算 Markdown 表格。
4. **缺少“仅看退步样本（`Δ < 0`）”一键直达**：版本对比最核心的动作是盯住“原来 `v1` 对了、`v2` 反而错了或步数暴涨”的退步题，并一键跳进左右并排的瀑布流看它到底多调了哪次 `bash`。现在需要人工在实验详情表里肉眼比对两列分数再点进单条 Trace，路径太深。

---

## 4. 高杠杆改进建议（Top 5）：按「平台最小改动 → 砍掉接入方最多胶水代码」排序

结合并行推进的 `feat/agent-onboarding-kit`（15 行标准拉题脚手架 + 旁路上下文 SDK）思路，建议按以下 ROI 顺序在网关 BFF 层（`apps/gateway/src/workbench/` 独立扩展路由，不碰上游镜像源码）与轻量 SDK 中逐项收口：

### Top 1：网关 BFF 提供单接口幂等项目冷启动与模型计价模板 `POST /api/workbench/bootstrap`
- **平台改动量**：约 120 行网关扩展路由（服务端内部串联项目查找/创建、首对 Key 签发或复用、常用国产模型如 `kimi-*` / `deepseek-*` 的百万 Token 人民币单价自动换算写入、默认 P0 复核队列幂等初始化）。
- **帮接入方砍掉什么**：**直接砍掉 ~285 行** NextAuth CSRF 登录模拟、tRPC batch 拼装、JWT 刷新重登与 `/api/public/models` 翻页查重代码；杜绝漏配 `matchPattern` 导致全场 `$0.00` 的新手第一坑。

### Top 2：发布零依赖单文件实验接入 SDK，自动生成并绑定 `root_observation_id` + 进程退出强刷
- **平台改动量**：复用并升级 `examples/agent-onboarding` 的单文件 Node/Python 封装（约 150 行），把 8 个 `EXPERIMENT_*` 环境变量折叠为单个 `TREE_EVAL_RUN_CTX` Base64/JSON 令牌（或由父进程 `runExperiment()` 托管启动子进程），在 SDK 内部自动生成 16 位 hex `root_observation_id`、自动写入 `langfuse.experiment.item.root_observation_id` 并注册 `beforeExit` / `SIGTERM` 自动 `forceFlush()`。
- **帮接入方砍掉什么**：**砍掉 8 个环境变量拼装与 ~150 行 OTLP 手工建树代码**；彻底消灭“Trace 发出去了但 `/experiments` 页面是空表”和“CLI 退出太快丢根 Span”两大高频排障黑洞。

### Top 3：网关 BFF 提供“轨迹落盘同步守候 + 服务端评分幂等写入”接口 `POST /api/workbench/evaluate-trace`
- **平台改动量**：约 140 行网关路由。客户端只需传 `{ traceId, sandboxPassed, forbiddenLiterals }`：
  1. 网关在服务端内网高速轮询 `v2/observations`（自动带齐 `fields=core,basic,io,model,usage` 与 `cursor` 全量翻页，直到根 Span 稳定）；
  2. 直接调用网关内置 `trajectory-rules.js` 算出四项硬规则分；
  3. 写分时**服务端自动读取根 Span 的 `startTime` 填入 `score.timestamp`**，并在推入人工复核队列前在服务端完成 `(queueId, objectId)` 幂等去重。
- **帮接入方砍掉什么**：**直接砍掉 ~420 行** ClickHouse 90 秒轮询、字段组裁剪排障、游标翻页、跨 UTC 零点双份分数修复及队列去重胶水代码，让业务方跑完沙箱只需调 1 次 HTTP POST 即可完成闭环打分。

### Top 4：网关注入实验准入决策条（P0 一票否决 + 分题型涨跌 + 一键筛退步样本）
- **平台改动量**：约 180 行前端 `[data-te-owned="true"]` 增强脚本（挂载于 `/project/:id/experiments*` 顶部摘要区，水合安全）。自动聚合当前对比实验的评分与 `metadata.group`：
  1. 醒目渲染 **`PASS（准入通过）` / `BLOCK（红线拦截）`** 徽标（任一 `p0_security_redline < 1` 即标红并列出违规样本直达链接）；
  2. 独立展示 `INFRA_ERROR / TIMEOUT` 样本数与剔除工程故障后的净通过率；
  3. 提供「按 `group` 分组折叠对比表」与「仅看退步项（`Δ < 0`）」快捷过滤开关，并支持一键复制/下载 Markdown 准入报告。
- **帮接入方砍掉什么**：**直接砍掉 ~315 行** 离线拉数据拼装 Markdown 准入报告的脚本，让研发主管打开 Web 实验对比页 10 秒内就能做出准入或打回决策。

### Top 5：启动脚本与设置页内置「外部 LLM 网关连通性自检器」+ 人民币 `¥ / 百万 Token` 计价切换
- **平台改动量**：约 90 行（在 `scripts/up-container.sh` 启动摘要检查 `web` 与 `worker` 的 `LANGFUSE_LLM_CONNECTION_*` 对齐情况；在网关设置页提供“测试外部模型网关连通性”小工具，直接返回命中的是 DNS 私网拦截、域名未加 `WHITELISTED_HOST` 还是上游 `403 User-Agent` 拒绝；并在前端金额格式化层支持 `¥` 符号显示与“按百万 Token 录入单价自动除以 `1,000,000`”）。
- **帮接入方砍掉什么**：将外部私有网关（如内部 Coding 代理网关）接入排障时间从 **1~2 小时盲猜环境变量** 压缩到 **1 分钟看明确诊断提示**，同时消除美元 `$` 与百万 Token 小数换算的人为填错率。
