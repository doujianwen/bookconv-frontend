import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getPlanById } from "@/lib/payments/service";
import { loadAlipayConfig, getPublicOrigin } from "@/lib/payments/alipay";
import { createOrder, OrderPersistError } from "@/lib/payments/order-store";

// Node.js SDK uses the CommonJS entry; require keeps compatibility with webpack/turbopack.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AlipaySdk } = require("alipay-sdk");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CashierResult = { url: string; sandbox: boolean } | { error: string; status: number };

/** Build a signed Alipay page-pay URL (GET mode) from a plan id. */
function buildCashierUrl(planId: string, requestOrigin: string): CashierResult {
  const plan = getPlanById(planId);
  if (!plan || plan.id === "free") return { error: "Invalid plan", status: 400 };

  // 支付宝侧只支持人民币。Pro/API 的 priceCents 单位是 USD，若放行会被按
  // 元收取（$5 收成 ¥5），属于真实少收。此处硬性拦截，只放行 CNY 套餐。
  if (plan.currency !== "CNY") {
    return { error: "Alipay currently supports CNY plans only.", status: 400 };
  }

  const config = loadAlipayConfig();
  if (!config) {
    return { error: "Alipay is not configured yet. Please contact support.", status: 503 };
  }

  const alipaySdk = new AlipaySdk({
    appId: config.appId,
    privateKey: config.privateKey,
    alipayPublicKey: config.alipayPublicKey,
    gateway: config.gateway,
    signType: "RSA2",
  });

  const origin = getPublicOrigin(requestOrigin);
  const outTradeNo = `BC${Date.now()}${randomUUID().slice(0, 8).toUpperCase()}`;
  const amount = (plan.priceCents / 100).toFixed(2);

  // 先落单再签名，且落单失败必须抛出（见 order-store 的 OrderPersistError）。
  // 带着空订单跳去收银台 = 用户付钱后回调只能 not_found，钱收了却没有凭据。
  createOrder({ outTradeNo, planId: plan.id, amount });

  const requestOptions: Record<string, unknown> = {
    returnUrl: `${origin}/checkout/return`,
    bizContent: {
      out_trade_no: outTradeNo,
      total_amount: amount,
      subject: plan.id === "verify" ? "BookConv 支付验证" : `BookConv ${plan.name} Plan`,
      product_code: "FAST_INSTANT_TRADE_PAY",
    },
  };
  const notifyUrl = (process.env.ALIPAY_NOTIFY_URL || "").trim();
  if (notifyUrl) requestOptions.notifyUrl = notifyUrl;

  // GET mode returns a signed cashier URL that works via plain browser navigation,
  // so payment still works even if client-side React hydration fails.
  const url = alipaySdk.pageExec("alipay.trade.page.pay", "GET", requestOptions);
  return { url, sandbox: config.sandbox };
}

/**
 * 落单失败的唯一出口：宁可让用户看到"下单失败"，也不把他送去付款。
 * 这是 P0-4（收钱不发货）的拦截点，不要在这里改成放行。
 */
function persistFailure(planId: string, err: unknown): NextResponse {
  console.error("[alipay-pay] order not persisted, redirect aborted", {
    planId,
    error: err instanceof Error ? err.message : String(err),
  });
  return NextResponse.json(
    { error: "无法创建订单，请稍后重试。" },
    { status: 503, headers: { "cache-control": "no-store" } },
  );
}

/**
 * GET /api/pay/alipay?plan=verify
 * 302-redirects to the Alipay cashier. Works with a plain HTML <form method="GET">
 * (no JavaScript required) — resilient when React hydration is unavailable.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const planId = url.searchParams.get("plan") || "";
  try {
    const result = buildCashierUrl(planId, url.origin);
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.redirect(result.url, 302);
  } catch (err) {
    if (err instanceof OrderPersistError) return persistFailure(planId, err);
    throw err;
  }
}

export async function POST(request: Request) {
  let planId = "";
  try {
    const body = await request.json();
    planId = typeof body?.planId === "string" ? body.planId : "";
    const url = new URL(request.url);
    const result = buildCashierUrl(planId, url.origin);
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ url: result.url, sandbox: result.sandbox });
  } catch (err) {
    if (err instanceof OrderPersistError) return persistFailure(planId, err);
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: "Failed to create payment: " + msg }, { status: 500 });
  }
}
