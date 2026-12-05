import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createHmac, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RECEIPT_LENGTH = 22
const MAX_BODY_BYTES = 65536
const DEFAULT_CACHE_TTL_MS = 60_000
const ALLOWED_SLOTS = new Set(['home', 'about', 'heroImage'])

/** Exact receipt signature matching Eshobe CMS (`src/lib/order-receipt.ts`). */
export function signOrderReceipt(orderId, siteId, secret) {
  return createHmac('sha256', secret)
    .update(`eshobe-order-receipt:v1:${siteId}:${orderId}`)
    .digest('base64url')
    .slice(0, RECEIPT_LENGTH)
}

export function verifyOrderReceipt(orderId, receipt, siteId, secret) {
  if (typeof receipt !== 'string' || !receipt || !secret || !siteId || !UUID_RE.test(String(orderId))) {
    return false
  }
  const expected = Buffer.from(signOrderReceipt(String(orderId), String(siteId), secret), 'utf8')
  const given = Buffer.from(receipt.slice(0, 64), 'utf8')
  return expected.length === given.length && timingSafeEqual(expected, given)
}

function normalizeHost(raw) {
  if (typeof raw !== 'string') return ''
  const first = raw.split(',')[0].trim()
  if (!first) return ''
  try {
    if (first.includes('://')) return new URL(first).host
  } catch {
    return ''
  }
  return first.replace(/[\r\n/\\].*$/, '').trim()
}

function resolveTenantHost(req, config) {
  return (
    normalizeHost(config.ESHOBE_SITE_DOMAIN) ||
    normalizeHost(req.headers['x-forwarded-host']) ||
    normalizeHost(req.headers.host)
  )
}

/**
 * Visitor writes and host-scoped public reads MUST use node:http / node:https
 * so the `Host` header is preserved (Node's fetch/undici drops custom Host).
 * Never attaches ESHOBE_API_KEY or forwards visitor cookies.
 */
function sendWithHost(targetUrl, { method = 'GET', host, headers = {}, body = null, timeoutMs = 8000 }) {
  return new Promise((resolve, reject) => {
    const url = new URL(targetUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      reject(new Error('Invalid CMS URL protocol'))
      return
    }
    const transport = url.protocol === 'https:' ? https : http
    const payload = body ? (Buffer.isBuffer(body) ? body : Buffer.from(body)) : null
    const outgoingHeaders = {
      ...headers,
      ...(host ? { host } : {}),
      ...(payload ? { 'content-length': String(payload.length) } : {}),
    }
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: outgoingHeaders,
      },
      (response) => {
        const chunks = []
        let total = 0
        response.on('data', (chunk) => {
          total += chunk.length
          if (total <= 1024 * 1024) chunks.push(chunk)
        })
        response.on('end', () =>
          resolve({
            status: response.statusCode || 502,
            headers: response.headers,
            body: Buffer.concat(chunks),
          }),
        )
      },
    )
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error('Upstream timeout'))
    })
    request.on('error', reject)
    if (payload) request.write(payload)
    request.end()
  })
}

async function readRequestBody(req, limit = MAX_BODY_BYTES) {
  let body = Buffer.alloc(0)
  for await (const chunk of req) {
    body = Buffer.concat([body, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
    if (body.length > limit) return null
  }
  return body
}

function sanitizeReceipt(order, paymentInstructions) {
  const cafe = order.cafe && typeof order.cafe === 'object' ? order.cafe : null
  const payment = order.payment && typeof order.payment === 'object' ? order.payment : null
  const buyer = order.buyer && typeof order.buyer === 'object' ? order.buyer : null
  const rawItems = Array.isArray(order.items) && order.items.length
    ? order.items
    : order.productTitle
      ? [
          {
            productTitle: order.productTitle,
            quantity: order.quantity || 1,
            unitPrice: order.unitPrice || 0,
            subtotal: (order.unitPrice || 0) * (order.quantity || 1),
            total: order.total ?? (order.unitPrice || 0) * (order.quantity || 1),
          },
        ]
      : []

  const items = rawItems.map((line) => ({
    productTitle: String(line.productTitle ?? ''),
    variationKey: line.variationKey ?? null,
    variationLabel: line.variationLabel ?? null,
    sku: line.sku ?? null,
    quantity: Number(line.quantity ?? 1),
    unitPrice: Number(line.unitPrice ?? 0),
    subtotal: Number(line.subtotal ?? Number(line.unitPrice ?? 0) * Number(line.quantity ?? 1)),
    taxTotal: Number(line.taxTotal ?? 0),
    total: Number(line.total ?? Number(line.unitPrice ?? 0) * Number(line.quantity ?? 1)),
    modifiers: Array.isArray(line.modifiers)
      ? line.modifiers.map((mod) => ({
          groupSourceId: String(mod.groupSourceId ?? ''),
          groupLabel: String(mod.groupLabel ?? ''),
          optionSourceId: String(mod.optionSourceId ?? ''),
          optionLabel: String(mod.optionLabel ?? ''),
          priceDelta: Number(mod.priceDelta ?? 0),
          quantity: Number(mod.quantity ?? 1),
        }))
      : [],
  }))

  const fulfillment = cafe?.fulfillment ?? null
  const isRejectedOrCancelled = fulfillment === 'rejected' || fulfillment === 'cancelled'
  const showInstructions =
    Boolean(paymentInstructions) &&
    order.status === 'pending' &&
    payment?.provider !== 'counter' &&
    !isRejectedOrCancelled

  return {
    id: String(order.id),
    reference: String(order.reference ?? ''),
    status: String(order.status ?? 'pending'),
    currency: String(order.currency ?? 'IRT'),
    createdAt: String(order.createdAt ?? new Date().toISOString()),
    items,
    subtotal: Number(order.subtotal ?? order.total ?? 0),
    discountTotal: Number(order.discountTotal ?? 0),
    shippingTotal: Number(order.shippingTotal ?? 0),
    taxTotal: Number(order.taxTotal ?? 0),
    fees: Array.isArray(order.fees)
      ? order.fees.map((fee) => ({
          name: fee?.name ?? null,
          total: Number(fee?.total ?? 0),
        }))
      : [],
    total: Number(order.total ?? 0),
    buyer: buyer
      ? {
          name: buyer.name ? String(buyer.name) : null,
          note: buyer.note ? String(buyer.note) : null,
        }
      : null,
    payment: payment
      ? {
          provider: payment.provider ? String(payment.provider) : null,
          reference: payment.reference ? String(payment.reference) : null,
          paidAt: payment.paidAt ? String(payment.paidAt) : null,
        }
      : null,
    refunds: Array.isArray(order.refunds)
      ? order.refunds.map((ref) => ({
          amount: Number(ref.amount ?? 0),
          reason: ref.reason ? String(ref.reason) : null,
          refundedAt: ref.refundedAt ? String(ref.refundedAt) : null,
          transactionId: ref.transactionId ? String(ref.transactionId) : null,
        }))
      : [],
    // Deliberately omit cafe.tableToken and cafe.cartFingerprint (theme-cafe-menu.md §4).
    cafe: cafe
      ? {
          serviceMode: cafe.serviceMode ?? null,
          paymentChoice: cafe.paymentChoice ?? null,
          fulfillment,
          fulfillmentAt: cafe.fulfillmentAt ?? null,
          fulfillmentReason: cafe.fulfillmentReason ? String(cafe.fulfillmentReason) : null,
          tableLabel: cafe.tableLabel ? String(cafe.tableLabel) : null,
        }
      : null,
    paymentInstructions: showInstructions ? String(paymentInstructions) : null,
  }
}

/**
 * Full Eshobe CMS Theme API gateway (contractVersion = 1):
 * - Server-keyed cached reads for /api/site, /api/products, /api/cafe-menu-categories, /api/slot/:key
 * - Host-forwarded visitor endpoints for POST /api/checkout and GET /api/payments/methods (via node:http)
 * - Signed receipt verification & sanitized order read at GET /api/receipt/:orderId?r=<sig>
 * - Media streaming at GET /api/media/file/*
 * - Local /api/health and HMAC-verified /api/revalidate cache invalidation
 */
export function cmsMiddleware(config = process.env) {
  const cache = new Map()
  const ttlMs = Number(config.ESHOBE_CACHE_TTL_MS ?? DEFAULT_CACHE_TTL_MS)

  function getCached(key) {
    const entry = cache.get(key)
    if (!entry) return null
    return { ...entry, fresh: Date.now() < entry.expiresAt }
  }

  function setCached(key, data) {
    if (ttlMs <= 0) return
    cache.set(key, { data, expiresAt: Date.now() + ttlMs })
  }

  async function fetchCmsJson(base, pathAndQuery) {
    const target = new URL(pathAndQuery, base)
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error('Invalid CMS URL')
    }
    const headers = { Accept: 'application/json' }
    if (config.ESHOBE_API_KEY) headers.Authorization = `Bearer ${config.ESHOBE_API_KEY}`
    const response = await fetch(target, {
      headers,
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    })
    return response
  }

  async function loadSiteDescriptor(base, { bypassCache = false } = {}) {
    const key = 'site'
    const cached = !bypassCache ? getCached(key) : null
    if (cached?.fresh) return { ok: true, status: 200, data: cached.data, stale: false }
    try {
      const upstream = await fetchCmsJson(base, '/api/site')
      if (!upstream.ok) {
        if (cached) return { ok: true, status: 200, data: cached.data, stale: true }
        return { ok: false, status: upstream.status, data: null, stale: false }
      }
      const site = await upstream.json()
      if (config.ESHOBE_SITE_ID && site?.id && String(site.id) !== String(config.ESHOBE_SITE_ID)) {
        return { ok: false, status: 502, data: null, stale: false }
      }
      setCached(key, site)
      return { ok: true, status: 200, data: site, stale: false }
    } catch {
      if (cached) return { ok: true, status: 200, data: cached.data, stale: true }
      return { ok: false, status: 502, data: null, stale: false }
    }
  }

  return async (req, res, next) => {
    const incoming = new URL(req.url || '/', 'http://local')
    if (!incoming.pathname.startsWith('/api/')) return next()

    // 1. Local health check (never touches CMS)
    if (incoming.pathname === '/api/health' && req.method === 'GET') {
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end('{"ok":true}')
      return
    }

    // 2. Signed revalidation webhook (THEME_API.md §17b)
    if (incoming.pathname === '/api/revalidate' && req.method === 'POST') {
      if (!config.ESHOBE_REVALIDATE_SECRET) {
        res.writeHead(503, { 'cache-control': 'no-store' }).end()
        return
      }
      const body = await readRequestBody(req)
      if (body === null) {
        res.writeHead(413).end()
        return
      }
      const signature = req.headers['x-eshobe-signature']
      const digest = createHmac('sha256', config.ESHOBE_REVALIDATE_SECRET).update(body).digest('hex')
      const expected = Buffer.from(`sha256=${digest}`)
      const actual = Buffer.from(typeof signature === 'string' ? signature : '')
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        res.writeHead(401).end()
        return
      }
      cache.clear()
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end('{"ok":true}')
      return
    }

    const base = config.ESHOBE_CMS_URL
    if (!base) {
      res.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{"ok":false,"error":"cms_unconfigured"}')
      return
    }

    // 3. Visitor Checkout Write: POST /api/checkout (Host-scoped via node:http, NO API key, NO cookies)
    if (incoming.pathname === '/api/checkout') {
      if (req.method !== 'POST') {
        res.writeHead(405).end()
        return
      }
      const rawBody = await readRequestBody(req)
      if (rawBody === null) {
        res.writeHead(413, { 'content-type': 'application/json' }).end('{"ok":false,"message":"درخواست بیش از حد بزرگ است."}')
        return
      }
      let parsed
      try {
        parsed = JSON.parse(rawBody.toString('utf8'))
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' }).end('{"ok":false,"message":"ساختار درخواست معتبر نیست."}')
        return
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        res.writeHead(400, { 'content-type': 'application/json' }).end('{"ok":false,"message":"ساختار درخواست معتبر نیست."}')
        return
      }
      // Never let an accidental autofilled company honeypot field sneak through;
      // the form does not render one, and we strip any unexpected company key.
      const cleanPayload = { ...parsed }
      delete cleanPayload.company
      try {
        const tenantHost = resolveTenantHost(req, config)
        const target = new URL('/api/checkout', base)
        const headers = {
          'content-type': 'application/json',
          accept: 'application/json',
        }
        const xff = req.headers['x-forwarded-for']
        if (typeof xff === 'string' && xff.trim()) headers['x-forwarded-for'] = xff
        const acceptLang = req.headers['accept-language']
        if (typeof acceptLang === 'string' && acceptLang.trim()) headers['accept-language'] = acceptLang

        const upstream = await sendWithHost(target.toString(), {
          method: 'POST',
          host: tenantHost,
          headers,
          body: JSON.stringify(cleanPayload),
          timeoutMs: 12_000,
        })
        const outHeaders = {
          'content-type': upstream.headers['content-type'] || 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        }
        if (upstream.headers['retry-after']) {
          outHeaders['retry-after'] = String(upstream.headers['retry-after'])
        }
        res.writeHead(upstream.status, outHeaders).end(upstream.body)
      } catch {
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        }
        res.end('{"ok":false,"message":"ارتباط با سرور سفارش برقرار نشد."}')
      }
      return
    }

    // 4. Visitor Payment Methods: GET /api/payments/methods (Host-scoped via node:http, NO API key)
    if (incoming.pathname === '/api/payments/methods') {
      if (req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      const amount = incoming.searchParams.get('amount')
      if (amount !== null && !/^\d{1,15}$/.test(amount)) {
        res.writeHead(400, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{"ok":false,"message":"invalid amount"}')
        return
      }
      try {
        const tenantHost = resolveTenantHost(req, config)
        const target = new URL('/api/payments/methods', base)
        if (amount !== null) target.search = new URLSearchParams({ amount }).toString()
        const upstream = await sendWithHost(target.toString(), {
          method: 'GET',
          host: tenantHost,
          headers: { accept: 'application/json' },
          timeoutMs: 5000,
        })
        res
          .writeHead(upstream.status, {
            'content-type': upstream.headers['content-type'] || 'application/json',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          })
          .end(upstream.body)
      } catch {
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        }
        res.end('{"methods":[]}')
      }
      return
    }

    // 5. Signed Order Receipt: GET /api/receipt/:orderId?r=<sig>&locale=<fa|en>
    if (incoming.pathname.startsWith('/api/receipt/')) {
      const receiptHeaders = {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'x-robots-tag': 'noindex',
        'x-content-type-options': 'nosniff',
      }
      if (req.method !== 'GET') {
        res.writeHead(405, receiptHeaders).end()
        return
      }
      if (!config.ESHOBE_RECEIPT_SECRET) {
        res
          .writeHead(503, receiptHeaders)
          .end(JSON.stringify({ ok: false, error: 'receipt_not_configured', message: 'نمایش رسید امضاشده روی این سایت پیکربندی نشده است.' }))
        return
      }
      const orderId = decodeURIComponent(incoming.pathname.slice('/api/receipt/'.length))
      const sig = incoming.searchParams.get('r')
      const locale = incoming.searchParams.get('locale') === 'en' ? 'en' : 'fa'
      if (!UUID_RE.test(orderId) || !sig) {
        res.writeHead(404, receiptHeaders).end(JSON.stringify({ ok: false, message: 'رسید پیدا نشد.' }))
        return
      }
      try {
        let siteId = config.ESHOBE_SITE_ID
        if (!siteId) {
          const siteRes = await loadSiteDescriptor(base)
          siteId = siteRes.data?.id
        }
        if (!siteId) {
          res
            .writeHead(503, receiptHeaders)
            .end(JSON.stringify({ ok: false, error: 'site_id_unavailable', message: 'شناسهٔ سایت برای بررسی رسید در دسترس نیست.' }))
          return
        }
        // Verify signature BEFORE any credentialed order read (theme-cafe-menu.md §5).
        if (!verifyOrderReceipt(orderId, sig, siteId, config.ESHOBE_RECEIPT_SECRET)) {
          res.writeHead(404, receiptHeaders).end(JSON.stringify({ ok: false, message: 'امضای رسید معتبر نیست.' }))
          return
        }
        const orderQuery = new URLSearchParams({ depth: '0', locale })
        const orderRes = await fetchCmsJson(base, `/api/orders/${encodeURIComponent(orderId)}?${orderQuery}`)
        if (!orderRes.ok) {
          res
            .writeHead(orderRes.status === 404 ? 404 : 502, receiptHeaders)
            .end(JSON.stringify({ ok: false, message: 'رسید سفارش پیدا نشد.' }))
          return
        }
        const order = await orderRes.json()
        const orderSiteId = typeof order?.site === 'string' ? order.site : order?.site?.id
        if (orderSiteId && orderSiteId !== siteId) {
          res.writeHead(404, receiptHeaders).end(JSON.stringify({ ok: false, message: 'رسید سفارش پیدا نشد.' }))
          return
        }
        let paymentInstructions = null
        const fulfillment = order?.cafe?.fulfillment
        if (
          order?.status === 'pending' &&
          order?.payment?.provider !== 'counter' &&
          fulfillment !== 'rejected' &&
          fulfillment !== 'cancelled'
        ) {
          try {
            const storeRes = await fetchCmsJson(base, `/api/store?${new URLSearchParams({ depth: '0', locale, limit: '1' })}`)
            if (storeRes.ok) {
              const storeJson = await storeRes.json()
              const storeDoc = Array.isArray(storeJson?.docs) ? storeJson.docs[0] : storeJson
              if (typeof storeDoc?.paymentInstructions === 'string' && storeDoc.paymentInstructions.trim()) {
                paymentInstructions = storeDoc.paymentInstructions.trim()
              }
            }
          } catch {
            /* Best-effort instructions lookup */
          }
        }
        res.writeHead(200, receiptHeaders).end(JSON.stringify({ ok: true, order: sanitizeReceipt(order, paymentInstructions) }))
      } catch {
        if (!res.headersSent) res.writeHead(502, receiptHeaders)
        res.end(JSON.stringify({ ok: false, message: 'خواندن رسید با خطا مواجه شد.' }))
      }
      return
    }

    // 6. Content Slot Lookup: GET /api/slot/:slotKey?locale=<fa|en>
    if (incoming.pathname.startsWith('/api/slot/')) {
      if (req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      const slotKey = decodeURIComponent(incoming.pathname.slice('/api/slot/'.length))
      const locale = incoming.searchParams.get('locale') === 'en' ? 'en' : 'fa'
      if (!ALLOWED_SLOTS.has(slotKey)) {
        res.writeHead(404).end()
        return
      }
      const cacheKey = `slot:${slotKey}:${locale}`
      const cached = getCached(cacheKey)
      if (cached?.fresh) {
        res
          .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          .end(JSON.stringify(cached.data))
        return
      }
      try {
        const siteRes = await loadSiteDescriptor(base)
        if (!siteRes.ok || !siteRes.data) {
          if (cached) {
            res
              .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-eshobe-stale': '1' })
              .end(JSON.stringify(cached.data))
            return
          }
          res.writeHead(502).end()
          return
        }
        const binding = siteRes.data?.themeRuntime?.bindings?.[slotKey] ?? null
        let doc = null
        let bound = false
        if (binding && typeof binding === 'object' && typeof binding.id === 'string' && binding.id) {
          bound = true
          if (binding.type === 'media') {
            if (binding.url) {
              doc = { id: binding.id, url: binding.url, alt: binding.alt ?? null }
            } else {
              const mediaRes = await fetchCmsJson(base, `/api/media/${encodeURIComponent(binding.id)}?depth=0`)
              if (mediaRes.ok) doc = await mediaRes.json()
            }
          } else if (binding.type === 'page') {
            const q = new URLSearchParams({ locale, 'fallback-locale': 'none', depth: '1' })
            const pageRes = await fetchCmsJson(base, `/api/pages/${encodeURIComponent(binding.id)}?${q}`)
            if (pageRes.ok) {
              const pageDoc = await pageRes.json()
              if (pageDoc && (pageDoc._status === undefined || pageDoc._status === 'published')) {
                doc = pageDoc
              }
            }
          }
        } else if (slotKey === 'about') {
          // First-run slug hint applies ONLY when the slot is unbound (THEME_API.md §17b).
          const q = new URLSearchParams({
            locale,
            'fallback-locale': 'none',
            depth: '1',
            limit: '1',
            'where[slug][equals]': 'about',
            'where[_status][equals]': 'published',
          })
          const pageRes = await fetchCmsJson(base, `/api/pages?${q}`)
          if (pageRes.ok) {
            const json = await pageRes.json()
            doc = json?.docs?.[0] ?? null
          }
        }
        const payload = { bound, doc }
        setCached(cacheKey, payload)
        res
          .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          .end(JSON.stringify(payload))
      } catch {
        if (cached) {
          res
            .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-eshobe-stale': '1' })
            .end(JSON.stringify(cached.data))
          return
        }
        res.writeHead(502).end()
      }
      return
    }

    // 7. Site Descriptor, Products, Café Categories, and Media Reads
    const isMedia = incoming.pathname.startsWith('/api/media/file/')
    if (
      req.method !== 'GET' ||
      !(
        ['/api/site', '/api/products', '/api/cafe-menu-categories'].includes(incoming.pathname) ||
        isMedia
      )
    ) {
      res.writeHead(404).end()
      return
    }

    if (isMedia) {
      const decodedPath = (() => {
        try {
          return decodeURIComponent(incoming.pathname)
        } catch {
          return ''
        }
      })()
      if (!decodedPath || decodedPath.includes('..') || decodedPath.includes('\\') || decodedPath.includes('\0')) {
        res.writeHead(400).end()
        return
      }
      try {
        const target = new URL(incoming.pathname + incoming.search, base)
        if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Invalid CMS URL')
        const headers = { Accept: '*/*' }
        if (config.ESHOBE_SHOWCASE === 'true' && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
        res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: false, message: 'This is a showcase; ordering and forms are disabled.' }))
        return true
      }
      if (config.ESHOBE_API_KEY) headers.Authorization = `Bearer ${config.ESHOBE_API_KEY}`
        const upstream = await fetch(target, { headers, signal: AbortSignal.timeout(8000), redirect: 'error' })
        res.writeHead(upstream.status, {
          'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
          'cache-control': upstream.ok ? 'public, max-age=300' : 'no-store',
          'x-content-type-options': 'nosniff',
        })
        if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res)
        else res.end()
      } catch {
        if (!res.headersSent) res.writeHead(502)
        res.end()
      }
      return
    }

    if (incoming.pathname === '/api/site') {
      const result = await loadSiteDescriptor(base)
      if (!result.ok) {
        res.writeHead(result.status || 502, { 'cache-control': 'no-store' }).end()
        return
      }
      res
        .writeHead(200, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          ...(result.stale ? { 'x-eshobe-stale': '1' } : {}),
        })
        .end(JSON.stringify(result.data))
      return
    }

    // /api/products or /api/cafe-menu-categories
    const locale = incoming.searchParams.get('locale')
    const page = Number(incoming.searchParams.get('page') || '1')
    if (!['fa', 'en'].includes(locale) || !Number.isInteger(page) || page < 1 || page > 100) {
      res.writeHead(400).end()
      return
    }

    const cacheKey = `${incoming.pathname}:${locale}:${page}`
    const cached = getCached(cacheKey)
    if (cached?.fresh) {
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        .end(JSON.stringify(cached.data))
      return
    }

    try {
      let json
      if (incoming.pathname === '/api/products') {
        const params = new URLSearchParams({
          locale,
          page: String(page),
          depth: '1',
          limit: '100',
          'where[_status][equals]': 'published',
        })
        const upstream = await fetchCmsJson(base, `/api/products?${params}`)
        if (!upstream.ok) {
          if (cached) {
            res
              .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-eshobe-stale': '1' })
              .end(JSON.stringify(cached.data))
            return
          }
          res.writeHead(upstream.status, { 'cache-control': 'no-store' }).end()
          return
        }
        json = await upstream.json()
      } else {
        // Discover reserved cafe_menu_category taxonomy then list its terms (theme-cafe-menu.md §2.5).
        const defParams = new URLSearchParams({
          locale,
          depth: '0',
          limit: '1',
          'where[key][equals]': 'cafe_menu_category',
        })
        const defRes = await fetchCmsJson(base, `/api/taxonomy-definitions?${defParams}`)
        if (!defRes.ok) throw new Error('Taxonomy lookup failed')
        const defJson = await defRes.json()
        const id = defJson?.docs?.[0]?.id
        if (!id) {
          json = { docs: [], hasNextPage: false }
        } else {
          const termParams = new URLSearchParams({
            locale,
            page: String(page),
            depth: '0',
            limit: '100',
            'where[taxonomy][equals]': String(id),
          })
          const termRes = await fetchCmsJson(base, `/api/taxonomy-terms?${termParams}`)
          if (!termRes.ok) throw new Error('Taxonomy terms lookup failed')
          json = await termRes.json()
        }
      }
      setCached(cacheKey, json)
      res
        .writeHead(200, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        })
        .end(JSON.stringify(json))
    } catch {
      if (cached) {
        res
          .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-eshobe-stale': '1' })
          .end(JSON.stringify(cached.data))
        return
      }
      if (!res.headersSent) res.writeHead(502)
      res.end()
    }
  }
}
