# 云端 Agent 容器内研发与免 Docker 全栈运行手册

本文档面向所有接手 `tree_eval`（`treeeval-workbench`）的云端智能体（Cloud Agent，如 AI Studio、Codex Cloud、Claude Code Cloud、Cursor Background Agent、Codespaces 等），解决**当 Agent 自身的操作环境已经是一个 Docker 容器时**如何拉起全栈、运行门禁测试与安全同步远端的工程问题，并记录当前云端实例的实测基线。

---

## 1. 为什么云端 Agent 容器不能直接照搬宿主机命令？

绝大多数云端 Agent 沙箱本身就是运行在宿主机或 gVisor/K8s 上的容器，常见以下四类环境约束：

1. **缺少 `dockerd`（不支持 Docker-in-Docker）**：直接执行 `./scripts/up.sh` 会因 `docker: command not found` 或无法连接 `/var/run/docker.sock` 失败。
2. **OverlayFS 文件系统限制**：部分沙箱容器在联合文件系统上直接运行 `apt-get install postgresql` 时，会因 `/var/log/apt/eipp.log.xz` 等白名单节点权限限制触发 `dpkg` 报错。
3. **默认端口被平台控制面占用**：许多云端工作台默认占用 `:3000`（前端预览）、`:8000`（控制面 API）或 `:8080`（Nginx 入口），若直接以默认 `:3000` 启动 `langfuse-web` 会产生端口冲突。
4. **闲置自动休眠回收**：云端容器在长时间无交互后会回收重建，工作区目录（仓库代码）通常会持久化，但 `/opt`、`/usr/local/bin`、`~/.config/gh` 与后台常驻进程会被清空。

---

## 2. 云端 Agent 容器环境三档应对方案（按权限自检）

接手环境后，先用以下命令执行 3 秒自检，再按对应场景执行：

```bash
id -u
command -v docker && docker info >/dev/null 2>&1 && echo "MODE_A_DOCKER" || true
chroot / /bin/true >/dev/null 2>&1 && echo "MODE_B_CHROOT" || echo "MODE_C_RESTRICTED"
free -h && nproc
```

### 场景 A：容器内可用 `docker compose`（特权 DinD 或透传 `docker.sock`）

- **标准启动**：
  ```bash
  ./scripts/up.sh --reset
  node scripts/seed-lingxiaomo.mjs
  ```
- **必防坑点（尤其是透传宿主机 `docker.sock` 的 DooD 环境）**：
  1. **严守工程红线 2**：所有命令必须带 `-p zhiwei -f deploy/docker-compose.yml`，严禁触碰宿主机上可能共存的 `langfuse` 容器。
  2. **网络寻址差异**：在 DooD 模式下，新拉起的 `zhiwei-gateway` 与当前 Agent 容器是“兄弟容器”而非父子关系，Agent 容器内的 `127.0.0.1:4180` 未必可达；若遇连接拒绝，需通过 `docker inspect` 查看网关容器 IP 或将当前容器加入 `zhiwei_default` 网络，或直接改用下方**场景 B** 在当前容器本机回环拉起。
  3. **绑定挂载路径**：DooD 模式下 `docker-compose.yml` 中的相对路径会按宿主机路径解析导致挂载为空；此时优先改用**场景 B**。

### 场景 B：无 `docker`，但具备 `root` + `chroot` + `mount` 能力（最常见云端沙箱，推荐方案）

> **核心思路（路线 B：官方 OCI 镜像解包 + `chroot` 原生运行）**  
> 不依赖 `dockerd`，不走 `apt/dpkg`，也不拉取 Langfuse 源码做耗时耗内存的 Next.js 编译（省去约 10 分钟构建与 8～10 GiB 内存峰值），而是使用单文件二进制 `crane` 直接拉取并解包 `deploy/docker-compose.yml` 同款官方镜像至仓库外的 `/opt/zhiwei-runtime/rootfs/*`，挂载 `/proc` 与 `/dev` 后通过 `chroot --userspec` 按各镜像非特权 UID 原生启动进程。**100% 满足「上游零侵入」红线，且双项目全栈常驻内存仅约 2.7 GiB。**

- **一键冷启动并灌入双演示项目**：
  ```bash
  ./scripts/up-container.sh --reset --seed-all
  ```
- **日常状态巡检 / 恢复启动 / 停止服务**：
  ```bash
  ./scripts/up-container.sh --status   # 检查 7 个组件端口与健康状态
  ./scripts/up-container.sh            # 容器重启后保留数据快速拉起
  ./scripts/up-container.sh --down     # 停止全部后台进程
  ```
- **进程与回环端口映射表**（完全避开云端平台常用的 `3000` / `8000` / `8080`）：

  | 组件 | 镜像来源（`linux/amd64`） | 运行身份 | 监听地址与端口 | 健康检查端点 |
  | --- | --- | --- | --- | --- |
  | Redis | `redis:7-alpine` | `chroot` | `127.0.0.1:16379` | `redis-cli -p 16379 -a myredissecret ping` |
  | Postgres | `postgres:17-alpine` | `70:70` | `127.0.0.1:15432` | `pg_isready -h 127.0.0.1 -p 15432` |
  | MinIO | `cgr.dev/chainguard/minio` | `chroot` | `127.0.0.1:19090` / `19091` | `GET /minio/health/live` |
  | ClickHouse | `clickhouse/clickhouse-server:26.3.62.3` | `101:101` | `127.0.0.1:18123` / `19000` | `GET /ping` |
  | `langfuse-web` | `docker.langfuse.com/langfuse/langfuse:4.79.0` | `1001:1001` | `127.0.0.1:13000` | `GET /api/public/health` |
  | `langfuse-worker` | `docker.langfuse.com/langfuse/langfuse-worker:4.79.0` | `1001:1001` | `127.0.0.1:13030` | `GET /api/health` |
  | `zhiwei-gateway` | 本仓库 `apps/gateway/src/server.js` | 宿主 Node 20+ | `0.0.0.0:4180` | `GET /brand/health` |

- **网关热重载（修改 `apps/gateway/` 词典、CSS/JS 或 `/workbench/*` 后）**：
  ```bash
  pkill -f "apps/gateway/src/server.js" || true
  ./scripts/up-container.sh
  ```

### 场景 C：受限非 `root` 容器（既无 `docker`，也无 `chroot` 权限）

当沙箱以普通用户（如 `uid=1000`）运行且禁用了 `CAP_SYS_CHROOT` 时，按以下两层策略推进：

1. **轻量契约研发与回归（覆盖网关、BFF、词典、前端注入与 `/workbench/*` 逻辑）**：
   - `apps/gateway` 为纯 Node.js 20+ 原生 ESM，零外部运行时依赖，直接执行：
     ```bash
     cd apps/gateway && npm test
     ```
   - 新增 `/workbench/*` 路由或前端增强时，可在 `apps/gateway/test/` 中复用集成测试里的本地 Mock Upstream Server 完成 HTML 注入、Cookie/鉴权透传与 DOM 行为验证，无需拉起重量级存储。
2. **确需全栈真库联调时的用户态替代路径**：
   - 在 `$HOME/.local/` 下放置用户态单文件二进制启动 ClickHouse（官方 `curl https://clickhouse.com/ | sh`）、MinIO 与 Redis；Postgres 可使用便携二进制或外部测试库连接串。
   - 应用层若无法直接运行 RHEL UBI 预编译层（因宿主 OpenSSL/Prisma 引擎路径差异），可通过 `gh repo clone langfuse/langfuse /tmp/langfuse -- -b release/4.79.0` 拉取同版本源码，配合 Node 24 + `pnpm 12.16.1` 执行 `dx:skip-infra`（注意：Next.js 源码构建需确保容器可用内存 **≥ 10 GiB**，且严禁修改源码或将其提交进本仓库）。

---

## 3. 云端 Agent 通用协作规范

1. **GitHub CLI 免落盘鉴权**：
   - 若环境未预装 `gh`，直接从 `cli/cli` 官方 Release 下载 `linux_amd64` 二进制安装至 `/usr/local/bin/gh` 或 `~/.local/bin/gh`。
   - 登录必须通过标准输入管道传入：`printf '%s\n' "$GH_TOKEN" | gh auth login --with-token && gh auth setup-git`，**严禁将任何 Token、私钥或 `.cache` 凭据写入仓库工作树**。
2. **文件夹上传导致 `.git` 缺失时的无损恢复**：
   - 若通过 Web 工作台上传目录导致缺少 `.git`，切勿重新初始化空仓库覆盖历史，应执行：
     ```bash
     git clone --bare https://github.com/treeeval/treeeval-workbench.git /tmp/zw-git
     mv /tmp/zw-git /path/to/treeeval-workbench/.git
     git -C /path/to/treeeval-workbench config --bool core.bare false
     git -C /path/to/treeeval-workbench config remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*"
     git -C /path/to/treeeval-workbench fetch origin
     git -C /path/to/treeeval-workbench reset --mixed origin/main
     git -C /path/to/treeeval-workbench branch --set-upstream-to=origin/main main
     ```
3. **沙箱休眠重置后的恢复步骤**：
   - 若发现 `gh` 或 `:4180` 不可达，说明容器曾因闲置被平台回收重建：先重装/登录 `gh`，再执行 `./scripts/up-container.sh --reset --seed-all`（约 60 秒即可完整恢复）。
4. **容器内无 GPU 下的浏览器验收**：
   - 云端容器内的 Chromium 运行于无头 CPU 渲染模式，执行截图与自动化验收后务必关闭浏览器实例，避免后台残留 Chromium 进程长期占用 CPU 与内存。

---

## 4. 当前云端 Agent 环境实测现状快照（2026-12-03）

| 维度 | 当前实测状态 |
| --- | --- |
| **宿主环境规格** | Google AI Studio Build 容器（Debian GNU/Linux 12 Bookworm `x86_64`），`uid=0(root)`，具备 `chroot` 与 `/proc`、`/dev` 挂载能力，**无 `dockerd`** |
| **计算与存储配额** | **4 vCPU** / **12 GiB RAM** / **189 GB 磁盘**（当前全栈 7 服务常驻后仅占用约 **2.7 GiB**，空闲可用内存约 **5.8 GiB+**） |
| **工具链状态** | Node.js `v22.23.5`、预装全局 `playwright-cli` + Headless Chromium、`gh v2.106.0`（已配置 受控 HTTPS Git 凭据）、`/opt/zhiwei-runtime/bin/crane v0.20.3` |
| **仓库与分支状态** | 已挂载并对齐远端 `treeeval/treeeval-workbench`（`main` 分支），工作区干净无敏感文件残留 |
| **全栈运行状态** | 已通过**场景 B（`scripts/up-container.sh` 同源机制）**完整拉起 7 个常驻进程：`redis(:16379)`、`postgres(:15432)`、`minio(:19090)`、`clickhouse(:18123/:19000)`、`langfuse-web 4.79.0(:13000)`、`langfuse-worker 4.79.0(:13030)`、`zhiwei-gateway(:4180)`，`/brand/health` 返回 `200 OK`（上游延迟 ~7ms） |
| **数据与测试门禁** | 1) `apps/gateway` 单元与集成测试 **22 / 22 全部通过**；<br>2) `seed-demo.mjs` 灌入并通过强校验（`tree_eval-demo`：48 traces / 116 observations / 36 sessions / 4 experiments / 38 scores）；<br>3) `seed-lingxiaomo.mjs` 灌入并通过强校验（`云写作·灵小墨Agent评测`：50 traces / 136 observations / 40 sessions / 55 scores / 4 experiments / 3 datasets / 3 prompts / 2 queues）；<br>4) Headless Chromium 实机完成 `demo@zhiwei.local` 登录及双项目「总览看板」截图验收，页面标题、中文导航与图表渲染全部正常 |
| **待命下一步** | 环境已处于随时可编码与真机联调状态，可直接承接 `AGENTS.md` 第 5.2 节的 4 项细节 Backlog 收口，或启动 **Plan 1.5（`/workbench/*` 国内特色评测编排与评测报告模块）** 研发 |
