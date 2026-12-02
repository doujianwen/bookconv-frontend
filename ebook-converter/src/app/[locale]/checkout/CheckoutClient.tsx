"use client";

interface Props {
  planId: string;
  amount: string;
}

export default function CheckoutClient({ planId, amount }: Props) {
  // Plain HTML form GET -> /api/pay/alipay -> 302 to Alipay cashier.
  // No JavaScript required, so payment works even when React hydration fails.
  return (
    <section className="rounded-2xl border bg-white p-7 shadow-sm">
      <h2 className="mb-6 text-lg font-semibold text-gray-900">Payment method</h2>

      <label className="flex cursor-pointer items-center gap-4 rounded-xl border-2 border-blue-600 bg-blue-50/50 p-4">
        <input type="radio" name="pay" checked readOnly className="h-4 w-4 accent-blue-600" />
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1677FF] text-sm font-bold text-white">支</div>
        <div className="flex-1">
          <div className="font-semibold text-gray-900">Alipay</div>
          <div className="text-xs text-gray-500">Pay with your Alipay account or scan the QR code</div>
        </div>
        <svg className="h-5 w-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </label>

      <div className="mt-6 rounded-xl border border-dashed bg-gray-50 p-4 text-center">
        <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-lg bg-white text-2xl shadow-sm">🔒</div>
        <p className="text-xs text-gray-500">You will be redirected to Alipay&apos;s secure checkout to complete the payment.</p>
      </div>

      {/* Plain anchor to the server-side 302 endpoint: no JS / hydration needed. */}
      <a
        href={`/api/pay/alipay?plan=${encodeURIComponent(planId)}`}
        className="mt-6 block w-full rounded-xl bg-[#1677FF] px-6 py-4 text-center text-base font-semibold text-white transition-colors hover:bg-[#0e68e0]"
      >
        {`Pay ${amount} with Alipay`}
      </a>

      <p className="mt-4 text-center text-xs text-gray-400">
        By continuing, you agree to BookConv&apos;s Terms of Service and Privacy Policy.
      </p>
    </section>
  );
}
