#!/usr/bin/env bash
# 源文件：deploy/runner/run-deploy.sh
# 安装：install -m 0755 deploy/runner/run-deploy.sh /homory/Environment/_/.Homory.Deploy
set -euo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin

if [ "$(id -u)" -ne 0 ]; then
  echo "run-deploy.sh 必须以 root 执行" >&2
  exit 1
fi

# 发布参数与全局信息由 /homory/Environment/_/.Homory.Environment 提供，与 config/deploy.ts 的常量一一对应
if [ -f /homory/Environment/_/.Homory.Environment ]; then
  set -a
  . /homory/Environment/_/.Homory.Environment
  set +a
fi

REV=${1:?usage: run-deploy.sh <commit>}
GIT_DIR=${GIT_DIR:-/opt/git/Homory.git}
WORK=${WORK:-/homory/Codebase/Homory}
ROOT=${SITE_ROOT:-/homory/Application/Homory}
ASSET_ROOT=${ASSET_ROOT:-/homory/Application/Homory.Asset}
ASSET_HISTORY_ROOT=${ASSET_HISTORY_ROOT:-/homory/Environment/_/.Homory.Asset}
KEEP=${SITE_VERSION_KEEP:-3}
CADDY_DIR=${CADDY_DIR:-/etc/caddy}
LOG=/var/log/homory/deploy.log
TS=$(date -u +%Y%m%dT%H%M%SZ)
export SITE_ROOT="$ROOT" ASSET_ROOT ASSET_HISTORY_ROOT SITE_VERSION_KEEP="$KEEP"

mkdir -p "$(dirname "$LOG")"
log() { printf '%s [%s] %s\n' "$(date -Is)" "$REV" "$*" | tee -a "$LOG"; }

# 并发推送串行化：同一时刻只允许一次部署
exec 9>/var/lock/homory-deploy.lock
flock 9

log "start"

# 1) 检出到工作区，不触碰生产目录；构建失败不影响线上
mkdir -p "$WORK"
git --git-dir="$GIT_DIR" --work-tree="$WORK" checkout -f "$REV"
git --git-dir="$GIT_DIR" --work-tree="$WORK" clean -fd
cd "$WORK"

# 2) 依赖与门禁：与 pnpm run ci 同一条命令链
pnpm install --frozen-lockfile
pnpm run ci

# 3) 资源先行：哈希文件、_astro、历史快照与 manifest/asset.json 发布到 $ASSET_ROOT / $ASSET_HISTORY_ROOT
node web/script/cdn-publish.mjs

# 4) 边缘配置：只同步仓库管理的 Caddy 文件，避免删除 /etc/caddy 下的服务器自有文件
install -d "$CADDY_DIR/snippet"
install -m 0644 "$WORK/caddy/Caddyfile" "$CADDY_DIR/Caddyfile"
install -m 0644 "$WORK"/caddy/snippet/*.caddy "$CADDY_DIR/snippet/"
caddy validate --config "$CADDY_DIR/Caddyfile"
log "caddy synced and validated"

# 5) 页面：先写版本目录，再原子替换 current（rename 语义，无空窗）
declare -A PREV_CURRENT=()
for site in www api app cdn; do
  PREV_CURRENT["$site"]="$(readlink "$ROOT/$site/current" 2>/dev/null || true)"
  version="$site.$TS"
  install -d "$ROOT/$site/$version"
  rsync -a --delete "build/$site/" "$ROOT/$site/$version"/
  ln -sfn "$version" "$ROOT/$site/current.new"
  mv -T "$ROOT/$site/current.new" "$ROOT/$site/current"
  log "site $site -> $version"
done

restore_previous_sites() {
  for site in www api app cdn; do
    local prev="${PREV_CURRENT[$site]:-}"
    if [ -n "$prev" ]; then
      ln -sfn "$prev" "$ROOT/$site/current.new"
      mv -T "$ROOT/$site/current.new" "$ROOT/$site/current"
    fi
  done
}

# 6) 边缘重载：四站切换完成后生效；失败时回滚 current 指针
trap restore_previous_sites ERR
systemctl reload caddy
trap - ERR
log "caddy reloaded"

# 7) 回收：资源保护当前 manifest 与保留的历史快照（含 _astro 引用）；站点版本保留最近 KEEP 个，且永不删除 current 指向
node shared/asset/script/prune-asset.mjs --apply
for site in cdn www app api; do
  active=$(readlink -f "$ROOT/$site/current" || true)
  ls -1dt "$ROOT/$site/"*.* 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r dir; do
    if [ "$(readlink -f "$dir")" = "$active" ]; then
      continue
    fi
    rm -rf "$dir"
  done
done

log "done"
