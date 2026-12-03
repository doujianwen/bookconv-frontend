<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in 
ode_modules/next/dist/docs/ before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Multica Agent Integration Rules

## Critical: Close the Loop

When working on any Multica issue (EBO-XXX), you MUST follow this workflow:

### Before Starting
1. Update issue status:
   `ash
   node scripts/codex-multica-sync.js update-status EBO-XXX in_progress
   `
2. Read the issue description to understand requirements

### After Finishing
1. Verify your changes work (TypeScript compiles, tests pass)
2. Mark as done with summary:
   `ash
   node scripts/codex-multica-sync.js complete EBO-XXX
   `
3. Report back to user: "EBO-XXX completed, synced to Multica"

### If Creating New Issues
1. Use templates from .multica-templates/issues/
2. Run:
   `ash
   node scripts/codex-multica-sync.js create phaseX-template "description" priority
   `

## Available Scripts
- 
ode scripts/codex-multica-sync.js update-status <key> <status>
- 
ode scripts/codex-multica-sync.js complete <key> [summary-file]
- 
ode scripts/codex-multica-sync.js add-comment <key> <file>
- 
ode scripts/codex-multica-sync.js list-pending

See ../docs/codex-multica-sync.md for full documentation.

## Closure Gate（关闭门禁 · 硬规则）

任何把待办项标为 `已关闭` / `✅ done`，或在汇报中声称某事项「已关闭 / 已完成」之前，**必须先跑**：

```
node scripts/verify-closure-gates.mjs --no-live
```

- `exit 1`（存在假关闭）→ 禁止关闭，先修 gate 或降级为「待观察」。
- `UNKNOWN` → 必须人工逐条核验并写明证据，不得当作已验证。
- `exit 0 且无 UNKNOWN` → 可直接关闭；`exit 0 但含 UNKNOWN` → 人工核验通过后方可关闭。
- 权威条文见 `.workbuddy/TASK-GOVERNANCE.md` §6（项目专属约束）。

## Gate Mount Check（门禁挂载自检 · 硬规则 · 2026-11-07）

钩子已入库 `ebook-converter/scripts/hooks/`（`pre-commit` + `pre-push`），由 `core.hooksPath` 指向。**该配置是本机 git 配置、不入库**：新克隆/换机器后门禁不会自动生效。实质任务开始前必须跑：

```
node scripts/verify-hook-mount.mjs
```

- `exit 0`（PASS）→ 生效钩子与入库版本一致，可继续。
- `exit 1`（FAIL）→ 按脚本输出的修复命令执行一次：`git config core.hooksPath ebook-converter/scripts/hooks`，再复跑至 PASS。
- `exit 2`（UNKNOWN）→ 必须告警并写明不可判定原因，**不得声称「门禁已生效」**。
- 禁止把 `.git/hooks/` 里的旧副本当作挂载证据（hooksPath 生效时旧副本不执行）。自检脚本自带 `--self-test` 注入/恢复反向验证。

## Self-host Deploy Check（自托管部署完整性 · 硬规则 · 2026-12-03）

**事故背景**：2026-12-02 21:16 部署（P0-4 订单修复）未同步 `.next/static`，全站 CSS/JS 404
（1 CSS + 13 JS 全挂）。HTML 仍返回 200，页面退化为无样式纯文本、交互全失效，而所有页面级
健康检查都是绿的 —— 属"HTML 绿、资源红"的静默降级。

自托管（standalone）每次部署后、以及任何 `systemctl restart bookconv-web` 之后，**必须**跑：

```
node scripts/verify-selfhost-static.mjs --base https://www.bookconv.com
```

- `exit 0`（PASS）→ 首页引用的全部 `/_next/static/*` 均 200 且非空。
- `exit 1`（FAIL）→ 存在不可取回资源；立即停止发布并回滚 / 补齐产物。
- `exit 2`（UNKNOWN）→ 网络不可达或页面未能全量校验，**不得当作 PASS**。
- 反向验证：`node scripts/verify-selfhost-static.mjs --self-test`（完整产物→0、static 全 404→1、不可达→2）。

**三条必须记住的机制**（第 3 条为 2026-12-03 首次脚本化部署实战暴露）：
1. `output: "standalone"` 只产出 `server/`、`required-server-files.json` 等，**`.next/static` 与
   `public/` 不会自动出现在运行目录**，必须显式同步；漏掉即全站样式与 JS 失效。
2. Next 在**启动时枚举 static 文件清单**。部署后往 `.next/static` 补文件**必须再重启一次**服务，
   否则新增文件仍返回 404（2026-12-03 实测：补文件后不重启 = 404，重启后 = 200）。
3. systemd 的 `ProtectSystem=strict` + `ReadWritePaths` 要求**声明的路径必须存在**。构建产物不含
   `.next/cache`，切换前未预创建会导致 `Failed to set up mount namespacing` → `status=226/NAMESPACE`
   → 服务无限重启。`deploy-selfhost.sh` 已按 `systemctl show -p ReadWritePaths` 动态预创建。

**不要**用「首页 / 关键页返回 200」当作部署成功判据 —— 本次事故中这些全部是 200。

### 标准部署流程（已脚本化 · 2026-12-03）

本地构建并出包（自动补齐 static/public/messages，缺项即拒绝出包）：

```
bash scripts/build-standalone.sh            # 产出 dist/bookconv-standalone-<ts>.tar.gz
```

上传后用 `--check-only` 预检（解压到临时目录、不触碰生产，非 root 亦可）：

```
sudo bash deploy-selfhost.sh --check-only /tmp/bookconv-standalone-<ts>.tar.gz
```

正式部署（停服 → 原子切换 → 静态资源校验 → 失败自动回滚到上一版）：

```
sudo bash deploy-selfhost.sh /tmp/bookconv-standalone-<ts>.tar.gz
```

回滚与查看历史：

```
sudo bash deploy-selfhost.sh --rollback
sudo bash deploy-selfhost.sh --list
```

脚本把三条经验固化为硬门禁：①包内必须含 `.next/static`（缺则 exit 4 拒绝部署）；
②切换前在 staging 做产物断言；③切换后跑 `verify-selfhost-static.mjs`，不通过即自动回滚。
部署日志写入 `/var/log/bookconv-deploy.log`，历史版本保留 3 个。

### 两条一键通道（2026-12-03）

| 通道 | 触发 | 命令 |
|---|---|---|
| 本地 | 手动一条命令 | `npm run deploy`（复用最新包）/ `npm run deploy:build`（重新构建）/ `npm run deploy:check`（只预检） |
| CI | GitHub Actions 手动 | Actions → **Deploy self-hosted (manual)** → Run workflow |

两条通道**走同一份实现**（`scripts/deploy-local.sh`）：本机与 CI 不各写一套，避免漂移。
CI 通道需要 Secret `BOOKCONV_SSH_KEY`（SSH 私钥全文），缺省时 workflow 在凭据检查步
**明确失败**，不会「跳过部署却报成功」。该 Secret 已于 2026-12-03 配置，并**实跑通过**
（run 47032388803：BUILD_ID `i9oupayf9HYIVDpIXXiHn`，11 步全过，外部 18 个静态资源 200）。

🔴 **CI 与本地环境差异：`known_hosts` 为空。** 任何 `ssh` / `scp` 调用都必须带
`SSH_OPTS`（内含 `StrictHostKeyChecking=accept-new`）。2026-12-03 首次真实运行
（run 47031662248）就栽在这里：`scp` 漏了该参数，报 `scp: Connection closed` 退出 255。
本机跑得通只因为 `~/.ssh/known_hosts` 里早有记录 —— 典型「在我机器上是好的」。
复现判据：同一把私钥 + 空 `UserKnownHostsFile`，不带参数 → exit 255，带 `accept-new` → exit 0。
workflow 已加「SSH 连通性预检」步骤放在构建之前，让这类失败早于构建暴露。

**为什么不做成 push 即上线**：仓库跑着支付链路，迁移前 Vercel Integration 的「push 即部署」
曾造成构建失败静默（14 小时每次 push 都是死的）。部署动作与代码合入解耦，谁触发谁负责。

### 线上健康校验（CI）

push `main` 后 `selfhost-verify.yml` 跑 `verify-selfhost-static.mjs`，断言当前线上
HTML 引用的每一个 `/_next/static/*` 均可取回。**语义边界**：自托管部署是手动触发，
push 不等于已上线，所以它只断言「线上现在是健康的」，不断言「本次 SHA 已发布」。

`scripts/verify-production-deploy.mjs`（Vercel 时代产物）**已不挂任何 workflow**：
它断言「本次 SHA 有 creator=vercel[bot] 的 production deployment」，迁移后恒不成立，
继续挂载只会造成永久红灯。文件与其 mock harness 保留作历史参照，不要重新挂载。
