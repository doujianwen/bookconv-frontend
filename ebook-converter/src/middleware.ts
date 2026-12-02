import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { applySecurityHeaders } from './middleware/security';
import { ESP_BLOG_SLUGS, ESP_CONVERT_SLUGS, ESP_GUIDE_SLUGS, ESP_STATIC_PATHS, ESP_TAG_SLUGS } from './lib/es-routes';

/**
 * M5-6（2026-10-22）：放行 /es 路径时注入请求头 x-bookconv-locale=es。
 * 根因：Set-Cookie 只对下一请求生效，同请求内根 layout 的 getLocale() 读不到 ⇒
 * 直访 /es/guide/* 首访时 <html lang> 与 Header/页脚 chrome 回落英文。
 * NextResponse.next({ request: { headers } }) 覆写的请求头对同请求的下游渲染可见，
 * 是 Next 官方机制；src/i18n/utils.ts getLocale() 消费该头。
 */
function esPassThrough(request: NextRequest): NextResponse {
  const headers = new Headers(request.headers);
  headers.set('x-bookconv-locale', 'es');
  const response = NextResponse.next({ request: { headers } });
  return applySecurityHeaders(request, response);
}

const locales = ['en', 'es'];

/**
 * 自托管（香港服务器）适配：Next.js 的 middleware rewrite 由内部代理执行，
 * 其协议取自 x-forwarded-proto。反向代理传入 https 时，内部会尝试用 TLS
 * 连接回环地址 127.0.0.1:3000，导致 EPROTO 失败（自托管必现）。
 * 设置 SELF_HOSTED_ORIGIN（如 http://127.0.0.1:3000）后强制回环走 http。
 * Vercel 未设置该变量，行为完全不变。
 */
function withInternalOrigin(url: URL): URL {
  const origin = process.env.SELF_HOSTED_ORIGIN;
  if (!origin) return url;
  try {
    const target = new URL(origin);
    url.protocol = target.protocol;
    url.host = target.host;
  } catch {
    // 配置非法时保持原样，不影响请求
  }
  return url;
}

// 301 redirects for deduplicated conversion pages.
// These slugs were removed from KEYWORDS (and thus sitemap/generateStaticParams)
// to avoid keyword cannibalization. Middleware catches any runtime request
// (including old indexed URLs) and redirects to the canonical page.
const CONVERSION_REDIRECTS: Record<string, string> = {
  '/convert/epub-to-text': '/convert/epub-to-txt',
  '/convert/epub-to-docx': '/convert/epub-to-word',
  // B-class P0 (2026-10-08): zero-demand pages merged to canonical targets
  // NOTE 2026-11-01 (M2-15): '/convert/lit-to-epub' → '/blog/why-convert-lit-to-epub'
  // was REMOVED here. The zero-demand premise was falsified (GSC keyword
  // cluster + complete Spanish translation + llms.txt entry pointing at a
  // redirect), so the page is re-registered in CONTENT_MAP and this rule was
  // killing the English AND the Spanish convert page (the redirect matched
  // locale-stripped paths) while the sitemap still emitted the /es URL.
  '/convert/chm-to-mobi': '/convert/mobi-to-epub',
};

// 301 redirects for deduplicated blog posts.
// These slugs were removed from the blog registry (src/data/blog/index.ts)
// and llms.txt to end keyword cannibalization. Middleware catches any runtime
// request (including old indexed URLs / backlinks) and redirects to the
// canonical page. Locale prefix (/, /es/) is preserved by the caller below.
const BLOG_REDIRECTS: Record<string, string> = {
  '/blog/how-to-convert-epub-to-mobi': '/blog/epub-to-mobi-guide',
  '/blog/epub-vs-azw3-vs-mobi': '/blog/ebook-formats-explained',
  '/blog/mobi-or-azw3-for-kindle': '/blog/azw3-vs-mobi',
  // EPUB to Word is a real text-based DOCX tool again (2026-11-02).
  // D1 decision 2026-10-04: text merged into txt (near-duplicate pair).
  '/formats/text': '/formats/txt',
  // D1 decision 2026-10-04: word merged into docx (same format + gate flagged it).
  '/formats/word': '/formats/docx',
  '/blog/mobi-vs-azw3': '/blog/azw3-vs-mobi',
  '/guide/mobi-vs-azw3': '/blog/azw3-vs-mobi',
  // B1 (Batch 4 Day 2): EPUB→Word/DOCX near-duplicate blogs → canonical /blog/epub-to-word
  '/blog/epub-to-docx': '/blog/epub-to-word',
  '/blog/epub-to-word-docx': '/blog/epub-to-word',
  // B2 (Batch 4 Day 3): EPUB→Various near-duplicate blogs (identical title "Epub to
  // Various Other Formats: The Ultimate Guide") → canonical /blog/epub-converter
  '/blog/epub-to-various-other': '/blog/epub-converter',
  // B11a (Batch 4 Day 4): 3 zero-traffic IP blog pages → canonical general page
  // "Read ebooks on any device". Traffic evidence (Bing PageTrafficReport 09-26):
  //   harry-potter = 8 impressions / 55.4% Citation Share → KEEP as is (Day 5 diff)
  //   chronicles-of-narnia = 4 impressions → KEEP as is (Day 5 diff)
  //   lord-of-the-rings / twilight / marvel-comics = 0 impressions → 301 to
  //   generic "read on any device" parent-intent page, not to another IP page
  //   (to avoid cross-IP soft-404). All three slugs remain registered in
  //   blog/index.ts for now; will be removed after differentiation on Day 5.
  '/blog/lord-of-the-rings-ebooks-multiple-devices': '/blog/read-epub-on-any-device',
  '/blog/twilight-ebooks-multiple-devices': '/blog/read-epub-on-any-device',
  '/blog/marvel-comics-ebooks-multiple-devices': '/blog/read-epub-on-any-device',
  // B10 (Batch 4 Day 13): merge near-duplicate reading-groups blog (post61, zero GSC
  // traffic) into the strategic P1 hub page (post70). Both 0 impressions; hub is canonical.
  '/blog/sync-ebooks-reading-groups': '/blog/reading-groups-hub',
};

// Get locale from URL path (e.g., /es/blog -> 'es')
function getLocaleFromPath(pathname: string): string | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && locales.includes(segments[0])) {
    return segments[0];
  }
  return null;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Handle CORS preflight requests
  if (request.method === 'OPTIONS') {
    const corsResponse = new NextResponse(null, { status: 204 });
    return applySecurityHeaders(request, corsResponse);
  }

  // Only process non-API routes for locale detection
  if (pathname.startsWith('/api/')) {
    return applySecurityHeaders(request);
  }

  // 自托管（standalone）适配：middleware rewrite 经回环 HTTP 执行时会再次
  // 进入本中间件，导致 "/ → /en → 301 /" 死循环。内部重写携带该标记时直接放行。
  // 标记只由本文件的 rewrite 分支设置；外部伪造仅等价于不带前缀访问，无安全影响。
  if (request.headers.get('x-bookconv-internal-rewrite') === '1') {
    return applySecurityHeaders(request, NextResponse.next());
  }

  // Locale-prefix strategy: 'as-needed'
  // - English (default) is served WITHOUT a prefix: /, /convert/epub-to-pdf, /blog
  // - Spanish uses the /es prefix
  // - /en/* is a legacy/duplicate of the no-prefix English URL → 301 redirect

  const localeFromPath = getLocaleFromPath(pathname);

  // 301 redirects for deduplicated conversion pages (before locale handling
  // to catch /, /es/, and /en/ variants in a single pass — no double redirects)
  const pathWithoutLocale = localeFromPath ? pathname.replace(/^\/(?:en|es)/, '') : pathname;
  // Deduplicated conversion pages + blog posts → 301 to canonical (locale preserved)
  const redirectTarget =
    CONVERSION_REDIRECTS[pathWithoutLocale] ?? BLOG_REDIRECTS[pathWithoutLocale];
  if (redirectTarget) {
    const localePrefix = localeFromPath === 'es' ? '/es' : '';
    const url = request.nextUrl.clone();
    url.pathname = localePrefix + redirectTarget;
    const response = NextResponse.redirect(url, { status: 301 });
    return applySecurityHeaders(request, response);
  }

  // Case 1: path HAS a locale prefix
  if (localeFromPath) {
    // /en/* → 301 to canonical no-prefix version (SEO: avoid duplicate URLs)
    if (localeFromPath === 'en') {
      const url = request.nextUrl.clone();
      url.pathname = pathname.replace(/^\/en/, '') || '/';
      const response = NextResponse.redirect(url, { status: 301 });
      return applySecurityHeaders(request, response);
    }
    // /es/* → P3-C rule (2026-09-05): only allow /es/blog/{slug} for the 6
    // real Spanish blog posts. Everything else under /es/ (convert, guide,
    // other blogs) is a pseudo-Spanish spam signal → return 404.
    const esPath = pathname.slice(3).replace(/\/$/, '') || '/';
    if (ESP_STATIC_PATHS.includes(esPath)) return esPassThrough(request);
    if (esPath.startsWith('/blog/tag/') && ESP_TAG_SLUGS.includes(esPath.slice(10))) return esPassThrough(request);
    if (pathname.startsWith('/es/blog/')) {
      const slug = pathname.replace('/es/blog/', '');
      // Validate slug is one of the 6 real Spanish blog posts
      if (ESP_BLOG_SLUGS.includes(slug)) {
        return esPassThrough(request);
      }
      // Slug not in whitelist → 404
      return applySecurityHeaders(request, new NextResponse(null, { status: 404 }));
    }
    // /es/convert/* — only the 5 content pages with genuine, complete Spanish
    // translations (epub-to-doc, epub-to-txt, lit-to-epub, epub-to-mobi, epub-to-azw3) get a real /es route.
    // Their body is rendered in Spanish by the [locale] convert page; previously
    // middleware 404'd them, leaving the es URLs dead (a leftover of the
    // over-broad P3-C "pseudo-Spanish" wipe, 2026-09-14 red-team).
    if (pathname.startsWith('/es/convert/')) {
      const slug = pathname.replace('/es/convert/', '');
      if (ESP_CONVERT_SLUGS.includes(slug)) {
        return esPassThrough(request);
      }
      return applySecurityHeaders(request, new NextResponse(null, { status: 404 }));
    }
    // /es/guide/* — post-fix 2026-09-19, these routes now render correctly
    // (generateStaticParams emits both {locale, slug} pairs). English body
    // serves as fallback under /es/guide/* with lang="es". Whitelist mirrors
    // ESP_GUIDE_SLUGS in sitemap.ts to prevent persistent 404s in GSC.
    if (pathname.startsWith('/es/guide/')) {
      const slug = pathname.replace('/es/guide/', '');
      if (ESP_GUIDE_SLUGS.includes(slug)) {
        return esPassThrough(request);
      }
      return applySecurityHeaders(request, new NextResponse(null, { status: 404 }));
    }
    // /es/admin/* — internal operations workbench. It is a private tool, not
    // indexable content, so serving it under the /es prefix creates no
    // pseudo-Spanish spam signal. It is excluded from sitemap.ts and carries
    // robots noindex,nofollow. Allowed here because the P3-C whitelist below
    // would otherwise 404 the entire Spanish-prefixed workbench.
    if (pathname === '/es/admin' || pathname.startsWith('/es/admin/')) {
      return esPassThrough(request);
    }
    // /es/auth — localized sign-in page (2026-10-03). Same reasoning as the
    // workbench above: an auth page is not indexable content (it sets
    // robots noindex,nofollow), so serving it under /es creates no
    // pseudo-Spanish signal. Without this whitelist the operator working in
    // the Spanish UI had no reachable login route — /es/auth fell through to
    // the catch-all 404 below, while the workbench it unlocks lives at
    // /es/admin. The page now exists at src/app/[locale]/auth/page.tsx.
    if (pathname === '/es/auth' || pathname.startsWith('/es/auth/')) {
      return esPassThrough(request);
    }

    // All other /es/* paths → 404 (static pages, blog without es version)
    return applySecurityHeaders(request, new NextResponse(null, { status: 404 }));
  }

  // Public reproducibility fixtures are files, not localized app pages.
  // EPUB is not in the legacy extension exclusion; rewriting these downloads
  // to /en/data/... would return a rendered 404 instead of the original bytes.
  if (pathname.startsWith('/data/conversion-samples/')) {
    return applySecurityHeaders(request, NextResponse.next());
  }

  // Case 2: path has NO locale prefix
  // Root "/" → serve the English homepage through the [locale] route so it
  // inherits the homepage hreflang from [locale]/layout.tsx (the browser URL
  // stays "/" — the rewrite is internal only).
  if (pathname === '/') {
    const url = withInternalOrigin(request.nextUrl.clone());
    url.pathname = '/en/';
    const englishHeaders = new Headers(request.headers);
    englishHeaders.set('x-bookconv-locale', 'en');
    englishHeaders.set('x-bookconv-internal-rewrite', '1');
    const response = NextResponse.rewrite(url, { request: { headers: englishHeaders } });
    return applySecurityHeaders(request, response);
  }

  // Other no-prefix paths (e.g., /convert/epub-to-pdf, /pricing, /blog/...)
  // → internally rewrite to /en/<path> so the [locale] route serves English,
  //   while the browser URL stays unprefixed (clean, SEO-friendly).
  const url = withInternalOrigin(request.nextUrl.clone());
  url.pathname = `/en${pathname}`;
  const englishHeaders = new Headers(request.headers);
  englishHeaders.set('x-bookconv-locale', 'en');
  englishHeaders.set('x-bookconv-internal-rewrite', '1');
  const response = NextResponse.rewrite(url, { request: { headers: englishHeaders } });
  return applySecurityHeaders(request, response);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
   * - sitemap.xml, robots.txt (metadata files — must bypass i18n rewrite)
   * - M4-2 (2026-10-15): *.csv (public/data/ downloadable datasets — the
   *   extension list below omitted csv, so /data/*.csv was rewritten to
   *   /en/data/*.csv and 404'd into the SPA fallback; verified live)
   */
  '/((?!api|auth|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|llms.txt|rss.xml|manifest.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp|txt|html|csv)$).*)',
  ],
};
