#!/usr/bin/env bash
set -Eeuo pipefail

# 本地构建 admin-web 静态产物并发布到线上 https://api.missmeow.net/console/
# 零服务器构建负载，避免 2核2G 轻量服务器 OOM。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVER_HOST="${YANMIAO_SERVER_HOST:-api.missmeow.net}"
SERVER_USER="${YANMIAO_SERVER_USER:-root}"
SERVER_PORT="${YANMIAO_SERVER_PORT:-22}"
SERVER_PATH="${YANMIAO_SERVER_PATH:-/www/yanmiao}"
SSH_KEY_ARGS=()

if [[ -n "${YANMIAO_SSH_KEY:-}" ]]; then
  SSH_KEY_ARGS=(-i "$YANMIAO_SSH_KEY")
elif [[ -f "${HOME}/.ssh/yanmiao_deploy" ]]; then
  SSH_KEY_ARGS=(-i "${HOME}/.ssh/yanmiao_deploy")
fi

SSH_TARGET="${SERVER_USER}@${SERVER_HOST}"

printf '▸ 正在本地构建 admin-web（VITE_BASE=/console/）...\n'
VITE_BASE=/console/ npm --prefix "$ROOT_DIR/admin-web" run build

printf '▸ 正在同步静态产物到 %s:%s/admin-web/dist/ ...\n' "$SSH_TARGET" "$SERVER_PATH"
ssh -p "$SERVER_PORT" ${SSH_KEY_ARGS[@]+"${SSH_KEY_ARGS[@]}"} "$SSH_TARGET" \
  "mkdir -p '${SERVER_PATH}/admin-web/dist'"

RSYNC_SSH="ssh -p ${SERVER_PORT}"
if [[ "${#SSH_KEY_ARGS[@]}" -gt 0 ]]; then
  RSYNC_SSH+=" -i ${SSH_KEY_ARGS[1]}"
fi

rsync -az --delete -e "$RSYNC_SSH" \
  "$ROOT_DIR/admin-web/dist/" \
  "$SSH_TARGET:${SERVER_PATH}/admin-web/dist/"

printf '▸ 正在检查并更新线上 Nginx /console/ 路由配置...\n'
scp -P "$SERVER_PORT" ${SSH_KEY_ARGS[@]+"${SSH_KEY_ARGS[@]}"} \
  "$ROOT_DIR/deploy/nginx.conf" \
  "$SSH_TARGET:/tmp/yanmiao-nginx.conf"

ssh -p "$SERVER_PORT" ${SSH_KEY_ARGS[@]+"${SSH_KEY_ARGS[@]}"} "$SSH_TARGET" bash -s <<'REMOTE_NGINX'
set -Eeuo pipefail
TARGET_CONF=""
for p in /etc/nginx/conf.d/yanmiao.conf /etc/nginx/sites-enabled/yanmiao.conf /etc/nginx/sites-available/yanmiao.conf; do
  if [[ -f "$p" ]]; then
    TARGET_CONF="$p"
    break
  fi
done
if [[ -z "$TARGET_CONF" ]]; then
  TARGET_CONF="/etc/nginx/conf.d/yanmiao.conf"
fi

# 仅在未配置 /console/ 路由时安全注入，避免覆盖线上已自定义证书路径
if ! grep -q "location \^~ /console/" "$TARGET_CONF" 2>/dev/null; then
  cp "$TARGET_CONF" "${TARGET_CONF}.bak.$(date +%Y%m%d%H%M%S)" 2>/dev/null || true
  python3 - "$TARGET_CONF" <<'PY'
import sys
path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

snippet = """
    # 言喵后台管理平台静态 SPA
    location = /console {
        return 301 /console/;
    }

    location ^~ /console/ {
        alias /www/yanmiao/admin-web/dist/;
        index index.html;
        try_files $uri $uri/ /console/index.html;
    }
"""

marker = "    location / {"
if marker in content:
    content = content.replace(marker, snippet + "\n" + marker, 1)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
else:
    raise SystemExit("未在现有 Nginx 配置中找到 location / { 注入点")
PY
fi

rm -f /tmp/yanmiao-nginx.conf
nginx -t
nginx -s reload
REMOTE_NGINX

printf '▸ 正在校验线上访问地址...\n'
curl -fsS --max-time 10 "https://api.missmeow.net/console/" | grep -q "言喵控制台"
printf '✅ 言喵后台管理平台已上线：https://api.missmeow.net/console/\n'
