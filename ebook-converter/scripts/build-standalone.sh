#!/usr/bin/env bash
# 本地构建 standalone 部署包 —— BookConv 自托管（香港 43.129.176.38）
#
# 为什么存在：2026-12-02 21:16 的部署手工打包时漏了 .next/static，
# 全站 CSS/JS 404。本脚本把「补齐 static / public / messages」固化为
# 必经步骤，并在打包前做产物断言，避免同类事故再次靠"记得"。
#
# 用法：
#   bash scripts/build-standalone.sh                # 版本号=当前时间戳
#   bash scripts/build-standalone.sh v20261203      # 自定义版本号
#
# 产出：dist/bookconv-standalone-<version>.tar.gz
#
# 退出码：0 成功；1 构建或断言失败

set -euo pipefail

cd "$(dirname "$0")/.."

SKIP_BUILD=0
if [ "${1:-}" = "--skip-build" ]; then SKIP_BUILD=1; shift; fi
VERSION="${1:-$(date +%Y%m%d-%H%M%S)}"
OUT_DIR="dist"
ARTIFACT="$OUT_DIR/bookconv-standalone-$VERSION.tar.gz"

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

log "== 1/6 构建（standalone）=="
if [ "$SKIP_BUILD" = "1" ]; then
  log "   --skip-build：复用现有构建产物"
else
  # CODEBUDDY_SAFE_DELETE_ENABLED=0：不设会静默挂起（见项目踩坑记录）
  CODEBUDDY_SAFE_DELETE_ENABLED=0 BUILD_STANDALONE=1 npm run build || die "构建失败"
fi

# Next 以 outputFileTracingRoot（仓库根）为基准，产物可能位于
# .next/standalone/<项目名>/ 而非 .next/standalone/，两种都要兼容
if [ -f ".next/standalone/server.js" ]; then
  STANDALONE=".next/standalone"
elif [ -f ".next/standalone/ebook-converter/server.js" ]; then
  STANDALONE=".next/standalone/ebook-converter"
else
  die "未找到 standalone/server.js（BUILD_STANDALONE=1 是否生效？）"
fi
log "   standalone root: $STANDALONE"
log "   BUILD_ID=$(cat "$STANDALONE/.next/BUILD_ID")"

log "== 2/6 补齐 runtime 资源（standalone 不会自动包含）=="
# 这三项缺失分别导致：样式/JS 全 404、favicon 与静态图 404、i18n 文案缺失
mkdir -p "$STANDALONE/.next"
rm -rf "$STANDALONE/.next/static"
cp -a .next/static "$STANDALONE/.next/static"
rm -rf "$STANDALONE/public"
cp -a public "$STANDALONE/public"
if [ -d messages ]; then
  rm -rf "$STANDALONE/messages"
  cp -a messages "$STANDALONE/messages"
fi
mkdir -p "$STANDALONE/scripts"
cp -a scripts/verify-selfhost-static.mjs "$STANDALONE/scripts/verify-selfhost-static.mjs"

log "== 3/6 打包前断言 =="
[ -d "$STANDALONE/.next/static" ] || die "缺 .next/static"
[ -d "$STANDALONE/public" ] || die "缺 public"
STATIC_N=$(find "$STANDALONE/.next/static" -type f | wc -l | tr -d ' ')
CSS_N=$(find "$STANDALONE/.next/static" -name '*.css' -type f | wc -l | tr -d ' ')
JS_N=$(find "$STANDALONE/.next/static" -name '*.js' -type f | wc -l | tr -d ' ')
log "   static files=$STATIC_N (css=$CSS_N js=$JS_N)"
[ "$STATIC_N" -ge 20 ] || die "static 文件数异常（$STATIC_N），拒绝出包"
[ "$CSS_N" -ge 1 ] || die "没有任何 CSS 产物，拒绝出包"
[ "$JS_N" -ge 10 ] || die "JS chunk 数量异常（$JS_N），拒绝出包"
[ -s "$STANDALONE/.next/BUILD_ID" ] || die "缺 BUILD_ID"
[ -f "$STANDALONE/scripts/verify-selfhost-static.mjs" ] || die "缺在线校验脚本"

log "== 4/6 打包 =="
mkdir -p "$OUT_DIR"
# 排除 .env*（生产密钥由服务器提供）与 data（本地数据不得覆盖生产订单）
# 注意：GNU tar 的 --exclude 匹配成员全名，成员名带 "./" 前缀，模式必须含该前缀
tar czf "$ARTIFACT" -C "$STANDALONE" \
  --exclude='./.env*' --exclude='./data' . || die "打包失败"
SIZE=$(du -h "$ARTIFACT" | cut -f1)
SHA=$(sha256sum "$ARTIFACT" | cut -d' ' -f1)

log "== 5/6 包内容自检 =="
LIST=$(tar tzf "$ARTIFACT")
grep -qE '(^|/)\.next/static/' <<<"$LIST" || die "包内缺 .next/static —— 拒绝出包（这正是 12-02 事故形态）"
grep -qE '(^|/)server\.js$' <<<"$LIST" || die "包内缺 server.js"
grep -qE '(^|/)public/' <<<"$LIST" || die "包内缺 public"
# 用 if + grep -q 判断（不可用 `grep -c | grep -qx 0`：grep -c 零匹配时退出码为 1，
# 在 pipefail 下会被误判为失败 —— 假失败比没门禁更坏）
if grep -qE '(^|/)\.env(\.[^/]*)?$' <<<"$LIST"; then
  die "包内混入 .env 文件，拒绝出包"
fi

log "== 6/6 完成 =="
log "   artifact: $ARTIFACT"
log "   size    : $SIZE"
log "   sha256  : $SHA"
printf '%s\n' "$ARTIFACT" > "$OUT_DIR/.last-artifact"
printf '%s\n' "$SHA" > "$OUT_DIR/.last-sha256"
