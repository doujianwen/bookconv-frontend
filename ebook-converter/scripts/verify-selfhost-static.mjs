#!/usr/bin/env node
// 自托管（standalone）部署产物完整性校验 —— READ-ONLY，只发 GET。
//
// 存在理由：2026-12-02 迁移到自托管后，21:16 那次部署漏拷 .next/static，
// 导致全站 CSS/JS 404：HTML 仍是 200，页面退化为无样式纯文本。
// 原有 verify-production-deploy.mjs 只 GET "/" 判 200，对这类"HTML 绿、资源红"
// 完全无感。本脚本因此以「HTML 引用的每一个 /_next/static 资源都必须可取回」
// 为不变量，而不是以「首页返回 200」为判据。
//
// 退出码：
//   0  PASS       —— 首页 HTML 200，且其引用的全部静态资源均 200 且非空
//   1  FAIL       —— HTML 非 200 / 未引用任何静态资源 / 任一资源非 200 或空
//   2  UNKNOWN    —— 网络不可达或响应无法解析（不可判定，不得当作 PASS）
//   4  CONFIG_ERROR
//
// 用法：
//   node scripts/verify-selfhost-static.mjs
//   node scripts/verify-selfhost-static.mjs --base https://www.bookconv.com --pages /,/pricing,/convert/epub-to-mobi
//   node scripts/verify-selfhost-static.mjs --self-test     # 反向验证：注入故障必须 FAIL
//
// 环境变量：SSV_BASE、SSV_TIMEOUT_MS

const args = process.argv.slice(2)
const getArg = (name, dflt) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt
}
const BASE = (getArg('--base', process.env.SSV_BASE || 'https://www.bookconv.com')).replace(/\/+$/, '')
const TIMEOUT = parseInt(process.env.SSV_TIMEOUT_MS || '20000', 10)
const PAGES = getArg('--pages', '/,/pricing,/convert/epub-to-mobi,/blog').split(',').filter(Boolean)
const SELF_TEST = args.includes('--self-test')

const log = (s) => console.log(s)

async function fetchWithTimeout(url) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT)
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'bookconv-verify-selfhost-static' },
    })
  } finally {
    clearTimeout(t)
  }
}

// 从 HTML 中提取 /_next/static 下的资源引用（src 与 href 两种）
function extractStaticRefs(html) {
  const refs = new Set()
  const re = /(?:src|href)="(\/_next\/static\/[^"]+)"/g
  let m
  while ((m = re.exec(html)) !== null) refs.add(m[1].replace(/&amp;/g, '&'))
  return [...refs]
}

async function verify(base, pages) {
  const result = { ok: false, code: 2, pages: [], refs: 0, badRefs: [], htmlOk: 0, htmlBad: [] }

  let anyHtmlOk = false
  const allRefs = new Map() // ref -> {ok, size, status}

  for (const page of pages) {
    const url = base + page
    let res
    try {
      res = await fetchWithTimeout(url)
    } catch (e) {
      result.htmlBad.push({ page, reason: `network: ${e.message}` })
      continue
    }
    const status = res.status
    if (status !== 200) {
      result.htmlBad.push({ page, reason: `HTTP ${status}` })
      continue
    }
    const html = await res.text()
    const refs = extractStaticRefs(html)
    anyHtmlOk = true
    result.htmlOk++
    result.pages.push({ page, status, refs: refs.length })
    for (const r of refs) if (!allRefs.has(r)) allRefs.set(r, null)
  }

  if (!anyHtmlOk) {
    result.code = 2
    result.reason = '无可达页面，无法判定'
    return result
  }

  // fail-closed：存在未验证成功的页面时不得报 PASS。
  // HTTP 非 200 是可判定失败；纯网络错误不可判定 → UNKNOWN。
  if (result.htmlBad.length > 0) {
    const hardFail = result.htmlBad.some((p) => !/^network:/.test(p.reason))
    result.code = hardFail ? 1 : 2
    result.reason = hardFail
      ? `${result.htmlBad.length} 个页面无法取回（部分验证不得视为通过）`
      : `${result.htmlBad.length} 个页面网络不可达，未能完成全量校验`
    return result
  }

  // 若所有页面都拿不到任何资源引用，视为降级/异常产物，必须 FAIL 而非 PASS
  if (allRefs.size === 0) {
    result.code = 1
    result.reason = '页面未引用任何 /_next/static 资源（疑似产物缺失或页面降级）'
    return result
  }

  for (const ref of allRefs.keys()) {
    let res
    try {
      res = await fetchWithTimeout(base + ref)
    } catch (e) {
      allRefs.set(ref, { ok: false, status: 0, size: 0, reason: e.message })
      continue
    }
    let size = 0
    try {
      const buf = await res.arrayBuffer()
      size = buf.byteLength
    } catch {
      size = 0
    }
    allRefs.set(ref, { ok: res.status === 200 && size > 0, status: res.status, size })
  }

  const hasCss = [...allRefs.keys()].some((r) => r.endsWith('.css'))
  const hasJs = [...allRefs.keys()].some((r) => r.endsWith('.js'))

  result.refs = allRefs.size
  for (const [ref, info] of allRefs) if (!info.ok) result.badRefs.push({ ref, ...info })

  if (!hasCss) {
    result.code = 1
    result.reason = '页面未引用任何 CSS —— 样式必然缺失'
    return result
  }
  if (!hasJs) {
    result.code = 1
    result.reason = '页面未引用任何 JS —— 交互必然失效'
    return result
  }
  if (result.badRefs.length > 0) {
    result.code = 1
    result.reason = `${result.badRefs.length}/${result.refs} 个静态资源不可取回`
    return result
  }
  result.ok = true
  result.code = 0
  result.reason = `${result.refs} 个静态资源全部 200`
  return result
}

function report(r, base) {
  log(`target: ${base}`)
  log(`pages:  ${r.htmlOk} ok / ${r.htmlBad.length} bad`)
  for (const p of r.pages) log(`  OK  ${p.status} ${p.page}  refs=${p.refs}`)
  for (const p of r.htmlBad) log(`  BAD      ${p.page}  ${p.reason}`)
  log(`static refs: ${r.refs}`)
  for (const b of r.badRefs.slice(0, 20)) log(`  BAD  ${b.status} ${b.size}B ${b.ref}`)
  if (r.badRefs.length > 20) log(`  ... 另有 ${r.badRefs.length - 20} 个失败项`)
}

function emit(r, base) {
  report(r, base)
  if (r.code === 0) log(`PASS: ${r.reason}`)
  else if (r.code === 2) log(`UNKNOWN: ${r.reason}`)
  else log(`FAIL: ${r.reason}`)
  process.exit(r.code)
}

// ---- 反向验证：注入真实事故形态，确认判据会红；恢复后确认会绿 ----
async function selfTest() {
  const http = await import('node:http')
  const mk = (staticMode) =>
    http.createServer((req, res) => {
      if (req.url === '/' || req.url.startsWith('/?')) {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end(
          '<html><head><link rel="stylesheet" href="/_next/static/css/x.css"></head>' +
            '<body><script src="/_next/static/chunks/x.js"></script></body></html>'
        )
        return
      }
      if (req.url.startsWith('/_next/static/')) {
        if (staticMode === 'ok') {
          res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
          res.end('x'.repeat(64))
        } else {
          // 复刻真实事故：纯文本 "Not Found"，9 字节
          res.writeHead(404, { 'Content-Type': 'text/plain' })
          res.end('Not Found')
        }
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end('<html></html>')
    })

  const listen = (srv) =>
    new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)))

  let pass = 0
  let fail = 0

  // 场景 A：产物完整 → 期望 PASS(0)
  {
    const srv = mk('ok')
    const port = await listen(srv)
    const r = await verify(`http://127.0.0.1:${port}`, ['/'])
    srv.close()
    const good = r.code === 0
    log(`[self-test] 完整产物 → code=${r.code} (期望 0) ${good ? 'OK' : 'BROKEN'}`)
    if (good) pass += 1
    else fail += 1
  }

  // 场景 B：静态资源全 404（真实事故形态）→ 期望 FAIL(1)
  {
    const srv = mk('404')
    const port = await listen(srv)
    const r = await verify(`http://127.0.0.1:${port}`, ['/'])
    srv.close()
    const good = r.code === 1 && r.badRefs.length === 2
    log(`[self-test] static 全 404 → code=${r.code} badRefs=${r.badRefs.length} (期望 1/2) ${good ? 'OK' : 'BROKEN'}`)
    if (good) pass += 1
    else fail += 1
  }

  // 场景 C：不可达 → 期望 UNKNOWN(2)，不得报 FAIL 也不得报 PASS
  {
    const r = await verify('http://127.0.0.1:1', ['/'])
    const good = r.code === 2
    log(`[self-test] 端口不可达 → code=${r.code} (期望 2) ${good ? 'OK' : 'BROKEN'}`)
    if (good) pass += 1
    else fail += 1
  }

  log(`[self-test] 结果 ${pass} passed / ${fail} failed`)
  process.exit(fail === 0 ? 0 : 1)
}

if (SELF_TEST) {
  selfTest().catch((e) => {
    console.error(`self-test error: ${e.message}`)
    process.exit(1)
  })
} else {
  verify(BASE, PAGES)
    .then((r) => emit(r, BASE))
    .catch((e) => {
      log(`UNKNOWN: 校验过程异常 ${e.message}`)
      process.exit(2)
    })
}
