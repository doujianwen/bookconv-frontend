#!/usr/bin/env bash
# 本地一键部署（BookConv 自托管）
#
# 把 2026-12-03 手工跑通的部署链路固化成一条命令，替代「scp + ssh + 手抄参数」。
# 设计原则：
#   - fail-closed：任一步失败立即退出非 0，不给「部分成功」留解释空间
#   - 复用而非重建：默认复用 dist/ 下最新包，--build 才重新构建（构建约 10 分钟）
#   - 远程执行脱离会话：内含 systemctl stop，SSH 断连不能让服务停在停机态
#   - 部署后独立复核：不信远程脚本的「成功」二字，另跑外部静态资源校验
#
# 用法：
#   bash scripts/deploy-local.sh                 # 复用最新包部署
#   bash scripts/deploy-local.sh --build         # 重新构建后部署
#   bash scripts/deploy-local.sh --check-only    # 只预检，不碰生产
#   bash scripts/deploy-local.sh --artifact <path>
#
# 退出码：0 成功 / 1 失败 / 2 预检未通过 / 3 前置条件缺失
set -Eeuo pipefail

cd "$(dirname "$0")/.."

SSH_HOST="${BOOKCONV_SSH_HOST:-43.129.176.38}"
SSH_USER="${BOOKCONV_SSH_USER:-ubuntu}"
SSH_KEY="${BOOKCONV_SSH_KEY:-$HOME/.ssh/geo_tuozhi.pem}"
BASE_URL="${BOOKCONV_BASE_URL:-https://www.bookconv.com}"
PAGES="/,/pricing,/convert/epub-to-mobi,/blog"

DO_BUILD=0
CHECK_ONLY=0
ARTIFACT=""

while [ $# -gt 0 ]; do
  case "$1" in
    --build) DO_BUILD=1; shift ;;
    --check-only) CHECK_ONLY=1; shift ;;
    --artifact) ARTIFACT="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 3 ;;
  esac
done

blue() { printf '\n\033[36m== %s ==\033[0m\n' "$*"; }
ok()   { printf '\033[32m  OK  \033[0m %s\n' "$*"; }
warn() { printf '\033[33m  WARN\033[0m %s\n' "$*"; }
die()  { printf '\033[31m  FAIL\033[0m %s\n' "$*" >&2; exit "${2:-1}"; }

SSH_OPTS=(-o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new -o BatchMode=yes -i "$SSH_KEY")

# SSH 到大陆出境偶发 RST（明文 banner 被注入），重试而非直接失败。
# SSH_TIMEOUT 可调：轮询远程部署时需覆盖整个等待窗口。
ssh_r() {
  local tmo="${SSH_TIMEOUT:-120}" attempt out=""
  for attempt in 1 2 3; do
    if out=$(timeout "$tmo" ssh "${SSH_OPTS[@]}" "$SSH_USER@$SSH_HOST" "$@" 2>&1); then
      printf '%s\n' "$out"; return 0
    fi
    if text_has "$out" "Connection reset|kex_exchange|Connection closed"; then
      warn "SSH 断连（第 $attempt 次），重试…"; sleep 3; continue
    fi
    printf '%s\n' "$out" >&2; return 1
  done
  printf '%s\n' "$out" >&2; return 1
}

# 判据一律走 bash 内建正则，不用「echo | grep -q」：
# grep -q 提前退出会让上游 SIGPIPE，在 pipefail 下把「匹配成功」变成「命令失败」；
# mktemp 在 Git Bash 会返回带盘符的路径，收尾 rm 会被安全删除策略拦截。
# （2026-12-03 连续踩到这两类假失败）
text_has() { [[ "$1" =~ $2 ]]; }

blue "1/6 前置检查"
[ -f "$SSH_KEY" ] || die "找不到 SSH 私钥：$SSH_KEY" 3
command -v node >/dev/null || die "PATH 中无 node" 3
for s in scripts/build-standalone.sh scripts/deploy-selfhost.sh scripts/verify-selfhost-static.mjs; do
  [ -f "$s" ] || die "缺少 $s" 3
done
ok "私钥 / node / 三个脚本齐备"

# 远程执行的是 .sh，CRLF 会导致 bad interpreter。用 od 做字符级判定。
# 2026-12-03 教训：grep $'\r' 在 Git Bash 中展开为空字符串，count 恒等于行数 ⇒ 假失败。
crlf_count() {
  local out
  out=$(od -An -c "$1" | tr -s ' ' '\n' | grep -c '^\\r$' || true)
  printf '%s' "${out:-0}"
}
for f in scripts/deploy-selfhost.sh scripts/build-standalone.sh; do
  n=$(crlf_count "$f")
  [ "$n" = "0" ] || die "$f 含 $n 个 CR，上传后在 Linux 上无法执行（.gitattributes 应保证 eol=lf）"
done
ok "脚本换行符为 LF（CR=0）"

blue "2/6 取部署包"
if [ -n "$ARTIFACT" ]; then
  PKG="$ARTIFACT"
  [ -f "$PKG" ] || die "指定的包不存在：$PKG" 3
elif [ "$DO_BUILD" = "1" ]; then
  bash scripts/build-standalone.sh
  PKG=$(ls -t dist/bookconv-standalone-*.tar.gz 2>/dev/null | head -1 || true)
else
  PKG=$(ls -t dist/bookconv-standalone-*.tar.gz 2>/dev/null | head -1 || true)
  [ -n "$PKG" ] || die "dist/ 下没有包，请加 --build 重新构建" 3
  warn "复用现有包：$PKG（重新构建请加 --build）"
fi
[ -f "$PKG" ] || die "包不存在：$PKG" 3
PKG_NAME=$(basename "$PKG")
ok "$PKG_NAME ($(du -h "$PKG" | cut -f1))"

blue "3/6 本地预检（不碰生产）"
if ! bash scripts/deploy-selfhost.sh --check-only "$PKG" >/tmp/local-check.log 2>&1; then
  tail -20 /tmp/local-check.log; die "本地预检未通过，拒绝上传" 2
fi
ok "包结构完整（server.js / BUILD_ID / static / CSS 均在）"

if [ "$CHECK_ONLY" = "1" ]; then
  blue "仅预检模式，到此结束（未上传、未改动生产）"
  exit 0
fi

blue "4/6 上传并做服务器端预检"
# 必须带 SSH_OPTS：CI runner 是全新环境、没有 known_hosts，
# 缺 StrictHostKeyChecking=accept-new 时 scp 会以「scp: Connection closed」
# 退出 255（2026-12-03 实测复现）。本机跑得通只是因为 known_hosts 里早有记录，
# 属于「在我机器上是好的」这类缺陷，不要把这些参数当成可省略的装饰。
timeout 600 scp -q "${SSH_OPTS[@]}" "$PKG" scripts/deploy-selfhost.sh "$SSH_USER@$SSH_HOST:/tmp/" \
  || die "上传失败"
ok "上传完成"

REMOTE_PKG="/tmp/$PKG_NAME"
if ! ssh_r "set -e
sed -i 's/\r\$//' /tmp/deploy-selfhost.sh
bash -n /tmp/deploy-selfhost.sh
sudo bash /tmp/deploy-selfhost.sh --check-only $REMOTE_PKG >/tmp/remote-check.log 2>&1" >/dev/null; then
  ssh_r "tail -20 /tmp/remote-check.log" || true
  die "服务器端预检未通过" 2
fi
ok "服务器端预检通过"

blue "5/6 执行远程切换（脱离 SSH 会话）"
START_OUT=$(ssh_r "sudo bash -c \"nohup setsid bash /tmp/deploy-selfhost.sh $REMOTE_PKG > /tmp/deploy.out 2>&1 < /dev/null & echo STARTED\"") \
  || die "无法启动远程部署"
text_has "$START_OUT" "STARTED" || die "远程部署未确认启动：$START_OUT"

# 部署脚本内部：staging 断言 → 原子切换 → 就绪等待 30s → 静态校验 → 失败自动回滚
# 注意：不能写成 `SSH_TIMEOUT=300 OUT=$(...)`——命令替换先于赋值展开，
# SSH_TIMEOUT 对本次调用不生效，会被默认 120s 截断（轮询窗口需 180s）。
SSH_TIMEOUT=300
OUT=$(ssh_r "for i in \$(seq 1 90); do
  if grep -qE '部署结束|需人工介入|已回滚，旧版本' /tmp/deploy.out 2>/dev/null; then break; fi
  sleep 2
done
tail -25 /tmp/deploy.out") || die "读取远程部署结果失败"
SSH_TIMEOUT=120
printf '%s\n' "$OUT" | sed 's/^/    /'

if text_has "$OUT" "已回滚，旧版本|需人工介入"; then
  echo; die "远程部署失败（已自动回滚，旧版本仍在服务）。请查服务器 /tmp/deploy.out" 1
fi
text_has "$OUT" "部署结束" || die "未见部署结束标志（超时），请查服务器 /tmp/deploy.out" 1
ok "远程切换完成"

blue "6/6 外部独立复核"
# 先取退出码再打印，绝不能把 node|grep|tail 的尾部退出码当成校验结论
set +e
VERIFY_OUT=$(MSYS_NO_PATHCONV=1 NODE_USE_ENV_PROXY=1 node scripts/verify-selfhost-static.mjs \
  --base "$BASE_URL" --pages "$PAGES" 2>&1)
VERIFY_RC=$?
set -e
printf '%s\n' "$VERIFY_OUT" | grep -vE "UNDICI|trace-warnings" | tail -12
[ "$VERIFY_RC" = "0" ] || die "外部静态资源校验未通过（退出码 $VERIFY_RC；部署脚本自报成功不等于线上可用）" 1

echo
printf '\033[32m部署完成：%s\033[0m\n' "$PKG_NAME"
echo "线上：$BASE_URL"
echo "回滚：ssh ${SSH_USER}@${SSH_HOST} 'sudo bash /tmp/deploy-selfhost.sh --rollback'"
