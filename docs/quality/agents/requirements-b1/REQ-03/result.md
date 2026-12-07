# REQ-03 识别度盘点

## 结论

熟悉 Langfuse 的人不必看 Logo 文字，也能从近白锌色画布、锌黑主按钮、8px 圆角、12.75rem 浅色侧栏、薰衣紫链接、珊瑚红几何图标、IBM Plex Mono，以及“分组侧栏 + 追踪表格 + 登录卡片”的结构认出它。不改 web 源码时，名称、favicon、CSS 变量、侧栏颜色和登录页图片可由注入层替换。URL、接口路径、打包字符串和页面结构仍会留下上游痕迹。

## 我的理解

本任务只判断观众为什么会认出 Langfuse，以及 CSS/脚本注入可触达的稳定钩子。产品对外名称维持「知微观测」。只读源码，没有修改上游或打开真实页面。

## 隐含假设

- 演示使用自建 Docker，云登录页的区域切换不是本机首屏必现项。
- 注入样式能排在 Next 样式之后，或用更高优先级覆盖。
- 侧栏宽度存在内联变量，单靠 :root 覆盖不一定生效。

## 能证明的范围

以下来自 `/Users/bigtree/Documents/ChatGPT/langfuse` 当前源码，web 包 4.79.0。

### 可识别信号

| 信号 | 源码事实 | 路径 |
| --- | --- | --- |
| 文档标题 | 默认 `Langfuse`，登录页 `Sign in | Langfuse`，功能页 `{导航名} | Langfuse` | `web/src/components/layouts/default-head/getPageMetadata.ts`、`web/src/components/layouts/app-layout/hooks/useLayoutMetadata.ts` |
| Open Graph | `og:site_name` 是 `Langfuse` | `web/src/components/layouts/default-head/DefaultHead.tsx` |
| 语言 | `<Html lang="en">` | `web/src/pages/_document.tsx` |
| favicon | `/icon.svg`、`/icon256.png`、`/apple-touch-icon.png`，SVG 含 `#FF5D5F` | `useLayoutMetadata.ts`、`web/public/icon.svg` |
| 字标 | `langfuse-by-clickhouse.svg` 及白色版，默认 alt `Langfuse by ClickHouse` | `web/src/components/design-system/LangfuseWordmark/LangfuseWordmark.tsx` |
| 侧栏 Logo | 字标，折叠时 `LangfuseIcon`，默认 alt `Langfuse` | `web/src/components/design-system/LangfuseLogo/LangfuseLogo.tsx`、`LangfuseIcon.tsx` |
| 登录布局 | 上中字标、`Sign in to your account`，`max-w-[480px]`、`rounded-lg`、`shadow-sm` 卡片 | `web/src/features/auth/SignInPage.tsx`、`UnauthenticatedLayout.tsx` |
| 主色 | `--primary: 240 5.9% 10%`，强调 `--primary-accent: 243 75.4% 58.6%`，链接色相 246 | `web/src/styles/globals.css` |
| 画布 | 白底，正文 zinc-800，侧栏近白，锌色边框 | `web/src/styles/globals.css` |
| 圆角 | `--radius: 0.5rem` | `web/src/styles/globals.css` |
| 字体 | 系统无衬线，等宽为 IBM Plex Mono | `web/src/styles/globals.css`、`web/src/styles/fonts.ts`、`web/src/pages/_document.tsx` |
| 侧栏尺寸 | 桌面 12.75rem，移动 12rem，折叠 3rem | `web/src/components/ui/sidebar.tsx` |
| 侧栏分组 | Observability、Context management、Evaluation、AI Gateway、Infrastructure | `web/src/components/layouts/routes.tsx` |
| 暗色 | `.dark` 自定义变体，next-themes 修改 html class | `globals.css`、`_document.tsx` |
| 应用壳 | `div#__next`，认证布局使用 `SidebarProvider` | `globals.css`、`AuthenticatedLayout.tsx` |

源码中排除测试、stories 和 openapi 后，仍有 546 个文件含 `Langfuse`。首屏最显眼的是标题、favicon、字标和侧栏。

### HTML 注入点

- `_document.tsx` 有 `<Html lang="en">`、`<Head />`、`<body>`、`<Main />`、`<NextScript />`。
- `div#__next` 是整站挂载点，body 没有品牌 class。
- `data-sidebar` 的真实值包括 `sidebar`、`header`、`content`、`footer`、`group`、`group-label`、`menu`、`menu-item`、`menu-button`、`trigger`。定义在 `web/src/components/ui/sidebar.tsx`。
- `AppLayout.tsx` 和 `AuthenticatedLayout.tsx` 没有搜到 `data-testid` 或 `aria-label`。不要把不存在的 test id 写进选择器。
- 可替换资源可用 `img[src*="langfuse-by-clickhouse"]`、alt、`link[rel="icon"]`、`link[rel="apple-touch-icon"]`。
- 可替换标题用 `document.title`，站点名用 `meta[property="og:site_name"]`。
- 语义颜色钩子是 `--background`、`--foreground`、`--primary`、`--primary-accent`、`--link`、`--radius` 和 `--sidebar-*`。
- 侧栏宽度写入组件内联 style 的 `--sidebar-width`，外部 CSS 需要直接改元素或注入脚本改变量。

### 验收时必须承认仍然可见

- 路径不变：`/auth/sign-in`、`/project/[projectId]/traces`、`/sessions`、`/users`、`/prompts`、`/playground`、`/datasets`、`/evals`、`/experiments`、`/organization/[organizationId]`。
- 信息架构不变：分组、表格、追踪详情、筛选器和命令菜单仍相似。
- API、Next 打包字符串、环境变量名和源码注释仍有 Langfuse。
- 原始资源请求可能包含 `langfuse-by-clickhouse.svg` 和 `icon.svg`，除非网关一并改写。
- 用户数据、追踪内容、邮件和导出文本未被本任务证明可替换。

### 给「知微观测」的视觉约束

- 画布换暖纸色，例如 `#f3eee6`，正文 `#1c1915`，边框 `#ddd4c6`。主按钮使用墨绿色 `#243126`。
- 强调色和链接改青绿色，避开现有薰衣紫。珊瑚红不留在 favicon 和首屏图形。
- 圆角改为 `2px`。标题采用中文衬线，正文用系统黑体，等宽字体换掉 IBM Plex Mono。
- 侧栏改深墨底浅字，宽度约 15.5rem。因为宽度在内联 style 上，注入脚本要改 `[data-sidebar="sidebar"]` 及占位元素。
- 字标替换成「知微观测」，`document.documentElement.lang` 设为 `zh-CN`，标题后缀换成知微观测，分组和菜单交由词典翻译。

## 不能证明的范围

没有真实页面截图，不能证明像素、字体回退和暗色实际观感。没有统计打包 JS，不能把源码数量当作浏览器残留数量。没有核对邮件、导出、SDK 报错和 AI Gateway 内部页。暗色具体变量未逐项冻结。

## 与其他 agent 的冲突

REQ-01 负责导航译名，REQ-02 负责端口和镜像。本任务没有读取它们的交接包，不另起产品名。若译名或配色冲突，由主 agent 汇合后冻结。

## 需要冻结的字段

| 字段 | 建议值 | 说明 |
| --- | --- | --- |
| visible_product_name | 知微观测 | 标题后缀、字标 alt、og:site_name |
| html_lang | zh-CN | 替换 en |
| canvas_background | #f3eee6 | 暖纸色画布 |
| ink | #1c1915 | 正文 |
| accent_hue | 168 | 避开紫色 |
| radius | 2px | 替换 0.5rem |
| sidebar_width | 15.5rem | 需要改内联宽度 |
| sidebar_scheme | 深墨底、浅色字 | 替换近白侧栏 |
| favicon | 不含 #FF5D5F 的新图标 | 替换上游图标 |
| mono_font | 非 IBM Plex Mono | 替换等宽字体 |

导航中文名不在本任务冻结。

## 依据

`web/src/pages/_document.tsx`、`web/src/styles/globals.css`、`web/src/styles/fonts.ts`、`web/src/components/ui/sidebar.tsx`、`web/src/components/layouts/routes.tsx`、`web/src/components/layouts/default-head/DefaultHead.tsx`、`getPageMetadata.ts`、`useLayoutMetadata.ts`、`UnauthenticatedLayout.tsx`、`AuthenticatedLayout.tsx`、`LangfuseLogo.tsx`、`LangfuseWordmark.tsx`、`LangfuseIcon.tsx`、`SignInPage.tsx`、`web/public/icon.svg`。

## 产物

`docs/quality/agents/requirements-b1/REQ-03/result.md`

## 验证

交接标题完整，产物写入 REQ-03 独占目录。没有向上游仓库写入文件。

## 风险/缺口

换颜色和标题后，追踪表格、筛选条和分组导航仍会暴露产品来源。注入样式早于 Next 样式会失效。侧栏宽度和 `html.dark` 是运行时 DOM 状态，静态 CSS 需处理优先级。

## 未完成

没有产出 CSS 实现和视觉截图，按任务限制只留方案。没有和 REQ-01 译名对齐。

## 建议下一步

主 agent 汇合后冻结视觉字段，再让实现任务写注入脚本，替换字标和 favicon、改标题、覆盖变量、修改侧栏内联宽度。验收同时记录 URL 和网络面板仍可见的 Langfuse。
