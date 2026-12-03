# BookConv 低成本持续运行与 GEO Lab Case｜P0 只读基线审计

- 日期：2026-12-02
- 范围：仓库只读盘点；未修改源码、配置、DNS、服务器或生产部署
- Session：wc_sess_51w5IcYjL3Dwuaep
- 裁定：继续运营 BookConv；用户已澄清 BookConv 本身没有单独购买/租用专属服务器，仅部分转换功能部署在 GEO 共用的香港服务器上。旧 VPS 与当前 GEO 共用香港机不是同一台。
## 1. Git 与工作区状态

- Branch：main
- HEAD：f1bbbac2cf2dc019b9a7a23eb3e529375cfd5bf6
- Upstream：origin/main
- Ahead/behind：0/0
- Worktree：DIRTY；审计前已有 10 个变更路径，未触碰、未清理、未覆盖。
- 已修改：next-env.d.ts、package-lock.json、package.json、src/app/[locale]/pricing/page.tsx、src/components/pricing/UpgradeButton.tsx、src/lib/payments/service.ts
- 未跟踪：../bookconv-correlation-release/、src/app/[locale]/checkout/、src/app/api/pay/、src/lib/payments/alipay.ts
- 备注：当前未提交改动涉及支付/发布工作，属于其他工作流，必须保留。审计过程未执行 Git checkout/reset/clean/commit/push。

## 2. 服务器身份与部署架构

### 2.1 旧 VPS（已停用）

证据：DEPLOYMENT.md 第 7–15、62–79、397–400 行。
- 旧荧光云 VPS，历史 IP 149.104.69.126，实例 ID ecs-di00005bwn85。
- 文档记录 2026-10-05 起已到期未续费、实例不可用。
- 文档明确注明：该旧 VPS 与当前自建 Calibre 后端无关。

状态：DONE（仓库文档证据）；供应商账户账单的当前状态未访问。

### 2.2 BookConv 部分功能所在的共享香港节点（非 BookConv 专属服务器）

证据：方案_甲同驻_实施定稿_服务器实测_2026-10-27.md 第 4、9–24、36–63、90–140 行；DEPLOYMENT.md 第 7–15、397–400 行；用户于 2026-12-02 明确澄清。

- BookConv 本身没有单独购买或租用专属服务器。
- BookConv 的部分转换功能（自建 Calibre 后端）部署在腾讯云轻量香港三区节点上；该节点同时承载 GEO 服务，是共享基础设施，不是 BookConv 专属资产。
- 历史节点规格：2 核、约 3.6GiB RAM，历史 IP 43.129.176.38。
- 后端采用独立目录 /opt/bookconv-conversion、独立 bookconv-backend 用户、独立 systemd 服务。
- systemd 资源限制：MemoryMax=1.2G、CPUQuota=70%、IOWeight=50、独立 tmpfs 临时目录。
- 记录显示 2026-10-27 完成真实 EPUB→MOBI/AZW3 转换、健康检查、密钥拒绝、HTTPS端到端验证。
- 证书记录有效期至 2027-01-25（需当前线上核验，不把历史证据视为今天实时状态）。
- 因为该机由 GEO 共用，不能将整台机器费用都记为 BookConv 成本；应核算 BookConv 增量资源占用/边际成本，以及 GEO 基础设施的整体成本。

状态：用户澄清已确认 BookConv 非专属服务器；仓库部署记录 DONE；当前实例在线状态、账单金额、到期日、当前服务状态均 UNKNOWN（本轮没有访问腾讯云控制台/SSH）。

### 2.3 服务器费用归属与决策

- BookConv 没有独立的专属服务器续费项目；不能把 GEO 共用香港服务器的整笔月费全部归入 BookConv。
- 旧荧光云 VPS（149.104.69.126）按仓库记录已于 2026-10-05 停用，与 BookConv 当前自建转换后端无关。
- 若 ¥90/月对应 GEO 共用香港节点，则这是 GEO/共享基础设施的整体成本，应根据 GEO 业务价值、BookConv 后端增量成本及迁移替代成本共同评估，而不是单凭 BookConv 的转换次数决定取消。
- 若 ¥90/月对应旧荧光云，则按项目记录已停用，不应重复续费。## 3. 前端与托管平台

证据：DEPLOYMENT.md 第 7–15、35–39、83–110、355–399 行；next.config.ts 第 49–100 行；src/middleware.ts；PowerShell 只读统计。
- 项目文档记录 bookconv.com 前端/API 当前部署在 Vercel，Cloudflare 提供 DNS/CDN。
- 仓库统计存在 18 个 src/app/api/**/route.ts API handlers。
- Next.js middleware 负责语言路径、SEO路由及安全头；next.config.ts 定义 headers、redirects、缓存策略。
- 因此不能直接将当前应用按纯静态站导出。静态导出会破坏 API、middleware 和部分重定向/安全头能力。
- DEPLOYMENT.md 中 Vercel Hobby 与 Pro 记载互相矛盾：第 364–366 行写当前生产 Pro；第 376 行又写 Vercel Hobby $0/月。需要 Vercel Dashboard/账单作为权威来源。
- 本轮未登录 Vercel 控制台，真实套餐、费用、执行用量、超额费用均 UNKNOWN。

状态：当前仓库架构 DONE；真实Vercel套餐/账单 UNKNOWN。

## 4. 转换链路

证据：conversion-backend/README.md；conversion-backend/systemd/bookconv-conversion.service；conversion-backend/app/index.js；src/lib/conversion.ts；src/lib/conversion-backend-client.ts；src/lib/cloudconvert.ts；方案_甲同驻_实施定稿_服务器实测_2026-10-27.md。
- 自建后端是独立 Node HTTP 服务，Calibre 为复杂格式主引擎；单并发锁，临时目录默认 /opt/bookconv-conversion/data/tmp。
- Vercel 路由通过 CONVERSION_BACKEND_URL 与 CONVERSION_INTERNAL_SECRET 调用自建后端；缺配置、熔断打开或后端失败时回退 CloudConvert。
- 后端默认最大文件 50MB，Calibre timeout 默认 60s（具体线上环境变量可能覆盖，需控制台/服务器核验）。
- CloudConvert 客户端有 402额度耗尽处理与429重试逻辑。
- 纯 JS 路径与 Calibre/CloudConvert 路径并存；不能把纯 JS 视为完整替代 Calibre。
- CloudConvert 历史记录 $17/1000 credits、10 credits/day 是旧项目文档口径，本轮未核实当前官网价格或账户额度，不作为现价。
- GA4 413 uploads/30d 与约200次后端调用为用户提供/估算数据，本轮未从任务级日志复核。无完整 request/job correlation 时不推算成功率。

状态：代码路径审阅 DONE；线上环境变量、当前路由比例、第三方实际账单 UNKNOWN。

## 5. 存储与数据保护

证据：conversion-backend/README.md 第 36–43 行；DEPLOYMENT.md；src/lib/storage/r2.ts（需后续审计）。
- 后端README记录R2 lifecycle：uploads 1天、conversion-cache 30天、不完整multipart 7天；同时明确生命周期规则不等于每个历史对象已物理删除。
- 本轮未登录 R2 控制台，未核实桶、生命周期、对象数量、实际占用和账单。
- 本轮未核实线上数据库、对象存储与运行日志备份状态。
- 仓库根目录存在多个 .env 文件名；只列出文件名，不读取或输出密钥值。

状态：文档规则 DONE；实际云端配置、备份与恢复能力 UNKNOWN。

## 6. 免费迁移可行性裁定

- 不启动 Cloudflare Pages / Netlify 静态迁移。当前应用不是纯静态站；18个API handlers、middleware、headers/redirects均须保留。
- 默认保持当前 Vercel 部署，先核实真实套餐与账单，再评估降级。
- 任何替代平台必须在隔离预览环境实测所有 API、middleware、路由、缓存、安全头、语言目录和转换流程，未通过不得切正式域名。

状态：静态导出不适用的代码证据 DONE；替代平台完整兼容性未测试 NOT_DONE。

## 7. P0 状态矩阵

| 项目 | 状态 | 证据/缺口 |
|---|---|---|
| Git基线与dirty files | DONE | HEAD、分支、10个变更路径已记录 |
| 旧VPS身份 | DONE（文档） | 149.104.69.126，记录已于10/05停用 |
| 香港GEO共用机身份 | DONE（历史部署记录） | 43.129.176.38，腾讯云香港三区，与GEO同机 |
| ¥90/月账单对应实例 | UNKNOWN | 需用户/云厂商账单核实实例ID/IP |
| Vercel套餐与账单 | UNKNOWN | DEPLOYMENT.md内部冲突，需控制台核验 |
| 当前香港服务器在线与到期日 | UNKNOWN | 未SSH/云控制台实时检查 |
| CloudConvert当前价格/配额 | UNKNOWN | 未核实当前官网/账户 |
| R2真实生命周期与账单 | UNKNOWN | 未核实控制台 |
| 转换路由实际调用比例 | UNKNOWN | 需GA4事件与后端请求日志关联 |
| 免费静态托管迁移 | NOT_APPROVED / NOT_RECOMMENDED | 当前Next.js运行时能力不允许直接静态替代 |

## 8. 下一步（P1/P2）

1. 先确认 ¥90/月对应实例/IP。若是香港GEO共用机，单独做GEO影响与整机成本审计。
2. 只读核对 Vercel 当前套餐/账单；如果 Hobby $0 且满足负载，不迁移、不升级。
3. 只读核对腾讯云香港实例当前状态、账单、到期日、快照和运行服务。
4. 只读核对 Cloudflare R2桶配置、生命周期、用量和费用。
5. 对仓库、部署配置、非敏感数据先做备份清单与恢复验证；不得备份密钥到明文目录。
6. 以上证据闭环后，再决定是否有任何迁移必要。

## 9. 未执行事项

本轮没有：
- 修改代码或配置；
- 修改DNS、Vercel环境变量、服务器或R2；
- 停止/重启任何生产服务；
- 删除数据；
- 切换正式域名；
- 购买/续费/升级任何服务；
- 执行备份（仅定义后续备份要求）。

