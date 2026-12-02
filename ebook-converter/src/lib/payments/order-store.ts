// src/lib/payments/order-store.ts
//
// 支付宝验证单的订单记录。用途只有一个：让异步通知能回答"这笔钱对应哪个套餐"。
//
// 为什么不用 Redis：线上 REDIS_URL 未配置，saveSubscription 等依赖 Redis 的写入
// 全部落空（catch 后仅 console.error）。此处用追加式 JSONL 文件，零外部依赖，
// 单实例下足够；每行一条记录，进程重启后按顺序回放，最后一条覆盖前一条。
//
import fs from "node:fs";
import path from "node:path";

export interface AlipayOrder {
  outTradeNo: string;
  planId: string;
  /** 与支付宝 total_amount 完全同格式（元，两位小数），用于回调时逐字比对。 */
  amount: string;
  currency: "CNY";
  createdAt: number;
  status: "created" | "paid";
  tradeNo?: string;
  paidAt?: number;
  buyerId?: string;
}

const DATA_DIR = process.env.BOOKCONV_DATA_DIR || path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "alipay-orders.jsonl");

let cache: Map<string, AlipayOrder> | null = null;

/**
 * 订单落盘失败。必须被调用方当作致命错误处理：
 * 下单接口要 5xx 中止跳转，回调接口要返回 failure 让支付宝重推。
 * 绝不能吞掉——否则用户付了钱，系统里却没有这笔单。
 */
export class OrderPersistError extends Error {
  readonly cause: unknown;
  constructor(cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`order persistence failed: ${detail}`);
    this.name = "OrderPersistError";
    this.cause = cause;
  }
}

function load(): Map<string, AlipayOrder> {
  if (cache) return cache;
  const map = new Map<string, AlipayOrder>();
  try {
    if (fs.existsSync(FILE)) {
      for (const line of fs.readFileSync(FILE, "utf8").split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const o = JSON.parse(line) as AlipayOrder;
          if (o && typeof o.outTradeNo === "string") map.set(o.outTradeNo, o);
        } catch {
          // 单行损坏不应让整张表不可用
        }
      }
    }
  } catch {
    // 文件不可读 → 视为空表，回调会走 not_found 而不是崩溃
  }
  cache = map;
  return map;
}

/**
 * 追加一行并落盘。失败即抛错，不吞异常。
 * 用 open/write/fsync 而非 appendFileSync：多花一次 fsync（单笔支付可忽略），
 * 换断电后订单不丢——订单是钱的对账依据，值得。
 */
function append(order: AlipayOrder): void {
  const line = JSON.stringify(order) + "\n";
  let fd: number | undefined;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fd = fs.openSync(FILE, "a");
    fs.writeSync(fd, line, null, "utf8");
    try {
      fs.fsyncSync(fd);
    } catch {
      // fsync 不被支持时降级：数据已进页缓存，进程崩溃不丢，仅整机断电可能丢
    }
  } catch (e) {
    throw new OrderPersistError(e);
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // 关闭失败不影响已写入的数据
      }
    }
  }
}

/**
 * 创建订单：先落盘成功，才写入内存。
 * 顺序不能反——若先写内存后落盘失败，内存里会留一条磁盘上不存在的订单，
 * 回调时被当成已存在而放行，等于凭空造单。
 */
export function createOrder(input: { outTradeNo: string; planId: string; amount: string }): AlipayOrder {
  const order: AlipayOrder = {
    ...input,
    currency: "CNY",
    createdAt: Date.now(),
    status: "created",
  };
  append(order);
  load().set(order.outTradeNo, order);
  return order;
}

export function getOrder(outTradeNo: string): AlipayOrder | undefined {
  return load().get(outTradeNo);
}

/**
 * 幂等置为已支付。
 * 返回 not_found = 订单不存在；duplicate = 已处理过（支付宝会重推，必须回 success）。
 * 落盘失败抛 OrderPersistError：调用方必须返回 failure，让支付宝重推，
 * 而不是回 success 把状态停在「钱到了、单没改」。
 */
export function markPaid(
  outTradeNo: string,
  tradeNo: string,
  buyerId?: string,
): "ok" | "duplicate" | "not_found" {
  const map = load();
  const prev = map.get(outTradeNo);
  if (!prev) return "not_found";
  if (prev.status === "paid") return "duplicate";
  const next: AlipayOrder = {
    ...prev,
    status: "paid",
    tradeNo,
    paidAt: Date.now(),
    ...(buyerId ? { buyerId } : {}),
  };
  // 同样先落盘：写失败时内存保持 created，下次重推会重新尝试，不会误判 duplicate
  append(next);
  map.set(outTradeNo, next);
  return "ok";
}
