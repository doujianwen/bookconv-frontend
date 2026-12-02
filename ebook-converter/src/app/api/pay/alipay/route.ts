import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getPlanById } from "@/lib/payments/service";
import { loadAlipayConfig, getPublicOrigin } from "@/lib/payments/alipay";
import { createOrder } from "@/lib/payments/order-store";

// Node.js SDK uses the CommonJS entry; require keeps compatibility with webpack/turbopack.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AlipaySdk } = require("alipay-sdk");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Build a signed Alipay page-pay URL (GET mode) from a plan id. */
function buildCashierUrl(planId: string, requestOrigin: string): { url: string; sandbox: boolean } | { error: string } {
  const plan = getPlanById(planId);
  if (!plan || plan.id === "free") return { error: "Invalid plan" };

  // 支付宝侧只支持人民币。Pro/API 的 priceCents 单位是 USD，若放行会被按
  // 元收取（$5 收成 ¥5），属于真实少收。此处硬性拦截，只放行 CNY 套餐。
  if (plan.currency !== "CNY") {
    return { error: "Alipay currently supports CNY plans only." };
  }

  const config = loadAlipayConfig();
  if (!config) return { error: "Alipay is not configured yet. Please contact support." };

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

  // 先落单再签名：签名失败留下一条 created 记录无害，反之则回调无从对应。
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
 * GET /api/pay/alipay?plan=verify
 * 302-redirects to the Alipay cashier. Works with a plain HTML <form method="GET">
 * (no JavaScript required) — resilient when React hydration is unavailable.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const planId = url.searchParams.get("plan") || "";
  const result = buildCashierUrl(planId, url.origin);
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.redirect(result.url, 302);
}

export async function POST(request: Request) {
  try {
    const { planId } = await request.json();
    const url = new URL(request.url);
    const result = buildCashierUrl(planId, url.origin);
    if ("error" in result) {
      const status = result.error.includes("configured") ? 503 : 400;
      return NextResponse.json({ error: result.error }, { status });
    }
    return NextResponse.json({ url: result.url, sandbox: result.sandbox });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: "Failed to create payment: " + msg }, { status: 500 });
  }
}
