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
        const robots = 'User-agent: *\nAllow: /\nDisallow: /checkout/\nDisallow: /api/\n'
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
      const body = await readFile(file)
      const ext = extname(file)
      const isHashedAsset = pathname.startsWith('/assets/') && ext !== '.html'
      const headers = {
        'Content-Type': mime[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      }
      if (isCheckoutRoute) {
        headers['Cache-Control'] = 'no-store'
        headers['Referrer-Policy'] = 'no-referrer'
        headers['X-Robots-Tag'] = 'noindex'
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
