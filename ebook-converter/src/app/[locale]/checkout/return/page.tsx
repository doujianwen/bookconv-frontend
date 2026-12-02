import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Payment Result | BookConv",
  description: "BookConv payment result.",
};

// Sync return page only shows a neutral pending state. Actual payment success
// must be confirmed by a verified async notification or a server-side query.
export default async function ReturnPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const hasResult = Object.keys(params).length > 0;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <div className="w-full max-w-lg rounded-2xl border bg-white p-9 text-center shadow-sm">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-3xl">
          {hasResult ? "⏳" : "📚"}
        </div>
        <h1 className="text-2xl font-bold text-gray-900">
          {hasResult ? "We received your payment response" : "Checkout"}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">
          {hasResult
            ? "Your payment is being verified. Your plan will be activated once Alipay confirms the transaction. You can safely close this page."
            : "No payment information was provided. Start from the pricing page to choose a plan."}
        </p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link href="/pricing" className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-700">
            Back to pricing
          </Link>
          <Link href="/" className="rounded-xl border px-6 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">
            Go home
          </Link>
        </div>
        <p className="mt-8 text-xs text-gray-400">
          Payment result is confirmed by server-side verification, not by this page.
        </p>
      </div>
    </main>
  );
}
