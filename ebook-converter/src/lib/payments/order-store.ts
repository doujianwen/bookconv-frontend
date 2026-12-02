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

function append(order: AlipayOrder): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(FILE, JSON.stringify(order) + "\n", "utf8");
  } catch (e) {
    console.error("[alipay-order] persist failed:", e instanceof Error ? e.message : String(e));
  }
}

export function createOrder(input: { outTradeNo: string; planId: string; amount: string }): AlipayOrder {
  const order: AlipayOrder = {
    ...input,
    currency: "CNY",
    createdAt: Date.now(),
    status: "created",
  };
  load().set(order.outTradeNo, order);
  append(order);
  return order;
}

export function getOrder(outTradeNo: string): AlipayOrder | undefined {
  return load().get(outTradeNo);
}

/**
 * 幂等置为已支付。
 * 返回 not_found = 订单不存在；duplicate = 已处理过（支付宝会重推，必须回 success）。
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
  map.set(outTradeNo, next);
  append(next);
  return "ok";
}
