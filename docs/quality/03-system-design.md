# 技术方案

## 结论

浏览器只访问知微网关。网关把页面和 API 转给 langfuse-web 的 3000 端口，并在 HTML 里注入品牌资源。Langfuse 镜像、命令、schema、API 和 SDK 不改。

## 依据

REQ-02 的 Compose 边界和 REQ-03 的注入点。契约版本 C-001。

## 组件

| 组件 | 责任 | 不负责 |
| --- | --- | --- |
| zhiwei-gateway | 4180 入口、HTML 注入、品牌静态文件、替换 favicon 路径 | 登录、鉴权、追踪存储 |
| langfuse-web / worker | 原有产品能力 | 中文和品牌 |
| postgres / clickhouse / redis / minio | 原有数据依赖 | 被本仓库改 schema |
| langfuse-ai-gateway | 保持上游默认，密钥为空 | 不作为 4180 的子路径 |

## 冻结契约 C-001

- 浏览器入口是 http://localhost:4180。
- 上游是容器内 http://langfuse-web:3000。
- NEXTAUTH_URL 为 http://localhost:4180。
- web 调试端口是 127.0.0.1:13000:3000。不绑定 0.0.0.0:3000。
- MinIO 保持宿主 9090。
- 转发时 Host 设为 langfuse-web:3000，并附加 X-Forwarded-Host localhost:4180 与 X-Forwarded-Proto http。
- 去掉浏览器的 Accept-Encoding，让上游返回明文 HTML。
- 仅当 Content-Type 含 text/html 时缓冲，并在 head 结束前插入样式和脚本。其他响应流式转发。
- 不改写 /api、/_next 和 JSON。
- 静态资源只挂在 /brand/。
- /icon.svg、/favicon.ico、/icon256.png、/apple-touch-icon.png 由网关直接返回本仓库图标。
- 插入 link /brand/brand.css 和 defer 的 script /brand/brand.js。
- brand.js 请求 /brand/dictionary.json。词典是扁平 JSON，键为英文原文，值为简体中文。
- 翻译只做 trim 和空白折叠后的精确匹配。
- 跳过 script、style、code、pre、textarea、input、select、contenteditable、translate=no、data-no-translate 和表格 td。
- 图片 src 或 alt 含 Langfuse 时替换为 class 是 zhiwei-mark 的「知微观测」。
- 页面语言设为 zh-CN。标题和 og:site_name 中的 Langfuse 换成知微观测。
- 脚本把 data-sidebar=sidebar 的宽度变量设为 15.5rem。
- 三个应用镜像先用标签 4.79.0。
- 演示账号成对初始化。邮箱 demo@zhiwei.local，密码 Zhiwei-demo-2026，组织「知微演示」，项目「面试演示」。只用于本机。
- TELEMETRY_ENABLED=false 只写在本仓库环境文件。
- Redis 健康检查要带上与 requirepass 相同的密码。

## 失败与回滚

- 调试端口 13000 可直连上游，用来区分皮肤故障和上游故障。
- 回滚是停止本仓库 Compose。不改上游源码目录。
- 注入失败时页面仍应显示上游内容，而不是空响应。

## 验证方式

- 本地 node 测试 HTML 注入、非 HTML 不改写、图标路径不转发。
- Compose 启动后请求 4180 登录页。
- 桌面 1280 和移动 390 各留一张截图。

## 风险/缺口

4.79.0 标签尚未证明存在。Host 改写是否影响登录，要靠真实启动证明。

## 下一步

并行实现词典、样式、网关和 Compose。
