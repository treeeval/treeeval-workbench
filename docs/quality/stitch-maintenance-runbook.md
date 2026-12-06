# Stitch 交互资产维护与 Plan 1.5 设计先行运行手册

本文档规定 `tree_eval`（`treeeval-workbench`）在云端研发环境下的 **Stitch MCP 受控连接恢复、Streamable HTTP JSON-RPC 调用规范、既有 16 屏封版保护边界**，以及进入 **Plan 1.5（`/workbench/*`）** 时的「先交互稿、过去痕扫描、再编码」硬门禁。

---

## 1. 权威 Stitch 资产基线

| 资产项 | 权威标识 / 仓库路径 | 说明 |
| --- | --- | --- |
| Stitch Project 资源名 | `projects/1016090618862587923` | `projectId`: `1016090618862587923`（标题：`02-个人作品｜tree_eval 国产化AI评测工作台`） |
| Design System 资源名 | `assets/37aa066512374808890d99e6d0b83b13` | `Tree Eval Precision Workbench`（`#F5F7FA` 画布 / `#FFFFFF` 白卡 / `#1668DC` 主色 / `220px` 侧栏） |
| 清单与索引 | `docs/design/stitch/manifest.json`、`docs/design/stitch/INDEX.md` | Wave 1–4 共 16 张已验收封版画面（`01-login` 至 `15-project-settings`） |
| 本地静态产物目录 | `docs/design/stitch/screens/*.png`、`docs/design/stitch/html/*.html` | 供视觉比对与静态去痕审计使用的定稿导出物 |

> **封版保护约束**：Wave 1–4 既有 16 张画面已完成双轮精修与验收封版，除非架构侧显式下发画面修订指令，研发执行侧仅可对其执行只读查询（`get_project` / `list_screens` / `get_screen`），严禁覆盖或删除已封版画面。

---

## 2. 容器重启后免明文恢复 `STITCH_MCP_URL` 标准流程

云端沙箱容器闲置回收重启后，Shell 内存环境变量会清空。严禁将 `STITCH_MCP_URL` 写入任何本地文件、`.env`、脚本常量或终端回显日志，统一通过已登录的 GitHub CLI 从受控私有仓库实时注入当前进程内存：

```bash
# 1. 自动判定受控变量所在私有仓库（全程禁止 set -x 或 echo 变量值）
IS_PRIVATE="$(gh repo view treeeval/treeeval-workbench --json isPrivate -q .isPrivate)"
if [ "$IS_PRIVATE" = "true" ]; then
  TARGET_REPO="treeeval/treeeval-workbench"
else
  TARGET_REPO="treeeval/treeeval-design-vault"
fi

# 2. 仅加载至当前 Shell 会话内存环境变量
export STITCH_MCP_URL="$(gh variable get STITCH_MCP_URL -R "$TARGET_REPO")"
test -n "$STITCH_MCP_URL" && echo "STITCH_MCP_URL loaded in memory from $TARGET_REPO"
```

**凭据防泄漏硬规则**：
- 严禁执行 `echo "$STITCH_MCP_URL"`、`env`、`printenv` 或带 `-v` 的 `curl`（避免响应/请求头将完整受控网关地址打印进会话日志）。
- 严禁将受控网关完整域名、路径令牌、`GH_TOKEN` 或 `.cache/` 写入代码、文档、测试快照、截图或提交记录。

---

## 3. MCP Streamable HTTP JSON-RPC 协议调用规范

Stitch 远端服务采用 **MCP Streamable HTTP** 传输协议（JSON-RPC 2.0），客户端调用必须遵循以下握手与请求约定：

### 3.1 必带请求头与会话透传

1. 所有 `POST` 请求必须同时声明：
   - `Content-Type: application/json`
   - `Accept: application/json, text/event-stream`
2. **握手顺序**：
   - 第一步发送 `method: "initialize"`（携带 `protocolVersion: "2025-03-26"`、`capabilities: {}`、`clientInfo`）；
   - 检查响应头是否包含 `Mcp-Session-Id`（大小写不敏感）：若返回该 Header，后续同一会话内的 `notifications/initialized` 与所有 `tools/call` 请求头必须原样附带 `Mcp-Session-Id: <session-id>`；
   - 响应体既可能是单段 `application/json`，也可能是 `text/event-stream`（按行解析 `data: {...}` JSON 负载）。

### 3.2 核心工具调用参数契约（`tools/call`）

统一通过 JSON-RPC `{"jsonrpc": "2.0", "id": <n>, "method": "tools/call", "params": {"name": "<tool_name>", "arguments": { ... }}}` 调用以下 6 个标准工具：

1. **`get_project`（只读探活与项目元数据获取）**
   ```json
   {
     "name": "get_project",
     "arguments": {
       "name": "projects/1016090618862587923"
     }
   }
   ```
2. **`list_screens`（列出项目下全部画面摘要）**
   ```json
   {
     "name": "list_screens",
     "arguments": {
       "projectId": "1016090618862587923"
     }
   }
   ```
3. **`get_screen`（获取单张画面的详情、截图下载链接与 HTML 代码下载链接）**
   ```json
   {
     "name": "get_screen",
     "arguments": {
       "name": "projects/1016090618862587923/screens/<screenId>",
       "projectId": "1016090618862587923",
       "screenId": "<screenId>"
     }
   }
   ```
4. **`download_file`（标准导出 HTML 代码或高清 PNG 截图）**
   - 导出画面 HTML 或 PNG 资产时，**必须通过 MCP `download_file` 工具获取内容**（传入 `get_screen` 返回的文件资源标识/参数），严禁跳过 MCP 工具直接对临时 `downloadUrl` 裸跑无鉴权脚本或泄露签名地址：
   ```json
   {
     "name": "download_file",
     "arguments": {
       "name": "projects/1016090618862587923/screens/<screenId>",
       "fileType": "HTML"
     }
   }
   ```
   （导出截图时将 `fileType` 设为 `"SCREENSHOT"`，若服务端 schema 以 `get_screen` 返回字段为准，可先通过 `tools/list` 核对 `download_file` 入参键名。）
5. **`generate_screen_from_text`（Plan 1.5 新建 `/workbench/*` 交互稿）**
   - 必须固定传入同一 `projectId`（`"1016090618862587923"`），并在设计提示词或设计系统绑定中严格沿用 `assets/37aa066512374808890d99e6d0b83b13`（`#F5F7FA` 画布、`#FFFFFF` 白卡、`#1668DC` 主色、`220px` 侧栏、纯中文企业术语，严禁出现上游品牌名或外链）：
   ```json
   {
     "name": "generate_screen_from_text",
     "arguments": {
       "projectId": "1016090618862587923",
       "deviceType": "DESKTOP",
       "prompt": "遵循 Tree Eval Precision Workbench (assets/37aa066512374808890d99e6d0b83b13) 视觉规范，设计 tree_eval 评测中心下的 <页面名称> ..."
     }
   }
   ```
6. **`edit_screens`（对指定画面做局部迭代精修）**
   - 仅允许传入目标新增画面的 `selectedScreenIds`，严禁误传 Wave 1–4 已封版 `screenId`：
   ```json
   {
     "name": "edit_screens",
     "arguments": {
       "projectId": "1016090618862587923",
       "selectedScreenIds": ["<targetScreenId>"],
       "prompt": "保持 220px 侧栏与 #1668DC 主色不变，调整 ..."
     }
   }
   ```

### 3.3 生成/编辑超时防重发轮询规范（Timeout Anti-Retry Gate）

`generate_screen_from_text` 与 `edit_screens` 在云端渲染复杂企业级表格/看板时耗时通常在 `30s–180s`：
- 若单次 HTTP/JSON-RPC 调用发生客户端读取超时或网关 `504`，**严禁盲目重发 `generate_screen_from_text` / `edit_screens` 请求**（盲目重发会在项目内堆积重复残次画面）；
- 正确做法：转为每隔 **`30s`** 调用一次只读 `list_screens` 或 `get_screen` 轮询（最多轮询 **`10` 次**，总等待上限 `5 分钟`），确认目标画面状态就绪后再调用 `download_file` 落盘。

---

## 4. Plan 1.5（`/workbench/*`）交互稿先行硬门禁

在启动任何新增 `/workbench/*` 页面（如评测任务编排、国内模型对比工作流、结构化评测报告页）或对现有界面做结构性交互变更前，必须严格按以下 5 步闭环推进，**未通过门禁前禁止直接手写前端业务页面代码**：

1. **同源生成/更新交互稿**：在 `projects/1016090618862587923` 与设计系统 `assets/37aa066512374808890d99e6d0b83b13` 下调用 `generate_screen_from_text` / `edit_screens` 完成桌面端（`1440×900`）交互设计并逐图肉眼走查布局、字号层级与列宽对齐。
2. **双格式归档落盘**：先调 `get_screen` 核对画面元数据，再通过 `download_file` 工具导出高清预览图至 `docs/design/stitch/screens/<id>.png`、结构参考代码至 `docs/design/stitch/html/<id>.html`。
3. **更新权威台账**：在 `docs/design/stitch/manifest.json` 追加新画面的 `id`、`screenId`、`title`、`wave`、`pngPath`、`htmlPath` 与 `status: "exported"`，并在 `docs/design/stitch/INDEX.md` 登记验收说明。
4. **HTML 静态去痕清零门禁（必跑）**：对 `docs/design/stitch/html/` 执行静态扫描，确认以下 6 类敏感词条命中数全部为 `0`：
   ```bash
   ! grep -rnEi 'langfuse|youtube|cal\.com|github\.com/langfuse|Configure Tracing|v4\.79\.0' docs/design/stitch/html/
   ```
5. **按稿编码与实机回归**：静态扫描清零后，再在 `apps/gateway/` 下实现 `/workbench/*` 路由与前端界面，并通过 Playwright 实机截图与既有门禁对齐验收。
