// src/app/api/pay/alipay/notify/route.ts
//
// 支付宝异步通知（notify_url）接收端点。
// 支付宝要求：处理成功必须返回纯文本 "success"，否则按退避策略重复推送。
//
// 校验顺序（任一不通过即 failure，且不落库）：
//   1. 支付宝已配置（否则无法验签）
//   2. app_id 与当前应用一致（防止别的应用的通知打进来）
//   3. RSA2 验签通过（checkNotifySign）
//   4. trade_status ∈ {TRADE_SUCCESS, TRADE_FINISHED}
//   5. 订单存在，且回调金额与下单金额逐字一致
//
import { loadAlipayConfig } from "@/lib/payments/alipay";
import { getOrder, markPaid, OrderPersistError } from "@/lib/payments/order-store";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AlipaySdk } = require("alipay-sdk");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 16 * 1024;

function plain(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  const config = loadAlipayConfig();
  if (!config) return plain("failure", 503);

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return plain("failure", 400);
  }
  if (!raw || raw.length > MAX_BODY) return plain("failure", 400);

  const params = new URLSearchParams(raw);
  const postData: Record<string, string> = {};
  for (const [k, v] of params.entries()) postData[k] = v;

  const outTradeNo = postData.out_trade_no || "";
  if (!outTradeNo || !postData.sign) return plain("failure", 400);

  // 跨应用隔离：app_id 不一致直接拒绝，避免用别处公钥验过的通知串进来
  if (postData.app_id && postData.app_id !== config.appId) return plain("failure", 400);

  const sdk = new AlipaySdk({
    appId: config.appId,
    privateKey: config.privateKey,
    alipayPublicKey: config.alipayPublicKey,
    gateway: config.gateway,
    signType: "RSA2",
  });

  let signOk = false;
  try {
    signOk = sdk.checkNotifySign(postData);
  } catch (err) {
    console.error("[alipay-notify] verify threw:", err instanceof Error ? err.message : String(err));
    signOk = false;
  }
  if (!signOk) {
    console.warn("[alipay-notify] signature rejected", { outTradeNo });
    return plain("failure", 400);
  }

  const tradeStatus = postData.trade_status || "";
  if (tradeStatus !== "TRADE_SUCCESS" && tradeStatus !== "TRADE_FINISHED") {
    // 非成功态（WAIT_BUYER_PAY / TRADE_CLOSED 等）：确认收到，避免重推
    return plain("success");
  }

  const order = getOrder(outTradeNo);
  if (!order) {
    console.warn("[alipay-notify] unknown out_trade_no", { outTradeNo });
    return plain("failure", 404);
  }

  // 金额逐字比对：防止通知与订单错配，或金额被篡改
  if ((postData.total_amount || "") !== order.amount) {
    console.warn("[alipay-notify] amount mismatch", {
      outTradeNo,
      expected: order.amount,
      received: postData.total_amount,
    });
    return plain("failure", 400);
  }

  // 落盘失败必须回 failure：回 success 会让支付宝停止重推，
  // 结果是「钱到了、单还是 created」，永久失去自动对账的机会。
  let result: "ok" | "duplicate" | "not_found";
  try {
    result = markPaid(outTradeNo, postData.trade_no || "", postData.buyer_id);
  } catch (err) {
    if (err instanceof OrderPersistError) {
      console.error("[alipay-notify] persist failed, asking Alipay to retry", {
        outTradeNo,
        error: err.message,
      });
      return plain("failure", 500);
    }
    throw err;
  }
  if (result === "not_found") return plain("failure", 404);

  console.log("[alipay-notify] paid", {
    outTradeNo,
    planId: order.planId,
    amount: order.amount,
    tradeNo: postData.trade_no,
    duplicate: result === "duplicate",
  });
  // duplicate 也必须回 success，否则支付宝会一直重推
  return plain("success");
}

/** 支付宝偶有用 GET 探测回调地址；返回 405 而非 404，便于排查。 */
export async function GET(): Promise<Response> {
  return plain("method not allowed", 405);
}
