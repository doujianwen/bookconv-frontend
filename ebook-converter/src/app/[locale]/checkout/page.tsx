import type { Metadata } from "next";
import Link from "next/link";
import { PLANS, formatPrice } from "@/lib/payments/service";
import CheckoutClient from "./CheckoutClient";

export const metadata: Metadata = {
  title: "Secure Checkout | BookConv",
  description: "Complete your BookConv upgrade with Alipay.",
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const { plan } = await searchParams;
  const selected = PLANS.find((p) => p.id === plan && p.id !== "free") ?? PLANS[1];
  // CNY display for the live-verification plan; others keep USD formatting.
  const isVerify = selected.id === "verify";
  const priceLabel = isVerify ? `¥${(selected.priceCents / 100).toFixed(2)}` : formatPrice(selected.priceCents);

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-5xl px-5 py-12">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-gray-500">
          <Link href="/pricing" className="hover:text-blue-600">Pricing</Link>
          <span className="mx-2">/</span>
          <span className="font-medium text-gray-900">Checkout</span>
        </nav>

        <h1 className="mb-2 text-3xl font-bold text-gray-900">Complete your purchase</h1>
        <p className="mb-10 text-gray-600">Pay securely with Alipay. Your upgrade activates instantly after payment.</p>

        <div className="grid gap-8 md:grid-cols-2">
          {/* Order summary */}
          <section className="rounded-2xl border bg-white p-7 shadow-sm">
            <h2 className="mb-6 text-lg font-semibold text-gray-900">Order summary</h2>
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-5">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-xl font-bold text-gray-900">{selected.name} plan</h3>
                  <p className="mt-1 text-sm text-gray-600">
                    {selected.interval === "month" ? "Monthly subscription" : "One-time purchase"}
                  </p>
                </div>
                <span className="text-2xl font-bold text-gray-900">{priceLabel}</span>
              </div>
              <ul className="mt-5 space-y-2 border-t border-blue-200 pt-4">
                {selected.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-gray-700">
                    <span className="mt-0.5 text-green-500">✓</span>{f}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-6 space-y-3 border-t pt-5 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="text-gray-900">{priceLabel}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Tax</span><span className="text-gray-900">{isVerify ? "¥0.00" : "$0.00"}</span></div>
              <div className="flex justify-between border-t pt-3 text-base font-semibold"><span className="text-gray-900">Total</span><span className="text-blue-700">{priceLabel}</span></div>
            </div>
          </section>

          {/* Payment method */}
          <CheckoutClient planId={selected.id} amount={priceLabel} />
        </div>

        <p className="mt-10 text-center text-xs text-gray-400">
          Payments are processed securely through Alipay. BookConv does not store your payment details.
        </p>
      </div>
    </main>
  );
}
