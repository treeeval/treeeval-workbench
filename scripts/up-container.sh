#!/usr/bin/env bash
# 免 Docker 容器内原生全栈启动脚本（供自身运行在 Docker 沙箱中的 Cloud Agent 使用）
# 原理：使用 crane 解包 deploy/docker-compose.yml 同款官方 OCI 镜像至 /opt/zhiwei-runtime，
# 通过 chroot + 非特权 UID 原生拉起 Postgres 17 / Redis 7 / ClickHouse 26.3 / MinIO /
# langfuse-web 4.79.0 / langfuse-worker 4.79.0，并在宿主机进程启动 zhiwei-gateway (:4180)。
#
# 用法：
#   ./scripts/up-container.sh                    # 启动或恢复全栈（保留已有数据）
#   ./scripts/up-container.sh --reset            # 清空运行时数据冷启动，并灌入 tree_eval-demo
#   ./scripts/up-container.sh --reset --seed-all # 冷启动并同时灌入 tree_eval-demo、灵小墨专项与 DeepSeek-Harness 评测项目
#   ./scripts/up-container.sh --seed-all         # 保持运行态并幂等补灌三套演示/评测基准项目
#   ./scripts/up-container.sh --status           # 查看全栈 7 个组件健康状态
#   ./scripts/up-container.sh --down             # 停止全部后台进程

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME_DIR="${ZHIWEI_RUNTIME_DIR:-/opt/zhiwei-runtime}"
CRANE_BIN="$RUNTIME_DIR/bin/crane"
CRANE_VER="v0.20.3"
LANGFUSE_TAG="${LANGFUSE_IMAGE_TAG:-4.79.0}"

RESET=false
SEED_ALL=false
ACTION="up"

for arg in "$@"; do
  case "$arg" in
    --reset) RESET=true ;;
    --seed-all) SEED_ALL=true ;;
    --status) ACTION="status" ;;
    --down) ACTION="down" ;;
    -h|--help)
      sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "未知参数: $arg（执行 $0 --help 查看用法）" >&2
      exit 2
      ;;
  esac
done

stop_stack() {
  echo "[up-container] 正在停止后台服务进程..."
  pkill -f "[n]ode .*/apps/gateway/src/server.js" 2>/dev/null || true
  pkill -u 1001 2>/dev/null || true
  for _ in $(seq 1 10); do
    pgrep -u 1001 >/dev/null 2>&1 || break
    sleep 1
  done
  pkill -9 -u 1001 2>/dev/null || true
  if [ -x "$RUNTIME_DIR/rootfs/postgres/usr/local/bin/pg_ctl" ] && [ -f "$RUNTIME_DIR/rootfs/postgres/var/lib/postgresql/data/postmaster.pid" ]; then
    chroot --userspec=70:70 "$RUNTIME_DIR/rootfs/postgres" /usr/local/bin/pg_ctl -D /var/lib/postgresql/data stop -m fast >/dev/null 2>&1 || true
  fi
  pkill -f "[c]lickhouse-server --config-file=/etc/clickhouse-server/config.xml" 2>/dev/null || true
  pkill -f "[m]inio server --address 127.0.0.1:19090" 2>/dev/null || true
  pkill -f "[r]edis-server 127.0.0.1:16379" 2>/dev/null || true
  for _ in $(seq 1 15); do
    pgrep -f "[c]lickhouse-server --config-file=/etc/clickhouse-server/config.xml" >/dev/null 2>&1 || break
    sleep 1
  done
  pkill -9 -f "[c]lickhouse-server --config-file=/etc/clickhouse-server/config.xml" 2>/dev/null || true
  sleep 1
}

print_status() {
  local ok=0
  echo "=== tree_eval 容器内免 Docker 运行态检查 ==="
  if [ -x "$RUNTIME_DIR/rootfs/redis/usr/local/bin/redis-cli" ] && \
     chroot "$RUNTIME_DIR/rootfs/redis" /usr/local/bin/redis-cli -h 127.0.0.1 -p 16379 -a myredissecret ping 2>/dev/null | grep -q PONG; then
    echo "  [OK] redis            127.0.0.1:16379"
  else
    echo "  [DOWN] redis          127.0.0.1:16379"; ok=1
  fi
  if [ -x "$RUNTIME_DIR/rootfs/postgres/usr/local/bin/pg_isready" ] && \
     chroot "$RUNTIME_DIR/rootfs/postgres" /usr/local/bin/pg_isready -h 127.0.0.1 -p 15432 -U postgres >/dev/null 2>&1; then
    echo "  [OK] postgres         127.0.0.1:15432"
  else
    echo "  [DOWN] postgres       127.0.0.1:15432"; ok=1
  fi
  if curl -fsS http://127.0.0.1:19090/minio/health/live >/dev/null 2>&1; then
    echo "  [OK] minio            127.0.0.1:19090"
  else
    echo "  [DOWN] minio          127.0.0.1:19090"; ok=1
  fi
  if curl -fsS http://127.0.0.1:18123/ping >/dev/null 2>&1; then
    echo "  [OK] clickhouse       127.0.0.1:18123 / 19000"
  else
    echo "  [DOWN] clickhouse     127.0.0.1:18123 / 19000"; ok=1
  fi
  if curl -fsS http://127.0.0.1:13000/api/public/health >/dev/null 2>&1; then
    echo "  [OK] langfuse-web     127.0.0.1:13000"
  else
    echo "  [DOWN] langfuse-web   127.0.0.1:13000"; ok=1
  fi
  if curl -fsS http://127.0.0.1:13030/api/health >/dev/null 2>&1; then
    echo "  [OK] langfuse-worker  127.0.0.1:13030"
  else
    echo "  [DOWN] langfuse-worker 127.0.0.1:13030"; ok=1
  fi
  if curl -fsS http://127.0.0.1:4180/brand/health >/dev/null 2>&1; then
    echo "  [OK] zhiwei-gateway   http://localhost:4180"
  else
    echo "  [DOWN] zhiwei-gateway http://localhost:4180"; ok=1
  fi
  return $ok
}

if [ "$ACTION" = "down" ]; then
  stop_stack
  echo "[up-container] 已停止全部服务。"
  exit 0
fi

if [ "$ACTION" = "status" ]; then
  print_status
  exit $?
fi

if [ "$(id -u)" -ne 0 ] || ! chroot / /bin/true >/dev/null 2>&1; then
  echo "[up-container] 错误：当前容器不具备 root 或 chroot 权限，无法执行 OCI rootfs 原生解包方案。" >&2
  echo "请查阅 docs/quality/cloud-agent-container-runbook.md 中的「场景 C：受限非 root 容器」降级方案。" >&2
  exit 1
fi

mkdir -p "$RUNTIME_DIR/bin" "$RUNTIME_DIR/logs" "$RUNTIME_DIR/rootfs"

if [ ! -x "$CRANE_BIN" ]; then
  echo "[up-container] 安装 crane ($CRANE_VER)..."
  curl -fsSL "https://github.com/google/go-containerregistry/releases/download/${CRANE_VER}/go-containerregistry_Linux_x86_64.tar.gz" \
    | tar -xz -C "$RUNTIME_DIR/bin" crane
  chmod +x "$CRANE_BIN"
fi

prepare_chroot() {
  local dir="$1"
  mkdir -p "$dir/proc" "$dir/dev" "$dir/sys" "$dir/etc" "$dir/tmp" "$dir/run"
  chmod 1777 "$dir/tmp"
  mountpoint -q "$dir/proc" || mount -t proc proc "$dir/proc"
  mountpoint -q "$dir/dev"  || mount --bind /dev "$dir/dev"
  cat /etc/resolv.conf > "$dir/etc/resolv.conf" 2>/dev/null || true
  printf '127.0.0.1 localhost\n' > "$dir/etc/hosts"
}

extract_if_missing() {
  local name="$1"
  local image="$2"
  local marker="$3"
  if [ ! -e "$RUNTIME_DIR/rootfs/$name/$marker" ]; then
    echo "[up-container] 拉取并解包镜像 $image -> $RUNTIME_DIR/rootfs/$name ..."
    mkdir -p "$RUNTIME_DIR/rootfs/$name"
    "$CRANE_BIN" export --platform linux/amd64 "$image" - | tar -C "$RUNTIME_DIR/rootfs/$name" -xf -
  fi
}

if [ "$RESET" = true ]; then
  stop_stack
  echo "[up-container] 清理持久化数据目录（保留已下载镜像 rootfs）..."
  rm -rf "$RUNTIME_DIR/rootfs/redis/data" \
         "$RUNTIME_DIR/rootfs/postgres/var/lib/postgresql/data" \
         "$RUNTIME_DIR/rootfs/minio/data" \
         "$RUNTIME_DIR/rootfs/clickhouse/var/lib/clickhouse" \
         "$RUNTIME_DIR/rootfs/clickhouse/var/log/clickhouse-server"
fi

extract_if_missing redis "docker.io/library/redis:7-alpine" "usr/local/bin/redis-server"
extract_if_missing postgres "docker.io/library/postgres:17-alpine" "usr/local/bin/postgres"
extract_if_missing minio "cgr.dev/chainguard/minio" "usr/bin/minio"
extract_if_missing clickhouse "docker.io/clickhouse/clickhouse-server:26.3.62.3" "usr/bin/clickhouse"
extract_if_missing web "docker.langfuse.com/langfuse/langfuse:${LANGFUSE_TAG}" "app/web/server.js"
extract_if_missing worker "docker.langfuse.com/langfuse/langfuse-worker:${LANGFUSE_TAG}" "app/worker/dist/index.js"

# 1. Redis
prepare_chroot "$RUNTIME_DIR/rootfs/redis"
mkdir -p "$RUNTIME_DIR/rootfs/redis/data"
if ! chroot "$RUNTIME_DIR/rootfs/redis" /usr/local/bin/redis-cli -h 127.0.0.1 -p 16379 -a myredissecret ping 2>/dev/null | grep -q PONG; then
  echo "[up-container] 启动 Redis (:16379)..."
  chroot "$RUNTIME_DIR/rootfs/redis" /usr/local/bin/redis-server \
    --bind 127.0.0.1 --port 16379 --requirepass myredissecret --maxmemory-policy noeviction \
    --dir /data --daemonize yes
fi

# 2. Postgres
prepare_chroot "$RUNTIME_DIR/rootfs/postgres"
mkdir -p "$RUNTIME_DIR/rootfs/postgres/var/lib/postgresql/data" "$RUNTIME_DIR/rootfs/postgres/run/postgresql"
chown -R 70:70 "$RUNTIME_DIR/rootfs/postgres/var/lib/postgresql" "$RUNTIME_DIR/rootfs/postgres/run/postgresql"
if [ ! -f "$RUNTIME_DIR/rootfs/postgres/var/lib/postgresql/data/PG_VERSION" ]; then
  echo "[up-container] 初始化 Postgres 17 数据目录..."
  chroot --userspec=70:70 "$RUNTIME_DIR/rootfs/postgres" /usr/local/bin/initdb -D /var/lib/postgresql/data -U postgres --auth=trust >/dev/null
fi
if ! chroot "$RUNTIME_DIR/rootfs/postgres" /usr/local/bin/pg_isready -h 127.0.0.1 -p 15432 -U postgres >/dev/null 2>&1; then
  echo "[up-container] 启动 Postgres (:15432)..."
  chroot --userspec=70:70 "$RUNTIME_DIR/rootfs/postgres" /usr/local/bin/pg_ctl -D /var/lib/postgresql/data -o "-p 15432 -h 127.0.0.1" -l /var/lib/postgresql/pg.log start >/dev/null
  chroot --userspec=70:70 "$RUNTIME_DIR/rootfs/postgres" /usr/local/bin/psql -h 127.0.0.1 -p 15432 -U postgres -c "ALTER USER postgres WITH PASSWORD 'postgres';" >/dev/null
fi

# 3. MinIO
prepare_chroot "$RUNTIME_DIR/rootfs/minio"
mkdir -p "$RUNTIME_DIR/rootfs/minio/data/langfuse"
if ! curl -fsS http://127.0.0.1:19090/minio/health/live >/dev/null 2>&1; then
  echo "[up-container] 启动 MinIO (:19090)..."
  MINIO_ROOT_USER=minio MINIO_ROOT_PASSWORD=miniosecret \
    nohup chroot "$RUNTIME_DIR/rootfs/minio" /usr/bin/minio server --address "127.0.0.1:19090" --console-address "127.0.0.1:19091" /data \
    >"$RUNTIME_DIR/logs/minio.log" 2>&1 &
  for _ in $(seq 1 20); do
    curl -fsS http://127.0.0.1:19090/minio/health/live >/dev/null 2>&1 && break
    sleep 1
  done
fi

# 4. ClickHouse
prepare_chroot "$RUNTIME_DIR/rootfs/clickhouse"
mkdir -p "$RUNTIME_DIR/rootfs/clickhouse/etc/clickhouse-server/config.d" \
         "$RUNTIME_DIR/rootfs/clickhouse/etc/clickhouse-server/users.d" \
         "$RUNTIME_DIR/rootfs/clickhouse/var/lib/clickhouse" \
         "$RUNTIME_DIR/rootfs/clickhouse/var/log/clickhouse-server"
cat > "$RUNTIME_DIR/rootfs/clickhouse/etc/clickhouse-server/config.d/zhiwei-ports.xml" <<'EOF'
<clickhouse>
  <listen_host>127.0.0.1</listen_host>
  <http_port>18123</http_port>
  <tcp_port>19000</tcp_port>
  <interserver_http_port>19009</interserver_http_port>
</clickhouse>
EOF
cat > "$RUNTIME_DIR/rootfs/clickhouse/etc/clickhouse-server/users.d/zhiwei-user.xml" <<'EOF'
<clickhouse>
  <users>
    <clickhouse>
      <password>clickhouse</password>
      <networks><ip>::/0</ip><ip>127.0.0.1</ip></networks>
      <profile>default</profile>
      <quota>default</quota>
      <access_management>1</access_management>
      <named_collection_control>1</named_collection_control>
    </clickhouse>
  </users>
</clickhouse>
EOF
chown -R 101:101 "$RUNTIME_DIR/rootfs/clickhouse/var/lib/clickhouse" \
                 "$RUNTIME_DIR/rootfs/clickhouse/var/log/clickhouse-server" \
                 "$RUNTIME_DIR/rootfs/clickhouse/etc/clickhouse-server"
if ! curl -fsS http://127.0.0.1:18123/ping >/dev/null 2>&1; then
  echo "[up-container] 启动 ClickHouse (:18123 / :19000)..."
  nohup chroot --userspec=101:101 "$RUNTIME_DIR/rootfs/clickhouse" \
    /usr/bin/clickhouse-server --config-file=/etc/clickhouse-server/config.xml \
    >"$RUNTIME_DIR/logs/clickhouse.log" 2>&1 &
  for _ in $(seq 1 30); do
    curl -fsS http://127.0.0.1:18123/ping >/dev/null 2>&1 && break
    sleep 1
  done
fi

# 5. Langfuse 共享环境变量（注意：严禁给 LANGFUSE_INIT_* 加引号）
cat > "$RUNTIME_DIR/langfuse.env" <<'EOF'
NODE_ENV=production
NEXT_TELEMETRY_DISABLED=1
DOCKER_BUILD=0
NEXT_MANUAL_SIG_HANDLE=true
HOSTNAME=127.0.0.1
NEXTAUTH_URL=http://localhost:4180
NEXTAUTH_SECRET=zhiwei-local-demo-secret
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:15432/postgres
SALT=zhiwei-local-salt
ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
TELEMETRY_ENABLED=false
LANGFUSE_ENABLE_EXPERIMENTAL_FEATURES=false
CLICKHOUSE_MIGRATION_URL=clickhouse://127.0.0.1:19000
CLICKHOUSE_URL=http://127.0.0.1:18123
CLICKHOUSE_USER=clickhouse
CLICKHOUSE_PASSWORD=clickhouse
CLICKHOUSE_CLUSTER_ENABLED=false
CLICKHOUSE_CLUSTER_NAME=default
LANGFUSE_USE_AZURE_BLOB=false
LANGFUSE_USE_OCI_NATIVE_OBJECT_STORAGE=false
LANGFUSE_S3_EVENT_UPLOAD_BUCKET=langfuse
LANGFUSE_S3_EVENT_UPLOAD_REGION=auto
LANGFUSE_S3_EVENT_UPLOAD_ACCESS_KEY_ID=minio
LANGFUSE_S3_EVENT_UPLOAD_SECRET_ACCESS_KEY=miniosecret
LANGFUSE_S3_EVENT_UPLOAD_ENDPOINT=http://127.0.0.1:19090
LANGFUSE_S3_EVENT_UPLOAD_FORCE_PATH_STYLE=true
LANGFUSE_S3_EVENT_UPLOAD_PREFIX=events/
LANGFUSE_S3_MEDIA_UPLOAD_BUCKET=langfuse
LANGFUSE_S3_MEDIA_UPLOAD_REGION=auto
LANGFUSE_S3_MEDIA_UPLOAD_ACCESS_KEY_ID=minio
LANGFUSE_S3_MEDIA_UPLOAD_SECRET_ACCESS_KEY=miniosecret
LANGFUSE_S3_MEDIA_UPLOAD_ENDPOINT=http://localhost:19090
LANGFUSE_S3_MEDIA_UPLOAD_INTERNAL_ENDPOINT=http://127.0.0.1:19090
LANGFUSE_S3_MEDIA_UPLOAD_FORCE_PATH_STYLE=true
LANGFUSE_S3_MEDIA_UPLOAD_PREFIX=media/
LANGFUSE_S3_MEDIA_UPLOAD_REQUEST_TIMEOUT_MS=30000
LANGFUSE_OBSERVATION_FIELD_OVERFLOW_ENABLED=false
LANGFUSE_OBSERVATION_FIELD_SIZE_LIMIT_BYTES=2097152
LANGFUSE_S3_BATCH_EXPORT_ENABLED=false
LANGFUSE_S3_BATCH_EXPORT_BUCKET=langfuse
LANGFUSE_S3_BATCH_EXPORT_PREFIX=exports/
LANGFUSE_S3_BATCH_EXPORT_REGION=auto
LANGFUSE_S3_BATCH_EXPORT_ENDPOINT=http://127.0.0.1:19090
LANGFUSE_S3_BATCH_EXPORT_EXTERNAL_ENDPOINT=http://localhost:19090
LANGFUSE_S3_BATCH_EXPORT_ACCESS_KEY_ID=minio
LANGFUSE_S3_BATCH_EXPORT_SECRET_ACCESS_KEY=miniosecret
LANGFUSE_S3_BATCH_EXPORT_FORCE_PATH_STYLE=true
REDIS_HOST=127.0.0.1
REDIS_PORT=16379
REDIS_AUTH=myredissecret
LANGFUSE_BULLMQ_SKIP_REDIS_VERSION_CHECK=false
REDIS_TLS_ENABLED=false
LANGFUSE_INIT_ORG_ID=zhiwei-org
LANGFUSE_INIT_ORG_NAME=tree_eval
LANGFUSE_INIT_PROJECT_ID=zhiwei-demo
LANGFUSE_INIT_PROJECT_NAME=tree_eval-demo
LANGFUSE_INIT_PROJECT_PUBLIC_KEY=pk-lf-zhiwei-demo-public
LANGFUSE_INIT_PROJECT_SECRET_KEY=sk-lf-zhiwei-demo-secret
LANGFUSE_INIT_USER_EMAIL=demo@zhiwei.local
LANGFUSE_INIT_USER_NAME=评测管理员
LANGFUSE_INIT_USER_PASSWORD=Zhiwei-demo-2026
AUTH_DISABLE_SIGNUP=true
LANGFUSE_DISABLE_SIGNUP_ONBOARDING=true
LANGFUSE_AI_GATEWAY_PUBLIC_URL=http://localhost:13031
EOF
cat >> "$RUNTIME_DIR/langfuse.env" <<EOF
LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST=${LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST:-}
LANGFUSE_LLM_CONNECTION_WHITELISTED_IPS=${LANGFUSE_LLM_CONNECTION_WHITELISTED_IPS:-}
LANGFUSE_LLM_CONNECTION_WHITELISTED_IP_SEGMENTS=${LANGFUSE_LLM_CONNECTION_WHITELISTED_IP_SEGMENTS:-}
LANGFUSE_LLM_CONNECTION_ALLOWED_HOSTS=${LANGFUSE_LLM_CONNECTION_ALLOWED_HOSTS:-}
EOF

# 6. langfuse-web (:13000)
prepare_chroot "$RUNTIME_DIR/rootfs/web"
if ! curl -fsS http://127.0.0.1:13000/api/public/health >/dev/null 2>&1; then
  echo "[up-container] 启动 langfuse-web:${LANGFUSE_TAG} (:13000，含自动迁移)..."
  (
    set -a
    . "$RUNTIME_DIR/langfuse.env"
    PORT=13000
    PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    set +a
    nohup chroot --userspec=1001:1001 "$RUNTIME_DIR/rootfs/web" \
      /bin/sh -c 'cd /app && exec ./web/entrypoint.sh node ./web/server.js --keepAliveTimeout 110000' \
      >"$RUNTIME_DIR/logs/web.log" 2>&1 &
  )
  for _ in $(seq 1 90); do
    curl -fsS http://127.0.0.1:13000/api/public/health >/dev/null 2>&1 && break
    sleep 1
  done
fi

# 7. langfuse-worker (:13030)
prepare_chroot "$RUNTIME_DIR/rootfs/worker"
if ! curl -fsS http://127.0.0.1:13030/api/health >/dev/null 2>&1; then
  echo "[up-container] 启动 langfuse-worker:${LANGFUSE_TAG} (:13030)..."
  (
    set -a
    . "$RUNTIME_DIR/langfuse.env"
    PORT=13030
    LANGFUSE_INGESTION_QUEUE_DELAY_MS=200
    LANGFUSE_INGESTION_CLICKHOUSE_WRITE_INTERVAL_MS=500
    PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    set +a
    nohup chroot --userspec=1001:1001 "$RUNTIME_DIR/rootfs/worker" \
      /bin/sh -c 'cd /app && exec ./worker/entrypoint.sh node worker/dist/index.js' \
      >"$RUNTIME_DIR/logs/worker.log" 2>&1 &
  )
  for _ in $(seq 1 45); do
    curl -fsS http://127.0.0.1:13030/api/health >/dev/null 2>&1 && break
    sleep 1
  done
fi

# 8. zhiwei-gateway (:4180)
mkdir -p "$RUNTIME_DIR/workbench-state"
if [ -n "${WORKBENCH_STATE_DIR:-}" ]; then
  mkdir -p "$WORKBENCH_STATE_DIR"
fi
if ! curl -fsS http://127.0.0.1:4180/brand/health >/dev/null 2>&1; then
  echo "[up-container] 启动 zhiwei-gateway (:4180)..."
  (
    UPSTREAM_URL=http://127.0.0.1:13000 \
    PUBLIC_ORIGIN=http://localhost:4180 \
    PORT=4180 \
    BRAND_NAME=tree_eval \
    LANGFUSE_INIT_PROJECT_ID=zhiwei-demo \
    WORKBENCH_STATE_DIR="${WORKBENCH_STATE_DIR:-$RUNTIME_DIR/workbench-state}" \
    ONBOARDING_EXAMPLES_DIR="${ONBOARDING_EXAMPLES_DIR:-$REPO_ROOT/examples/agent-onboarding}" \
    nohup node "$REPO_ROOT/apps/gateway/src/server.js" \
      >"$RUNTIME_DIR/logs/gateway.log" 2>&1 &
  )
  for _ in $(seq 1 20); do
    curl -fsS http://127.0.0.1:4180/brand/health >/dev/null 2>&1 && break
    sleep 1
  done
fi

print_status

if [ "$RESET" = true ] || [ "$SEED_ALL" = true ]; then
  echo "[up-container] 写入通用演示项目 tree_eval-demo..."
  LANGFUSE_HOST=http://localhost:4180 \
  LANGFUSE_INIT_PROJECT_PUBLIC_KEY=pk-lf-zhiwei-demo-public \
  LANGFUSE_INIT_PROJECT_SECRET_KEY=sk-lf-zhiwei-demo-secret \
  node "$REPO_ROOT/scripts/seed-demo.mjs"
fi

if [ "$SEED_ALL" = true ]; then
  echo "[up-container] 写入专项演示项目 云写作·灵小墨Agent评测..."
  LANGFUSE_HOST=http://localhost:4180 node "$REPO_ROOT/scripts/seed-lingxiaomo.mjs"
  echo "[up-container] 写入免密钥确定性评测基准项目 DeepSeek-Harness·真实Agent评测..."
  LANGFUSE_HOST=http://localhost:4180 node "$REPO_ROOT/scripts/seed-dsh-eval.mjs"
  rm -rf "$REPO_ROOT/.cache"
fi

echo "[up-container] 就绪：请访问 http://localhost:4180（账号 demo@zhiwei.local / 密码 Zhiwei-demo-2026）"
