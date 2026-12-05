import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { cmsMiddleware } from './cms-proxy.mjs'

const root = resolve('dist')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

const SPA_ROUTE_RE = /^\/(?:(?:fa|en)\/?|(?:(?:fa|en)\/)?menu\/?|(?:(?:fa|en)\/)?checkout\/[0-9a-f-]{36}\/?)?$/i
const CHECKOUT_ROUTE_RE = /^\/(?:(?:fa|en)\/)?checkout\/[0-9a-f-]{36}\/?$/i

const proxy = cmsMiddleware()
const showcase = process.env.ESHOBE_SHOWCASE === 'true'

const showcaseHtml = (html) => {
  if (!showcase) return html
  const banner = `<div id="eshobe-showcase-banner" role="note" style="position:sticky;top:0;z-index:9999;padding:.65rem 1rem;background:#4c3125;color:#f8f6ef;text-align:center;font:600 14px/1.6 Vazirmatn,system-ui,sans-serif" dir="auto">نسخه نمایشی · سفارش و پرداخت غیرفعال — Demo version · ordering and checkout disabled</div>`
  return html
    .replace(/<head([^>]*)>/i, '<head$1><meta name="robots" content="noindex,nofollow"><script>window.__ESHOBE_SHOWCASE__=true</script>')
    .replace(/<body([^>]*)>/i, `<body$1>${banner}`)
}

createServer((req, res) => {
  proxy(req, res, async () => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    try {
      const url = new URL(req.url || '/', 'http://local')
      const pathname = decodeURIComponent(url.pathname)

      if (pathname === '/robots.txt') {
        const robots = showcase ? 'User-agent: *\nDisallow: /\n' : 'User-agent: *\nAllow: /\nDisallow: /checkout/\nDisallow: /api/\n'
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
        res.end(req.method === 'HEAD' ? undefined : robots)
        return
      }

      const isSpaRoute = SPA_ROUTE_RE.test(pathname)
      const isCheckoutRoute = CHECKOUT_ROUTE_RE.test(pathname)
      const candidate = resolve(root, `.${pathname}`)
      if (candidate !== root && !candidate.startsWith(root + sep)) {
        res.writeHead(403).end()
        return
      }

      const file = isSpaRoute ? resolve(root, 'index.html') : candidate
      const raw = await readFile(file)
      const body = extname(file) === '.html' ? showcaseHtml(raw.toString('utf8')) : raw
      const ext = extname(file)
      const isHashedAsset = pathname.startsWith('/assets/') && ext !== '.html'
      const headers = {
        'Content-Type': mime[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      }
      if (isCheckoutRoute || (showcase && ext === '.html')) {
        headers['X-Robots-Tag'] = 'noindex, nofollow'
      }
      if (isCheckoutRoute) {
        headers['Cache-Control'] = 'no-store'
        headers['Referrer-Policy'] = 'no-referrer'
      } else if (ext === '.html') {
        headers['Cache-Control'] = 'no-cache'
      } else if (isHashedAsset) {
        headers['Cache-Control'] = 'public, max-age=31536000, immutable'
      } else {
        headers['Cache-Control'] = 'public, max-age=300'
      }

      res.writeHead(200, headers)
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(404).end()
    }
  })
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('Daneh server listening'))
