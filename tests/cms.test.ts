import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHmac } from 'node:crypto'
import { mapProductToDrink, mapProducts, availability } from '../src/cms/map'
import {
  buildSiteRuntimeCss,
  formatDate,
  formatPrice,
  formatSignedPriceDelta,
  responsiveFontSizeCss,
} from '../src/cms/format'
import {
  cartFingerprint,
  isValidPhone,
  normalizeModifierGroups,
  normalizePhoneInput,
  readTableTokenFromSearch,
  resolveModifierSelection,
} from '../src/cms/cafe-menu'
import { loadCmsMenu, submitCheckout } from '../src/cms/client'
import { itemKey, loadCart, makeReceipt, saveCart } from '../src/order'
// @ts-expect-error plain JS gateway
import { cmsMiddleware, signOrderReceipt, verifyOrderReceipt } from '../cms-proxy.mjs'
import type { CmsProduct } from '../src/cms/types'

const site = { media: { origin: 'https://cms.example', basePath: '/api/media/file' } }
const product: CmsProduct = {
  id: 'uuid-1',
  slug: 'latte',
  title: 'لاته',
  price: 100000,
  productType: 'variable',
  variations: [
    { key: 'small', label: 'کوچک ۱۸۰ ml', price: 120000, active: true },
    { key: 'large', label: 'بزرگ', price: 150000, active: true },
    { key: 'inactive', price: 300, active: false },
  ],
  terms: [{ slug: 'other' }],
  image: { id: 'image', url: '/api/media/file/cup.webp' },
}

test('maps CMS terms, media, variations and real prices, not invented volumes', () => {
  const drink = mapProductToDrink(product, site)!
  assert.equal(drink.category, 'other')
  assert.equal(drink.image, '/api/media/file/cup.webp')
  assert.deepEqual(
    drink.sizes.map((s) => [s.id, s.price, s.ml]),
    [
      ['S', 120000, 180],
      ['L', 150000, undefined],
    ],
  )
  assert.equal(mapProductToDrink({ ...product, variations: [] }, site), null)
  assert.equal(mapProductToDrink({ ...product, productType: 'external' }, site), null)
})

test('formats currency minor units and signed modifier deltas correctly', () => {
  assert.equal(formatPrice(180000, 'IRT', 'fa'), '۱۸۰٬۰۰۰ تومان')
  assert.equal(formatPrice(180000, 'USD', 'en'), '1,800.00 $')
  assert.equal(formatSignedPriceDelta(20000, 'IRT', 'fa'), '+۲۰٬۰۰۰ تومان')
  assert.equal(formatSignedPriceDelta(-5000, 'IRT', 'fa'), '−۵٬۰۰۰ تومان')
  assert.equal(formatSignedPriceDelta(0, 'IRT', 'fa'), 'رایگان')
  assert.ok(formatDate('2026-04-20T10:30:00.000Z', 'fa').length > 0)
  assert.ok(
    formatDate('2026-04-20T10:30:00.000Z', 'fa', {
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).length > 0,
  )
  assert.equal(formatDate('not-a-date', 'fa'), '')
})

test('CMS cart and receipt use the selected CMS product and are isolated from local cart', () => {
  const storage = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
  const catalog = [mapProductToDrink(product, site)!]
  const cart = [{ drinkId: 'uuid-1', sizeId: 'S', quantity: 2 }]
  saveCart(cart, 'cms-test')
  assert.deepEqual(loadCart(catalog, 'cms-test'), cart)
  assert.deepEqual(loadCart(), [])
  assert.equal(makeReceipt(cart, catalog, 'USD').lines[0].unitPrice, 120000)
})

test('loads all product pages and retains a genuinely empty catalogue', async () => {
  const oldFetch = globalThis.fetch
  const descriptor = {
    ...site,
    contractVersion: 1,
    status: 'active',
    defaultLocale: 'fa',
    availableLocales: ['fa'],
    store: { currency: 'IRT', paymentProvider: 'bank' },
  }
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const str = String(url)
      if (str === '/api/site') return Response.json(descriptor)
      const page = new URL(str, 'http://local').searchParams.get('page')
      return Response.json({
        docs: page === '1' ? [product] : [{ ...product, id: 'uuid-2', slug: 'latte-2' }],
        hasNextPage: page === '1',
      })
    }) as typeof fetch
    assert.equal((await loadCmsMenu())?.drinks.length, 2)
    globalThis.fetch = (async (url: string | URL | Request) =>
      Response.json(String(url) === '/api/site' ? descriptor : { docs: [], hasNextPage: false })) as typeof fetch
    assert.deepEqual((await loadCmsMenu())?.drinks, [])
    globalThis.fetch = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    assert.equal(await loadCmsMenu(), null)
  } finally {
    globalThis.fetch = oldFetch
  }
})

test('modifiers normalize active groups, cap 999 sentinel, validate required choices, and compute signed deltas', () => {
  const groups = normalizeModifierGroups([
    {
      sourceId: 'toppings',
      label: 'تاپینگ',
      minSelections: 0,
      maxSelections: 999,
      active: true,
      menuOrder: 2,
      options: [
        { sourceId: 'choco', label: 'شکلات تلخ', priceDelta: 20000, active: true, menuOrder: 2 },
        { sourceId: 'retired', label: 'بازنشسته', priceDelta: 10000, active: false, menuOrder: 1 },
        { sourceId: 'cinnamon', label: 'دارچین', priceDelta: 0, active: true, menuOrder: 1 },
      ],
    },
    {
      sourceId: 'milk',
      label: 'نوع شیر',
      minSelections: 1,
      maxSelections: 1,
      active: true,
      menuOrder: 1,
      options: [
        { sourceId: 'regular', label: 'معمولی', priceDelta: 0, active: true, menuOrder: 1 },
        { sourceId: 'oat', label: 'شیر جو', priceDelta: 25000, active: true, menuOrder: 2 },
      ],
    },
    {
      sourceId: 'inactive-group',
      label: 'غیرفعال',
      minSelections: 1,
      maxSelections: 1,
      active: false,
      options: [{ sourceId: 'x', label: 'X', priceDelta: 0, active: true }],
    },
    {
      sourceId: 'empty-group',
      label: 'خالی',
      minSelections: 0,
      maxSelections: 1,
      active: true,
      options: [{ sourceId: 'dead', label: 'Dead', priceDelta: 0, active: false }],
    },
  ])

  assert.deepEqual(
    groups.map((g) => [g.sourceId, g.effectiveMax, g.options.map((o) => o.sourceId)]),
    [
      ['milk', 1, ['regular', 'oat']],
      ['toppings', 2, ['cinnamon', 'choco']],
    ],
  )

  const missing = resolveModifierSelection(groups, {})
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.deepEqual(missing.missingGroups.map((g) => g.sourceId), ['milk'])

  const valid = resolveModifierSelection(groups, { milk: ['oat'], toppings: ['choco', 'cinnamon'] })
  assert.equal(valid.ok, true)
  if (valid.ok) {
    assert.equal(valid.priceDelta, 45000)
    assert.deepEqual(valid.choices, [
      { groupId: 'milk', optionIds: ['oat'] },
      { groupId: 'toppings', optionIds: ['cinnamon', 'choco'] },
    ])
  }

  // Distinct modifiers yield distinct cart item keys
  assert.notEqual(
    itemKey({ drinkId: 'd1', sizeId: 'M', modifiers: [{ groupId: 'milk', optionIds: ['oat'] }] }),
    itemKey({ drinkId: 'd1', sizeId: 'M', modifiers: [{ groupId: 'milk', optionIds: ['regular'] }] }),
  )
})

test('cartFingerprint, tableToken extraction, and Iranian mobile validation work deterministically', () => {
  const a = cartFingerprint([
    { productId: 'p1', quantity: 2, modifiers: [{ groupId: 'milk', optionIds: ['oat'] }] },
  ])
  const b = cartFingerprint([
    { productId: 'p1', quantity: 2, modifiers: [{ groupId: 'milk', optionIds: ['oat'] }] },
  ])
  const c = cartFingerprint([
    { productId: 'p1', quantity: 3, modifiers: [{ groupId: 'milk', optionIds: ['oat'] }] },
  ])
  assert.equal(a, b)
  assert.notEqual(a, c)

  assert.equal(readTableTokenFromSearch('?tableToken=biza_tbl_token_12345'), 'biza_tbl_token_12345')
  assert.equal(readTableTokenFromSearch('?t=legacy_token_98765'), 'legacy_token_98765')
  assert.equal(readTableTokenFromSearch('?tableToken=short'), null)
  assert.equal(readTableTokenFromSearch('?tableToken=<script>alert(1)</script>'), null)

  assert.equal(normalizePhoneInput('۰۹۱۲-۳۴۵-۶۷۸۹'), '09123456789')
  assert.equal(isValidPhone('۰۹۱۲۳۴۵۶۷۸۹'), true)
  assert.equal(isValidPhone('12345'), false)
})

test('responsiveFontSizeCss and buildSiteRuntimeCss emit safe breakpoint rules and reject injection', () => {
  const css = responsiveFontSizeCss(
    '--daneh-title-size',
    {
      desktop: 50,
      tablet: 40,
      mobile: 32,
      unit: 'px',
      locales: { fa: { desktop: 46, tablet: 36, mobile: 28 } },
    },
    { min: 20, max: 72 },
  )
  assert.ok(css.includes(':root{--daneh-title-size:50px;}'))
  assert.ok(css.includes('@media (max-width:1023px){:root{--daneh-title-size:40px;}}'))
  assert.ok(css.includes('@media (max-width:767px){:root{--daneh-title-size:32px;}}'))
  assert.ok(css.includes(':root[lang="fa"]{--daneh-title-size:46px;}'))

  // Injection strings are dropped
  const unsafe = buildSiteRuntimeCss(
    { primary: 'red;background:url(evil)' },
    { titleSize: { desktop: '42px;color:red' as unknown as number, tablet: 30, mobile: 28 } },
  )
  assert.equal(unsafe.includes('evil'), false)
  assert.equal(unsafe.includes('42px;color:red'), false)
})

test('receipt HMAC signing and verification match Eshobe CMS 22-char base64url contract', () => {
  const orderId = '550e8400-e29b-41d4-a716-446655440000'
  const siteId = 'site-uuid-1'
  const secret = 'payload-secret-value'
  const sig = signOrderReceipt(orderId, siteId, secret)
  assert.equal(sig.length, 22)
  assert.equal(verifyOrderReceipt(orderId, sig, siteId, secret), true)
  assert.equal(verifyOrderReceipt(orderId, `${sig}x`, siteId, secret), false)
  assert.equal(verifyOrderReceipt(orderId, sig, 'other-site', secret), false)
})

test('submitCheckout treats a 200 without confirmationUrl or redirectUrl as a failure (§3.2)', async () => {
  const oldFetch = globalThis.fetch
  try {
    globalThis.fetch = (async () =>
      Response.json({ ok: true, message: 'ثبت شد.' }, { status: 200 })) as typeof fetch
    const res = await submitCheckout({
      items: [{ product: 'uuid-1', quantity: 1 }],
      name: 'سارا',
      phone: '09123456789',
      locale: 'fa',
      checkoutRequestId: 'req-12345678',
      serviceMode: 'takeaway',
      paymentChoice: 'counter',
    })
    assert.equal(res.ok, false)
  } finally {
    globalThis.fetch = oldFetch
  }
})

test('proxy keeps key server-side, forces published-only, forwards Host on checkout/payments, and verifies signed receipts', async () => {
  const orderId = '550e8400-e29b-41d4-a716-446655440000'
  const siteId = 'site-uuid-1'
  const receiptSecret = 'super-receipt-secret'
  let lastProductsUrl = ''
  let lastProductsAuth = ''
  let checkoutHost = ''
  let checkoutAuth: string | undefined = undefined
  let checkoutCookie: string | undefined = undefined
  let checkoutBody: Record<string, unknown> | null = null
  let paymentMethodsHost = ''
  let ordersReadCount = 0

  const cms = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://local')
    if (url.pathname === '/api/site') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          id: siteId,
          slug: 'cafe1',
          name: 'کافه تست',
          status: 'active',
          contractVersion: 1,
          defaultLocale: 'fa',
          availableLocales: ['fa'],
          media: { origin: 'https://cafe1.example', basePath: '/api/media/file' },
          store: { currency: 'IRT', paymentProvider: 'bank' },
          type: 'store',
          themeRuntime: {
            bindings: {
              about: { id: 'page-about-1', type: 'page', slug: 'darbare' },
            },
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/products') {
      lastProductsUrl = req.url || ''
      lastProductsAuth = req.headers.authorization || ''
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"docs":[]}')
      return
    }
    if (url.pathname === '/api/checkout' && req.method === 'POST') {
      checkoutHost = String(req.headers.host || '')
      checkoutAuth = req.headers.authorization
      checkoutCookie = req.headers.cookie
      let raw = ''
      for await (const chunk of req) raw += chunk.toString()
      checkoutBody = JSON.parse(raw)
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          ok: true,
          orderId,
          reference: 'ESH-1001',
          confirmationUrl: `/checkout/${orderId}?r=${signOrderReceipt(orderId, siteId, receiptSecret)}`,
          redirectUrl: null,
        }),
      )
      return
    }
    if (url.pathname === '/api/payments/methods') {
      paymentMethodsHost = String(req.headers.host || '')
      assert.equal(req.headers.authorization, undefined)
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          currency: 'IRT',
          methods: [{ id: 'zarinpal', label: 'زرین‌پال', kind: 'psp' }],
        }),
      )
      return
    }
    if (url.pathname === `/api/orders/${orderId}`) {
      ordersReadCount += 1
      assert.equal(req.headers.authorization, 'Bearer secret')
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          id: orderId,
          site: siteId,
          reference: 'ESH-1001',
          status: 'pending',
          currency: 'IRT',
          createdAt: '2026-11-22T10:00:00.000Z',
          subtotal: 145000,
          discountTotal: 0,
          shippingTotal: 0,
          taxTotal: 0,
          total: 145000,
          items: [
            {
              productTitle: 'لاته',
              quantity: 1,
              unitPrice: 145000,
              total: 145000,
              modifiers: [
                {
                  groupSourceId: 'milk',
                  groupLabel: 'نوع شیر',
                  optionSourceId: 'oat',
                  optionLabel: 'شیر جو',
                  priceDelta: 25000,
                  quantity: 1,
                },
              ],
            },
          ],
          buyer: { name: 'سارا', phone: '09123456789' },
          payment: { provider: 'bank', gatewayData: { secretToken: 'never-leak' } },
          cafe: {
            serviceMode: 'dine_in',
            tableToken: 'secret-table-qr-token-never-render',
            paymentChoice: 'counter',
            fulfillment: 'rejected',
            fulfillmentReason: 'شیر جو تمام شده است',
            tableLabel: 'میز ۸',
          },
        }),
      )
      return
    }
    if (url.pathname === '/api/pages/page-about-1') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ id: 'page-about-1', title: 'درباره کافه تست', _status: 'published', layout: [] }),
      )
      return
    }
    res.writeHead(404).end()
  }).listen(0, '127.0.0.1')

  await once(cms, 'listening')
  const address = cms.address()
  assert.ok(address && typeof address !== 'string')

  const gateway = cmsMiddleware({
    ESHOBE_CMS_URL: `http://127.0.0.1:${address.port}`,
    ESHOBE_API_KEY: 'secret',
    ESHOBE_SITE_ID: siteId,
    ESHOBE_SITE_DOMAIN: 'cafe1.eshobe.com',
    ESHOBE_RECEIPT_SECRET: receiptSecret,
    ESHOBE_REVALIDATE_SECRET: 'reval',
  })
  const proxy = createServer((req, res) => gateway(req, res, () => res.writeHead(404).end())).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const proxyAddress = proxy.address()
  assert.ok(proxyAddress && typeof proxyAddress !== 'string')
  const base = `http://127.0.0.1:${proxyAddress.port}`

  try {
    // 1. Products read enforces published-only & strips arbitrary params
    const prodRes = await fetch(`${base}/api/products?locale=fa&page=1&where[_status][equals]=draft&site=other`)
    assert.equal(prodRes.status, 200)
    assert.equal(lastProductsAuth, 'Bearer secret')
    const params = new URL(lastProductsUrl, base).searchParams
    assert.equal(params.get('where[_status][equals]'), 'published')
    assert.equal(params.has('site'), false)
    assert.equal((await fetch(`${base}/api/orders`)).status, 404)
    assert.equal((await fetch(`${base}/api/site`, { method: 'POST' })).status, 404)

    // 2. Visitor checkout preserves Host via node:http, strips Authorization/Cookie and company field
    const chkRes = await fetch(`${base}/api/checkout`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: 'session=visitor-secret',
      },
      body: JSON.stringify({
        items: [{ product: 'uuid-1', quantity: 1 }],
        name: 'سارا',
        phone: '09123456789',
        company: 'Autofilled Corp',
        checkoutRequestId: 'verify-0001',
        serviceMode: 'takeaway',
        paymentChoice: 'counter',
      }),
    })
    assert.equal(chkRes.status, 200)
    assert.equal(checkoutHost, 'cafe1.eshobe.com')
    assert.equal(checkoutAuth, undefined)
    assert.equal(checkoutCookie, undefined)
    assert.equal(Object.hasOwn(checkoutBody!, 'company'), false)

    // 3. Payment methods preserves Host and rejects non-integer amount
    const pmRes = await fetch(`${base}/api/payments/methods?amount=145000`)
    assert.equal(pmRes.status, 200)
    assert.equal(paymentMethodsHost, 'cafe1.eshobe.com')
    assert.equal((await fetch(`${base}/api/payments/methods?amount=-10`)).status, 400)

    // 4. Invalid receipt signature returns 404 BEFORE calling CMS /api/orders
    const badReceipt = await fetch(`${base}/api/receipt/${orderId}?r=invalid-signature`)
    assert.equal(badReceipt.status, 404)
    assert.equal(ordersReadCount, 0)
    assert.equal(badReceipt.headers.get('cache-control'), 'no-store')
    assert.equal(badReceipt.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(badReceipt.headers.get('x-robots-tag'), 'noindex')

    // 5. Valid receipt signature returns sanitized DTO: tableToken stripped, fulfillmentReason present, paymentInstructions null on rejected
    const validSig = signOrderReceipt(orderId, siteId, receiptSecret)
    const goodReceipt = await fetch(`${base}/api/receipt/${orderId}?r=${encodeURIComponent(validSig)}`)
    assert.equal(goodReceipt.status, 200)
    assert.equal(ordersReadCount, 1)
    const receiptText = await goodReceipt.text()
    assert.equal(receiptText.includes('secret-table-qr-token'), false)
    assert.equal(receiptText.includes('never-leak'), false)
    const receiptJson = JSON.parse(receiptText)
    assert.equal(receiptJson.order.cafe.fulfillment, 'rejected')
    assert.equal(receiptJson.order.cafe.fulfillmentReason, 'شیر جو تمام شده است')
    assert.equal(receiptJson.order.cafe.tableLabel, 'میز ۸')
    assert.equal(receiptJson.order.paymentInstructions, null)

    // 6. Content slot resolution reads bound page by id
    const slotRes = await fetch(`${base}/api/slot/about?locale=fa`)
    assert.equal(slotRes.status, 200)
    const slotJson = await slotRes.json()
    assert.equal(slotJson.bound, true)
    assert.equal(slotJson.doc.title, 'درباره کافه تست')
  } finally {
    proxy.close()
    cms.close()
  }
})

test('receipt endpoint refuses loudly (503) when ESHOBE_RECEIPT_SECRET is unset', async () => {
  const gateway = cmsMiddleware({
    ESHOBE_CMS_URL: 'http://127.0.0.1:9999',
    ESHOBE_API_KEY: 'secret',
  })
  const proxy = createServer((req, res) => gateway(req, res, () => res.writeHead(404).end())).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const addr = proxy.address()
  assert.ok(addr && typeof addr !== 'string')
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/receipt/550e8400-e29b-41d4-a716-446655440000?r=abc`)
    assert.equal(res.status, 503)
  } finally {
    proxy.close()
  }
})

test('POS availability fails closed for unknown stock, and modifiers block restored lines without selections', () => {
  assert.equal(availability({ menuAvailability: 'sold_out' }), 'sold_out')
  assert.equal(availability({ menuAvailability: 'unavailable' }), 'unavailable')
  assert.equal(availability({ trackInventory: true }), 'unavailable')
  assert.equal(availability({ trackInventory: true, inventory: 0 }), 'sold_out')
  assert.equal(availability({ trackInventory: false }), 'available')
  assert.equal(availability({ trackInventory: true, inventory: 1 }), 'available')
  const p = mapProductToDrink(
    {
      ...product,
      modifierGroups: [
        {
          sourceId: 'milk',
          label: 'شیر',
          minSelections: 1,
          maxSelections: 1,
          options: [{ sourceId: 'oat', label: 'جو', priceDelta: 20000, active: true }],
        },
      ],
    },
    site,
  )!
  assert.equal(p.requiresModifiers, true)
  const storage = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  })
  saveCart([{ drinkId: p.id, sizeId: 'S', quantity: 1 }], 'pos')
  assert.deepEqual(loadCart([p], 'pos'), [])
})

test('POS items use category and product order, then source identity', () => {
  const make = (id: string, catOrder: number, order: number) => ({
    ...product,
    id,
    slug: id,
    menuSourceId: id,
    menuOrder: order,
    terms: [{ name: 'coffee', menuOrder: catOrder }],
  })
  assert.deepEqual(
    mapProducts([make('z', 2, 0), make('b', 1, 3), make('a', 1, 3), make('c', 1, 0)], site).map(
      (p) => p.id,
    ),
    ['c', 'a', 'b', 'z'],
  )
})

test('POS taxonomy is resolved and attached to products', async () => {
  const oldFetch = globalThis.fetch
  const descriptor = {
    ...site,
    contractVersion: 1,
    status: 'active',
    defaultLocale: 'fa',
    availableLocales: ['fa'],
    store: { currency: 'IRT', paymentProvider: 'bank' },
  }
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      const path = String(url)
      if (path === '/api/site') return Response.json(descriptor)
      if (path.startsWith('/api/cafe-menu-categories'))
        return Response.json({ docs: [{ id: 'cat1', name: 'ویژه', menuOrder: 1 }], hasNextPage: false })
      return Response.json({
        docs: [{ ...product, menuSourceSystem: 'biza_miz', terms: ['cat1'] }],
        hasNextPage: false,
      })
    }) as typeof fetch
    const menu = await loadCmsMenu()
    assert.equal(menu?.drinks[0].category, 'signature')
    assert.equal(menu?.drinks[0].cmsCategory, 'ویژه')
    assert.equal(menu?.categories[0].name, 'ویژه')
  } finally {
    globalThis.fetch = oldFetch
  }
})

test('gateway resolves only reserved café taxonomy, caches reads, purges on HMAC revalidate, streams media', async () => {
  const requested: string[] = []
  let productCalls = 0
  const cms = createServer((req, res) => {
    requested.push(req.url || '')
    assert.equal(req.headers.authorization, 'Bearer secret')
    if (req.url?.startsWith('/api/taxonomy-definitions')) {
      res.end(JSON.stringify({ docs: [{ id: 'taxonomy-id' }] }))
    } else if (req.url?.startsWith('/api/taxonomy-terms')) {
      res.end(JSON.stringify({ docs: [{ id: 'term1', name: 'قهوه' }], hasNextPage: false }))
    } else if (req.url?.startsWith('/api/products')) {
      productCalls += 1
      res.end(JSON.stringify({ docs: [], hasNextPage: false }))
    } else {
      res.writeHead(200, { 'content-type': 'image/webp' })
      res.end('image-data')
    }
  }).listen(0, '127.0.0.1')
  await once(cms, 'listening')
  const addr = cms.address()
  assert.ok(addr && typeof addr !== 'string')
  const gateway = cmsMiddleware({
    ESHOBE_CMS_URL: `http://127.0.0.1:${addr.port}`,
    ESHOBE_API_KEY: 'secret',
    ESHOBE_REVALIDATE_SECRET: 'reval',
  })
  const proxy = createServer((req, res) => gateway(req, res, () => res.writeHead(404).end())).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const addr2 = proxy.address()
  assert.ok(addr2 && typeof addr2 !== 'string')
  const base = `http://127.0.0.1:${addr2.port}`
  try {
    const result = await fetch(`${base}/api/cafe-menu-categories?locale=fa&page=1&where[taxonomy][equals]=evil`)
    assert.equal((await result.json()).docs[0].name, 'قهوه')
    assert.equal(new URL(requested[0], base).searchParams.get('where[key][equals]'), 'cafe_menu_category')
    assert.equal(new URL(requested[1], base).searchParams.get('where[taxonomy][equals]'), 'taxonomy-id')

    // Cache hit + revalidate purge
    await fetch(`${base}/api/products?locale=fa&page=1`)
    await fetch(`${base}/api/products?locale=fa&page=1`)
    assert.equal(productCalls, 1)

    const body = '{"paths":["/"]}'
    assert.equal((await fetch(`${base}/api/revalidate`, { method: 'POST', body })).status, 401)
    const signature = `sha256=${createHmac('sha256', 'reval').update(body).digest('hex')}`
    assert.equal(
      (await fetch(`${base}/api/revalidate`, { method: 'POST', body, headers: { 'x-eshobe-signature': signature } })).status,
      200,
    )
    await fetch(`${base}/api/products?locale=fa&page=1`)
    assert.equal(productCalls, 2)

    const media = await fetch(`${base}/api/media/file/cup.webp`)
    assert.equal(media.headers.get('content-type'), 'image/webp')
    assert.equal(await media.text(), 'image-data')
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
  } finally {
    proxy.close()
    cms.close()
  }
})
