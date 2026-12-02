import type { Metadata } from "next"
import Link from "next/link"
import { Check, X } from "lucide-react"
import { PLANS, formatPrice } from "@/lib/payments/service"
import { getLocale, getMessage, resolvePath } from '@/i18n/utils'
import { clampMetaDescription } from '@/lib/seo/meta-description'
import { generateFAQSchema } from '@/lib/seo/schema'
import UpgradeButton from "@/components/pricing/UpgradeButton"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const messages = await getMessage(locale);
  const t = (key: string) => resolvePath(messages, key) || key;

  return {
    title: t('pricing.title'),
    description: clampMetaDescription(t('seo.defaultDescription') || 'Start converting ebooks for free.'),
    alternates: {
      canonical: `https://www.bookconv.com/pricing`,
      languages: { en: '/pricing', 'x-default': '/pricing' },
    },
    openGraph: {
      title: t('pricing.title') + " | BookConv",
      url: `https://www.bookconv.com${locale === 'es' ? '/es' : ''}/pricing`,
      type: "website",
    },
    twitter: {
      card: 'summary_large_image',
      title: t('pricing.title') + " | BookConv",
    },
  };
}

export default async function PricingPage() {
  const locale = await getLocale();
  const messages = await getMessage(locale);
  const t = (key: string) => resolvePath(messages, key) || key;
  const plans = PLANS;

  // FAQPage JSON-LD (M6-9 收尾)：与下方可见 FAQ 同源，供 Google / AI 引擎在初始 HTML 读取。
  const faqItems = [
    { question: t('pricing.pqa1_q'), answer: t('pricing.pqa1_a') },
    { question: t('pricing.pqa2_q'), answer: t('pricing.pqa2_a') },
    { question: t('pricing.pqa3_q'), answer: t('pricing.pqa3_a') },
    { question: t('pricing.pqa4_q'), answer: t('pricing.pqa4_a') },
    { question: t('pricing.pqa5_q'), answer: t('pricing.pqa5_a') },
  ].filter((f) => f.question && f.answer);
  const pricingUrl = `https://www.bookconv.com${locale === 'es' ? '/es' : ''}/pricing`;
  const faqJsonLd = generateFAQSchema(faqItems, pricingUrl);

  return (
    <main className="mx-auto max-w-6xl px-4 py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: faqJsonLd }}
      />
      <nav aria-label="Breadcrumb" className="mb-8">
        <ol className="flex items-center gap-2 text-sm text-gray-500">
          <li><Link href={locale === 'es' ? '/es' : '/'} className="hover:text-blue-600">{t('common.home')}</Link></li>
          <li>/</li>
          <li aria-current="page" className="font-medium text-gray-900">{t('common.pricing')}</li>
        </ol>
      </nav>
      <div className="text-center mb-12">
        <h1 className="text-4xl font-bold text-gray-900">{t('pricing.title')}</h1>
        <p className="mt-4 text-lg text-gray-600" dangerouslySetInnerHTML={{ __html: (t('pricing.subtitle') || 'Start free. Upgrade when you need more.').replace('\n', '<br/>') }} />
      </div>

      <div className="grid gap-8 md:grid-cols-3">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className={`rounded-2xl border p-8 ${plan.id === "pro" ? "border-blue-500 shadow-lg relative" : ""}`}
          >
            {plan.id === "pro" && (
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold text-white">{t('pricing.mostPopular')}</span>
            )}
            <div className="mb-4">
              <h3 className="text-xl font-semibold text-gray-900">{plan.name}</h3>
              <p className="mt-1 text-sm text-gray-500">
                {plan.id === "free"
                  ? t('pricing.perfectForCasual')
                  : plan.interval === "month"
                  ? t('pricing.forPowerUsers')
                  : t('pricing.forDevelopers')}
              </p>
            </div>

            <div className="mb-6">
              <span className="text-4xl font-bold text-gray-900">{formatPrice(plan.priceCents)}</span>
              <span className="text-gray-500">
                {plan.interval === "one_time" ? "" : "/month"}
              </span>
            </div>

            <ul className="space-y-3 mb-8">
              {plan.features.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check className="h-5 w-5 text-green-500 shrink-0" />
                  <span className="text-sm text-gray-700">{feature}</span>
                </li>
              ))}
            </ul>

            {plan.id === "free" ? (
              <button className="w-full rounded-lg px-4 py-3 text-sm font-semibold bg-gray-100 text-gray-900 hover:bg-gray-200 transition-colors">
                {t('pricing.getStartedFree')}
              </button>
            ) : (
              <UpgradeButton
                planId={plan.id}
                hasVariantId={!!plan.lemonSqueezyVariantId}
                label={
                  plan.id === "api"
                    ? t('pricing.contactSales')
                    : plan.lemonSqueezyVariantId
                    ? t('pricing.startProTrial')
                    : t('pricing.getStartedFree')
                }
              />
            )}
          </div>
        ))}
      </div>

      {/* FAQ */}
      <section className="mt-16 max-w-3xl mx-auto">
        <h2 className="text-2xl font-bold text-gray-900 mb-8 text-center">{t('pricing.faqTitle')}</h2>
        <div className="space-y-6">
          {[1, 2, 3, 4, 5].map((i) => (
            <details key={i} className="rounded-xl border bg-white p-4">
              <summary className="cursor-pointer font-medium text-gray-900">{t(`pricing.pqa${i}_q`)}</summary>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">{t(`pricing.pqa${i}_a`)}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Privacy & Security Section */}
      <section className="mt-16 max-w-3xl mx-auto rounded-2xl border border-green-200 bg-green-50 p-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-6 flex items-center gap-2">
          <svg className="h-6 w-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
          {t('pricing.privacy.title')}
        </h2>
        <div className="space-y-4">
          {[
            { icon: '🔒', titleKey: 'pricing.privacy.secure.title', descKey: 'pricing.privacy.secure.desc' },
            { icon: '🗑️', titleKey: 'pricing.privacy.delete.title', descKey: 'pricing.privacy.delete.desc' },
            { icon: '🚫', titleKey: 'pricing.privacy.no-store.title', descKey: 'pricing.privacy.no-store.desc' },
            { icon: '👁️', titleKey: 'pricing.privacy.no-read.title', descKey: 'pricing.privacy.no-read.desc' },
          ].map((item, i) => (
            <div key={i} className="flex items-start gap-4">
              <span className="text-2xl">{item.icon}</span>
              <div>
                <h3 className="font-semibold text-gray-900">{t(item.titleKey)}</h3>
                <p className="text-sm text-gray-600 mt-1">{t(item.descKey)}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-6 text-sm text-gray-500 italic">{t('pricing.privacy.footer')}</p>
        <p className="mt-4 text-sm text-gray-600">
          Personal single-file conversions are free for personal use. When direct upload is available, a single file can be uploaded up to 100 MB; the multipart fallback and batch uploads are limited to 4 MB per file. Upload capability does not guarantee that every format and route can complete a conversion at that size. Batch conversion is free during public beta; Pro is listed at $5/month.
        </p>
      </section>

      {/* Comparison table */}
      <section className="mt-16 max-w-3xl mx-auto">
        <h2 className="text-2xl font-bold text-gray-900 mb-6 text-center">{t('pricing.featureComparison')}</h2>
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-gray-50">
                <th className="px-4 py-3 text-left font-medium text-gray-700">Feature</th>
                <th className="px-4 py-3 text-center font-medium text-gray-700">{t('pricing.getStartedFree')}</th>
                <th className="px-4 py-3 text-center font-medium text-blue-600">Pro</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {/* Only list what the code actually enforces -- see the note above
                  PLANS in src/lib/payments/service.ts. The 100 MB cap applies
                  only when direct upload is enabled; multipart fallback and batch
                  stay at 4 MB per file. Pro does NOT raise the upload cap, and the
                  rate limiter is per-IP, so neither is a differentiator. */}
              <tr><td className="px-4 py-3">{t('pricing.maxFileSize')}</td><td className="px-4 py-3 text-center">100 MB direct / 4 MB fallback</td><td className="px-4 py-3 text-center">Same as Free</td></tr>
              <tr><td className="px-4 py-3">{t('pricing.batchConversion')}</td><td className="px-4 py-3 text-center"><span>Free during beta</span></td><td className="px-4 py-3 text-center"><Check className="h-4 w-4 mx-auto text-green-500" /></td></tr>
              <tr><td className="px-4 py-3">{t('pricing.apiAccess')}</td><td className="px-4 py-3 text-center"><X className="h-4 w-4 mx-auto text-gray-300" /></td><td className="px-4 py-3 text-center"><X className="h-4 w-4 mx-auto text-gray-300" /></td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}