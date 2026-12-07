# REQ-02 部署盘点

## 结论

官方 `docker-compose.yml` 可用默认值启动整套 Langfuse，但 web、worker、ai-gateway 默认标签都是浮动的 `4`，不是源码版本 `4.79.0`。中文品牌应作为独立网关置于浏览器和 `langfuse-web:3000` 之间，宿主入口建议 `http://localhost:4180`。`NEXTAUTH_URL` 要改为 `http://localhost:4180`，上游 web 不对外发布或仅绑定 `127.0.0.1:13000` 调试。不要修改镜像命令、数据库 schema、API 路径或 SDK。本轮没有连接 Docker、拉镜像或执行 `docker compose up`。

## 我的理解

知微观测需要包装现成 Langfuse 容器，不重建 Langfuse。新增网关和 Compose 编排，上游只读参照。浏览器访问品牌入口，追踪写入、登录、数据库和对象存储仍由原服务承担。

## 隐含假设

- 使用官方预构建镜像，不使用 `docker-compose.build.yml` 从源码构建。
- `docker.langfuse.com/langfuse/langfuse:4.79.0` 是否存在需拉取时验证，源码包版本不能证明注册表标签存在。
- 浏览器只通过网关访问页面，SDK 以后也指向网关地址。
- 媒体上传先保留官方 MinIO 宿主端口 `9090`。
- AI Gateway 密钥留空，允许它处于未配置状态。

## 能证明的范围

已读 `/Users/bigtree/Documents/ChatGPT/langfuse/docker-compose.yml`、`docker-compose.build.yml`、`README.md`、`.env.prod.example`、`web/src/env.mjs`、`web/src/initialize.ts`、`web/Dockerfile`、`packages/shared/src/env.ts`、`web/package.json` 和根 `package.json`。两个 package 版本均为 `4.79.0`。源码提交为 `ec3df06`。

## 不能证明的范围

Docker daemon 是否就绪、镜像是否可拉取及 digest、反代后的登录/Cookie/媒体上传、资源是否足够均未验证。主 agent 记录本轮早期 daemon 不可连接，并已执行 `open -a Docker`。

## 与其他 agent 的冲突

未读到其他任务交接。若其他任务建议改 Langfuse 源码或用 `docker-compose.build.yml`，需交主 agent 按“不改技术实现”边界裁决。

## 需要冻结的字段

| 字段 | 建议值 | 说明 |
| --- | --- | --- |
| 产品名 | 知微观测 | 沿用主 agent 暂定名 |
| 浏览器入口 | `http://localhost:4180` | 品牌网关宿主端口 |
| `NEXTAUTH_URL` | `http://localhost:4180` | 必须等于浏览器 Origin |
| 上游 web | `http://langfuse-web:3000` | 仅 Compose 网络内 |
| web 调试端口 | `127.0.0.1:13000:3000` | 可选，仅调试 |
| 镜像标签 | 首先尝试 `LANGFUSE_IMAGE_TAG=4.79.0` | 拉取时验证，不静默回退到 `4` |
| MinIO 宿主端口 | `9090:9000` | 浏览器媒体入口依赖它 |
| Cookie 域 | 不设置 `NEXTAUTH_COOKIE_DOMAIN` | localhost 不需要父域 |
| 代理计数 | 第一版不依赖 `LANGFUSE_TRUSTED_PROXY_COUNT` | 只影响审计日志客户端 IP |

## 依据

### 服务、镜像、端口、依赖和健康检查

| 服务 | 镜像 | 宿主端口 | 容器端口 | 依赖 | 健康检查 |
| --- | --- | --- | --- | --- | --- |
| langfuse-worker | `docker.langfuse.com/langfuse/langfuse-worker:${LANGFUSE_IMAGE_TAG:-4}` | `127.0.0.1:3030` | 3030 | postgres、minio、redis、clickhouse healthy | 无 |
| langfuse-web | `docker.langfuse.com/langfuse/langfuse:${LANGFUSE_IMAGE_TAG:-4}` | `3000` | 3000 | 同上 | 无 |
| langfuse-ai-gateway | `docker.langfuse.com/langfuse/ai-gateway:${LANGFUSE_AI_GATEWAY_IMAGE_TAG:-${LANGFUSE_IMAGE_TAG:-4}}` | `3031` | 3031 | langfuse-web 启动 | `/health` wget |
| clickhouse | `docker.io/clickhouse/clickhouse-server:26.3.62.3` | `127.0.0.1:8123`, `127.0.0.1:9000` | 8123, 9000 | 无 | `/ping` wget |
| minio | `cgr.dev/chainguard/minio` | `9090`, `127.0.0.1:9091` | 9000, 9001 | 无 | `mc ready local` |
| redis | `docker.io/redis:7` | `127.0.0.1:6379` | 6379 | 无 | `redis-cli ping` |
| postgres | `docker.io/postgres:${POSTGRES_VERSION:-17}` | `127.0.0.1:5432` | 5432 | 无 | `pg_isready -U postgres` |

命名卷包括 `langfuse_postgres_data`、`langfuse_clickhouse_data`、`langfuse_clickhouse_logs`、`langfuse_minio_data`、`langfuse_redis_data`。web/worker 没有健康检查，AI Gateway 只等待 web 容器启动。

### 环境变量

Compose 有默认值的关键变量包括 `NEXTAUTH_URL`、`NEXTAUTH_SECRET`、`DATABASE_URL`、`SALT`、`ENCRYPTION_KEY`、`CLICKHOUSE_MIGRATION_URL`、`CLICKHOUSE_URL`、`CLICKHOUSE_USER`、`CLICKHOUSE_PASSWORD`、`REDIS_HOST`、`REDIS_PORT`、`REDIS_AUTH`、`LANGFUSE_S3_EVENT_UPLOAD_BUCKET`、`LANGFUSE_S3_EVENT_UPLOAD_ENDPOINT`、`LANGFUSE_S3_MEDIA_UPLOAD_ENDPOINT`、`LANGFUSE_S3_MEDIA_UPLOAD_INTERNAL_ENDPOINT`、`MINIO_ROOT_USER`、`MINIO_ROOT_PASSWORD`、`POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB`。生产镜像 schema 要求 `DATABASE_URL`、`NEXTAUTH_URL`、`CLICKHOUSE_URL` 为 URL，production 下 `NEXTAUTH_SECRET` 非空，`SALT` 存在，`CLICKHOUSE_USER` 和 `CLICKHOUSE_PASSWORD` 为字符串。`ENCRYPTION_KEY` 若设置必须为 64 个十六进制字符。

`LANGFUSE_INIT_*` 只在设置 `LANGFUSE_INIT_ORG_ID` 后创建组织。`LANGFUSE_INIT_USER_EMAIL` 与 `LANGFUSE_INIT_USER_PASSWORD` 必须成对设置。默认密钥是示例值，不能用于共享环境。

### 镜像标签

`LANGFUSE_IMAGE_TAG` 默认值为 `4`，同时钉住 web、worker、ai-gateway。`LANGFUSE_AI_GATEWAY_IMAGE_TAG` 可单独覆盖。源码包是 `4.79.0`，但本地文件不能证明注册表存在 `4.79.0` 标签。`docker-compose.build.yml` 会从源码构建且 ClickHouse 版本也不同，不适合作为本次包装路径。

### 网关插入

新增品牌网关服务，反代到 `langfuse-web:3000`，宿主仅发布 `4180`。原样转发 `Host`、`Origin`、`X-Forwarded-Host`、`X-Forwarded-Proto`，支持流式响应，不改写 `/api`、`/api/auth`、`/_next`。固定浏览器使用 `localhost`，避免 `127.0.0.1` 与 `localhost` 造成 Cookie 隔离。`NEXTAUTH_URL` 设为 `http://localhost:4180`。`LANGFUSE_S3_MEDIA_UPLOAD_ENDPOINT` 默认是 `http://localhost:9090`，因此 MinIO 的 `9090` 先保留。AI Gateway 用户地址是单独的 `3031`，不属于 web 子路径。

### 不能改的技术实现

不改 web/worker/ai-gateway 的镜像、入口命令和启动参数，不改 Postgres/ClickHouse schema 或迁移，不改 API 路径和 SDK，不设置需要源码构建的 `NEXT_PUBLIC_BASE_PATH` 或 `NEXT_PUBLIC_ASSET_PREFIX`。

## 产物

- `docs/quality/agents/requirements-b1/REQ-02/result.md`
- `docs/quality/agents/requirements-b1/REQ-02/evidence/sources.txt`

## 验证

已用文件读取核对服务、端口、依赖、变量和 schema，未执行容器。交接标题齐全，且实际引用了超过 10 个环境变量。

## 风险/缺口

- Redis 健康检查是未带密码的 `redis-cli ping`，而服务启用 `--requirepass`，需真实启动验证。
- 如果仍发布 web 的 `3000`，用户可绕过品牌入口直接看到 Langfuse。
- 默认密钥只适合本机演示。
- `TELEMETRY_ENABLED` 默认 `true`。
- 浮动标签 `4` 与源码 `4.79.0` 尚未证明相同。

## 未完成

未拉取镜像，未确认 daemon，未验证反代登录、Cookie、上传和流式响应，未编写本仓库 Compose 或网关代码。

## 建议下一步

主 agent 汇合后新增独立 Compose 与品牌网关，先冻结 `NEXTAUTH_URL`、web 宿主端口和 MinIO `9090`。部署批次单独记录镜像拉取结果。拉取不到 `4.79.0` 时保留 blocked，不声称已经部署源码同版。
