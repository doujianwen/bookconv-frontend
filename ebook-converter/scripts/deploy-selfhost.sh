#!/usr/bin/env bash
# BookConv 自托管部署 —— 在服务器上执行（root）
#
# 设计原则：先验证、再切换、失败必回滚。
# 历史事故：2026-12-02 手工部署漏拷 .next/static，全站 CSS/JS 404 而 HTML 仍 200，
# 所有页面级健康检查全绿。因此本脚本把「包内必须含 .next/static」和
# 「部署后逐个校验 HTML 引用的静态资源」设为硬门禁。
#
# 用法：
#   sudo bash deploy-selfhost.sh /tmp/bookconv-standalone-xxx.tar.gz
#   sudo bash deploy-selfhost.sh --rollback        # 手动回滚到最近一次 prev
#   sudo bash deploy-selfhost.sh --list            # 查看历史版本
#
# 退出码：0 成功；1 失败并已回滚；2 失败且回滚异常（需人工介入）；4 参数/包不合法

set -uo pipefail

APP_ROOT=/opt/bookconv-web
SERVICE=bookconv-web
PORT=3000
NODE=/opt/node22/bin/node
KEEP_PREV=3
LOG=/var/log/bookconv-deploy.log
TS=$(date +%Y%m%d-%H%M%S)

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }
die() { log "FAIL: $*"; exit "${2:-1}"; }

CHECK_ONLY=0
case "${1:-}" in
  --check-only)
    CHECK_ONLY=1; shift ;;
esac
if [ "$CHECK_ONLY" = "1" ]; then LOG=/tmp/bookconv-deploy-check.log; fi
[ "$CHECK_ONLY" = "1" ] || [ "$(id -u)" = "0" ] || die "必须以 root 执行（sudo bash $0 ...）" 4

case "${1:-}" in
  --list)
    ls -dt /opt/bookconv-web.prev-* 2>/dev/null || echo "（无历史版本）"
    exit 0 ;;
  --rollback)
    PREV=$(ls -dt /opt/bookconv-web.prev-* 2>/dev/null | head -1)
    [ -n "${PREV:-}" ] || die "没有可回滚的版本" 4
    log "回滚到 $PREV"
    systemctl stop "$SERVICE"
    mv "$APP_ROOT" "/opt/bookconv-web.failed-$TS"
    mv "$PREV" "$APP_ROOT"
    systemctl start "$SERVICE"
    sleep 3
    if curl -s -o /dev/null -w '%{http_code}' -m 5 "http://127.0.0.1:$PORT/" | grep -q '^200$'; then
      log "回滚完成，服务已恢复"
      exit 0
    fi
    log "回滚后服务仍不可用，需人工介入"
    exit 2 ;;
esac

ARTIFACT="${1:-}"
[ -n "$ARTIFACT" ] || die "用法: sudo bash $0 <artifact.tar.gz>" 4
[ -f "$ARTIFACT" ] || die "包不存在: $ARTIFACT" 4

if [ "$CHECK_ONLY" = "1" ]; then
  STAGING=$(mktemp -d /tmp/bookconv-check.XXXXXX) || die "无法创建临时目录" 4
  BACKUP=""
else
  STAGING="/opt/bookconv-web.staging-$TS"
  BACKUP="/opt/bookconv-web.prev-$TS"
fi

log "===== 部署开始 artifact=$(basename "$ARTIFACT") sha256=$(sha256sum "$ARTIFACT" | cut -c1-16)..."

# ---------- 1. 包内容校验（解压前，最廉价）----------
log "== 1/7 校验包内容 =="
LIST=$(tar tzf "$ARTIFACT" 2>/dev/null) || die "包无法读取（损坏或非 tar.gz）" 4
grep -qE '(^|/)server\.js$' <<<"$LIST"        || die "包内缺 server.js" 4
grep -qE '(^|/)package\.json$' <<<"$LIST"     || die "包内缺 package.json" 4
grep -qE '(^|/)\.next/BUILD_ID$' <<<"$LIST"   || die "包内缺 .next/BUILD_ID" 4
grep -qE '(^|/)\.next/static/' <<<"$LIST"     || die "包内缺 .next/static —— 正是 12-02 事故形态，拒绝部署" 4
grep -qE '(^|/)public/' <<<"$LIST"            || die "包内缺 public" 4
grep -qE '(^|/)scripts/verify-selfhost-static\.mjs$' <<<"$LIST" || die "包内缺在线校验脚本" 4
if grep -qE '(^|/)\.env(\..*)?$' <<<"$LIST"; then
  die "包内混入 .env 文件，拒绝部署（生产密钥只允许来自服务器本地）" 4
fi

# ---------- 2. 解压到独立 staging ----------
log "== 2/7 解压到 $STAGING =="
rm -rf "$STAGING"
mkdir -p "$STAGING" || die "无法创建 staging 目录"
tar xzf "$ARTIFACT" -C "$STAGING" || { rm -rf "$STAGING"; die "解压失败"; }

# ---------- 3. staging 产物断言（不碰生产）----------
log "== 3/7 staging 产物断言 =="
[ -s "$STAGING/server.js" ] || { rm -rf "$STAGING"; die "server.js 为空"; }
[ -s "$STAGING/.next/BUILD_ID" ] || { rm -rf "$STAGING"; die "BUILD_ID 为空"; }
[ -d "$STAGING/.next/static" ] || { rm -rf "$STAGING"; die "缺 .next/static"; }
[ -d "$STAGING/node_modules" ] || { rm -rf "$STAGING"; die "缺 node_modules"; }
STATIC_N=$(find "$STAGING/.next/static" -type f | wc -l | tr -d ' ')
CSS_N=$(find "$STAGING/.next/static" -name '*.css' -type f | wc -l | tr -d ' ')
BUILD_ID=$(cat "$STAGING/.next/BUILD_ID")
log "   BUILD_ID=$BUILD_ID static_files=$STATIC_N css=$CSS_N"
[ "$STATIC_N" -ge 20 ] || { rm -rf "$STAGING"; die "static 文件数异常($STATIC_N)"; }
[ "$CSS_N" -ge 1 ] || { rm -rf "$STAGING"; die "无 CSS 产物"; }

if [ "$CHECK_ONLY" = "1" ]; then
  rm -rf "$STAGING"
  log "CHECK-ONLY PASS: BUILD_ID=$BUILD_ID static=$STATIC_N css=$CSS_N（未触碰生产）"
  exit 0
fi

# ---------- 4. 继承生产配置与数据 ----------
log "== 4/7 继承 .env.production 与 data =="
[ -f "$APP_ROOT/.env.production" ] || { rm -rf "$STAGING"; die "生产 .env.production 不存在，拒绝部署"; }
cp -a "$APP_ROOT/.env.production" "$STAGING/.env.production" || { rm -rf "$STAGING"; die "复制 .env.production 失败"; }
chmod 600 "$STAGING/.env.production"
if [ -d "$APP_ROOT/data" ]; then
  cp -a "$APP_ROOT/data" "$STAGING/data" 2>/dev/null || log "   警告：data 复制失败（订单已外置到 BOOKCONV_DATA_DIR，通常无影响）"
fi

# systemd 的 ProtectSystem=strict + ReadWritePaths 要求路径「必须存在」，
# 否则命名空间挂载失败 → status=226/NAMESPACE，服务反复重启（2026-12-03 实测）。
# 构建产物不含 .next/cache，必须在此预创建；动态读取配置以适配未来新增路径。
RWP=$(systemctl show -p ReadWritePaths --value "$SERVICE" 2>/dev/null || true)
for p in $RWP; do
  case "$p" in
    "$APP_ROOT"/*)
      rel="${p#"$APP_ROOT"}"
      mkdir -p "$STAGING$rel" || { rm -rf "$STAGING"; die "无法预创建可写路径 $rel"; }
      log "   预创建可写路径 $rel"
      ;;
  esac
done
mkdir -p "$STAGING/.next/cache" "$STAGING/data"
chown -R bookconv-web:bookconv-web "$STAGING"

# ---------- 5. 切换（失败即回滚）----------
log "== 5/7 切换 =="
rollback() {
  log "!! 触发回滚"
  systemctl stop "$SERVICE" 2>/dev/null
  if [ -d "$APP_ROOT" ]; then
    mv "$APP_ROOT" "/opt/bookconv-web.failed-$TS" 2>/dev/null
  fi
  if [ -d "$BACKUP" ]; then
    mv "$BACKUP" "$APP_ROOT" || { log "!! 回滚 mv 失败，需人工介入"; exit 2; }
  else
    log "!! 无备份目录可回滚，需人工介入"; exit 2
  fi
  systemctl start "$SERVICE"
  sleep 4
  if curl -s -o /dev/null -w '%{http_code}' -m 5 "http://127.0.0.1:$PORT/" | grep -q '^200$'; then
    log "已回滚，旧版本服务已恢复"
  else
    log "!! 回滚后仍不可用，需人工介入"; exit 2
  fi
  exit 1
}

systemctl stop "$SERVICE" || { log "停服失败"; exit 1; }
mv "$APP_ROOT" "$BACKUP" || { log "备份 mv 失败，恢复服务"; systemctl start "$SERVICE"; exit 1; }
mv "$STAGING" "$APP_ROOT" || { log "切换 mv 失败"; mv "$BACKUP" "$APP_ROOT"; systemctl start "$SERVICE"; exit 1; }
systemctl start "$SERVICE" || rollback

# ---------- 6. 就绪等待 ----------
log "== 6/7 等待就绪 =="
READY=0
for _ in $(seq 1 30); do
  sleep 1
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 3 "http://127.0.0.1:$PORT/" 2>/dev/null || echo 000)
  if [ "$CODE" = "200" ]; then READY=1; log "   ready"; break; fi
done
[ "$READY" = "1" ] || { log "未在 30s 内就绪"; rollback; }

# ---------- 7. 静态资源完整性（核心门禁）----------
log "== 7/7 静态资源完整性 =="
if ! "$NODE" "$APP_ROOT/scripts/verify-selfhost-static.mjs" --base "http://127.0.0.1:$PORT" >>"$LOG" 2>&1; then
  log "静态资源校验未通过 —— 回滚"
  rollback
fi
log "   静态资源校验通过"

# ---------- 收尾 ----------
log "PASS: 部署完成 BUILD_ID=$BUILD_ID"
systemctl is-active --quiet "$SERVICE" && log "   服务: active" || log "!! 服务状态异常"
ls -dt /opt/bookconv-web.prev-* 2>/dev/null | tail -n +$((KEEP_PREV + 1)) | xargs -r rm -rf
ls -dt /opt/bookconv-web.failed-* 2>/dev/null | tail -n +2 | xargs -r rm -rf
log "===== 部署结束 ====="
exit 0
