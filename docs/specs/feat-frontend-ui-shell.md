# 前端 Spec：`tree_eval` 注入层、去痕引擎、侧栏 IA 重构与 B 端视觉皮肤

- **总系分与契约基准**：`docs/specs/arch-langfuse-impact-analysis.md`（严格遵守 Contract C-002）
- **视觉设计基准**：`docs/design/stitch/INDEX.md`（Stitch `Tree Eval Precision Workbench`，16 屏已验收，Tier 3 项按总系分收敛对齐原生交互）
- **改动边界**：仅修改 `apps/gateway/public/` 与 `tests/e2e/`；**严禁修改** `apps/gateway/src/`（后端负责）、`deploy/`、`NOTICE.md` 或引入 Webpack/Vite 等前端构建打包链。
- **运行栈约束**：原生分层 CSS + 原生 ES Module（`<script type="module">`），零打包步骤，通过后端注入的 `?v=<version>` 控制缓存失效。

---

## 1. 前端模块化文件架构（`apps/gateway/public/`）

```text
apps/gateway/public/
├── css/
│   ├── tokens.css              # Layer 1: 覆写 Langfuse shadcn/Tailwind CSS 变量（首屏同步防 FOUC）
│   ├── layout-shell.css        # Layer 2: 220px 浅色侧栏、52px 顶栏、高密度表格与卡片、隐藏规则
│   └── components-fix.css      # Layer 3: 清零原版紫链、修复白底白字 Badge、登录页双字标、对比度与 Portal
├── js/
│   ├── boot.js                 # 入口：读取 window.__TREE_EVAL_CONFIG__、水合门禁、统一 Observer 与 SPA 路由监听
│   ├── dom-guard.js            # 水合检测、RAF 合帧防抖调度、安全跳过区判定、React 受控表单填值工具
│   ├── debrand-sanitizer.js    # 去痕：屏蔽 <video>、外链、GitHub 卡片、版本号、顶部横幅、Configure Tracing
│   ├── nav-restructure.js      # 侧栏：基于 pathname 后缀的 3 分组零搬移重排与非核心项隐藏
│   ├── i18n-engine.js          # 汉化：拉取 /brand/i18n/dictionary.json、增量 TreeWalker、属性与 title 同步
│   └── empty-state-enhance.js  # 空态与设置增强：数据集 3 步引导+CSV 下载、评估器 4 张中文模板、Trace 4 枚快捷筛选胶囊、设置页本地 Host+官方 SDK 代码段
├── i18n/
│   └── dictionary.json         # 结构化中文词典（exact / patterns / titles / placeholders），全量覆盖残余英文
├── assets/
│   ├── logo-mark.svg           # tree_eval 蓝底几何图标（统一全站，替代原版宋体字标）
│   └── favicon.svg
└── mocks/                      # 供前端独立开发与 Playwright Mock 联调使用
    ├── datasets-templates.json
    └── evaluators-templates.json
```

---

## 2. 视觉令牌与侧栏 IA 硬规格

### 2.1 CSS Design Tokens（`css/tokens.css` & `layout-shell.css` & `components-fix.css`）
- 强制浅色模式 `color-scheme: light`（彻底替代旧版暖纸米黄 `#f3eee6` 与深藏青侧栏 `#1c2430`）：
  - 画布 `--background`：`#F5F7FA`｜卡片 `--card`：`#FFFFFF`｜边框 `--border`：`#E5E6EB`
  - 品牌主色 `--primary`：`#1668DC`（悬停 `#2B7AE8`）｜选中浅底 `--accent`：`#EEF5FF`（文字 `#1668DC`）
  - 文本层级：主 `#1D2129` / 次 `#4E5969` / 弱 `#86909C`｜低饱和语义色：绿 `#00B42A`、橙 `#FF7D00`、红 `#F53F3F`
  - 圆角 `--radius`：`6px`（标签 `4px`）｜字体：`Inter, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif`｜表格单元格强制 `font-variant-numeric: tabular-nums`
  - 桌面端侧栏宽 `220px`（`#FFFFFF` 底 + `1px solid #E5E6EB` 右边框），顶栏高 `52px`。
- 明确修复旧版 4 类视觉 Bug：
  1. 原版紫色链接/按钮（`indigo`/`violet`/`purple`）全部重映射至 `#1668DC`；
  2. 白底白字 Badge（如原版「技能」旁白块）强制高对比度；
  3. 登录页屏蔽上游两张 Langfuse `<img>`，仅渲染单套 `tree_eval` 蓝底图标 + 字标，居中 `400px` 单卡，占位文案缩短为「请输入企业邮箱」防尾字裁切；
  4. 侧栏顶部组织名与 Radix Portal 下拉菜单确保对比度达标。

### 2.2 左侧导航 3 分组重排与隐藏（`js/nav-restructure.js`）
- **必须按 `<a>` 的 `pathname` 后缀匹配，禁止依赖文本匹配**：
  - **评测中心**（`order: 10–14`）：数据集（`/datasets`）、评测实验（`/experiments` 或 `/datasets/runs`）、自动评估器（`/evals`）、人工标注（`/annotation-queues`）、评分记录（`/scores`）
  - **提示词与调试**（`order: 20–21`）：提示词管理（`/prompts`）、在线调试（`/playground`）
  - **调用观测**（`order: 30–32`）：总览看板（`/project/:id`）、调用链路（`/traces`）、多轮会话（`/sessions`）
  - **底部固定区**：项目设置（`/settings`）+ 原生组织/项目切换器
  - **强制隐藏项**（`data-te-hidden="nav"`）：`/llm-connections`（或 AI 网关外链）、`/skills`、`/alerts`、`/users`、`/dashboards`、GitHub 收藏卡片、版本号（`v4.79.0 OSS`）、`预约交流`、`帮助与支持`、顶部 `Claude Code/Codex` 推广横幅、`Configure Tracing` 按钮、`<video>` 与所有 `langfuse.com`/`github.com/langfuse`/`cal.com`/`youtube.com` 外链。

---

## 3. React 18 / Next.js 水合安全红线（违反即不通过）

1. **水合门禁（严禁抢跑改 DOM）**：JS 必须通过 `dom-guard.js` 的 `whenHydrated()` 等待 `document.readyState !== 'loading'`、根容器出现 React Fiber 键（`__reactContainer$` / `__reactFiber$`）并延后 2 个 `requestAnimationFrame` 后才执行首轮 DOM 扫描。
2. **零节点破坏原则**：
   - 隐藏一律用 `data-te-hidden="..."` + CSS `display: none !important`，**严禁调用 `node.remove()`**；
   - 侧栏重排一律用 `display: contents` + Flex `order` + `::before` 渲染分组标题，**严禁跨父节点 `appendChild` 搬移 React 节点**；
   - 自定义空态/快捷条只能挂载在独立 `[data-te-owned="true"]` 容器内，离开页面或有真实数据时自行卸载，**严禁覆写 React 托管节点的 `innerHTML`**；
   - 文本翻译仅修改已有 `Text` 节点的 `nodeValue`，严格跳过 `<code>`、`<pre>`、`.cm-editor`、`.monaco-editor`、`[contenteditable]`、`input`/`textarea` 值与表格用户数据单元格（但需翻译表头、`placeholder`、`aria-label`、`document.title`）。
3. **单一 MutationObserver 防死循环**：全站共享 1 个 Observer，维护 `isMutating` 锁并忽略 `[data-te-owned="true"]` 子树，`attributeFilter` 仅限 `['class', 'href', 'placeholder', 'aria-label', 'title']`（严禁监听 `style` 或 `data-te-*`），使用 RAF 合帧批处理。
4. **SPA 软跳转同步**：包装 `history.pushState` / `replaceState` 并监听 `popstate`，派发 `te:route-change`，每次路由切换自动清理 `[data-te-owned="true"]`、同步标题并重跑去痕/侧栏/空态模块。
5. **降级兜底**：当 `/brand/templates/*` 返回非 200 或超时（>3000ms）时静默降级为纯本地引导，不得抛未捕获异常。

---

## 4. Tier 2 增强与全量词典清单

- **全量词典补齐（`public/i18n/dictionary.json`）**：在既有 545 条基础上，补齐登录、组织、首页、追踪、会话、提示词、数据集、评估器、设置页全部残余英文（含 `Turn traces into quality signals`、评估器 3 张英文模板卡、`Browse all templates...`、数据集 4 张英文说明卡、`Search - e.g.`、`Search filters`、`Quality`/`Slow`/`Off`、`Automations`、`Page 1 共`、`To start using sessions...`、`EVAL`/`ANNOTATION`/`API`、`Sign in` 等）。
- **4 项安全增量增强（`js/empty-state-enhance.js`）**：
  1. **数据集空态**：屏蔽视频后挂载中文 3 步引导 + 调用 `/brand/templates/datasets` 提供 UTF-8 CSV 模板一键下载；
  2. **自动评估器**：顶部独立区渲染来自 `/brand/templates/evaluators` 的 4 张中文模板卡，点击后通过 `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set` + `input`/`change` 事件安全预填原生表单；
  3. **调用链路**：搜索框下方挂载 4 枚中文快捷筛选胶囊（`低分 (<0.6)`、`慢响应 (TTFT >2s)`、`高耗时 (>5s)`、`仅看报错`），点击改写原生 URL `filter` 参数触发查询；
  4. **项目设置**：挂载本地接入地址 `http://localhost:4180` 复制条与真实可用的官方 `langfuse` Python/TS SDK 代码片段（不伪造 `TreeEvalClient`）。

---

## 5. Playwright 自动化视觉与去痕验收门禁（`tests/e2e/`）

覆盖 **9 个核心页面**（`sign-in`、`organization`、`overview`、`traces`、`sessions`、`prompts`、`datasets`、`evaluators`、`settings`）× **2 个视口**（桌面 `1440×900` + 移动 `390×844`），输出 18 张截图至 `docs/quality/evidence/v2/`，全部通过以下 4 项硬断言方可交付：

1. **零去痕残留**：`document.title` 与页面可见文本命中 `/langfuse/i` 为 `0`；可见外链命中 `langfuse.com`/`github.com/langfuse`/`cal.com`/`youtube.com`/`youtu.be` 为 `0`；可见 `<video>` 为 `0`；GitHub 卡片、版本号、`Configure Tracing`、顶部横幅及侧栏隐藏项均不可见。
2. **关键 CSS 计算值**：画布背景 `rgb(245, 247, 250)`、主色 `rgb(22, 104, 220)`、侧栏选中底 `rgb(238, 245, 255)`、桌面侧栏宽 `219–221px`、顶栏高 `51–53px`、表格 `tabular-nums` 生效、可见 Badge 满足 `color !== backgroundColor`。
3. **SPA 导航完整性**：桌面端依次点击侧栏 3 组所有可见菜单项，URL 正常切换且无整页刷新。
4. **零运行时报错**：`console.error === 0`（严禁 React `#418`/`#423`/`#425` 水合错误或 `removeChild` 异常）、`pageerror === 0`、所有 `/brand/*` 请求 HTTP `< 400`。
