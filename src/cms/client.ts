import { mapProducts, bodyToText, mediaUrl } from './map'
import { isCurrencyCode } from './format'
import type {
  CheckoutRequestPayload,
  CheckoutResponse,
  CmsOrderReceipt,
  CmsPage,
  CmsProduct,
  CmsTerm,
  Paged,
  PaymentMethodOption,
  SiteDescriptor,
} from './types'
import type { Drink } from '../menu'

export type CmsCategorySummary = {
  id: string
  name: string
  menuOrder: number
}

export type CmsHomeBlockMeta = {
  heading?: string
  intro?: string
  showBuyButton: boolean
  limit?: number
  mode?: string
}

export type CmsAboutContent = {
  title?: string
  paragraphs: string[]
}

export type CmsMenuPayload = {
  site: SiteDescriptor
  locale: string
  drinks: Drink[]
  categories: CmsCategorySummary[]
  stale: boolean
  homeBlock?: CmsHomeBlockMeta
  about?: CmsAboutContent
  heroImageUrl?: string
}

async function fetchJsonWithMeta(path: string): Promise<{ data: unknown; stale: boolean }> {
  const response = await fetch(path, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw new Error(`CMS request failed: ${response.status}`)
  const stale = response.headers.get('x-eshobe-stale') === '1'
  return { data: await response.json(), stale }
}

async function pages<T>(path: string, locale: string): Promise<{ docs: T[]; stale: boolean }> {
  const result: T[] = []
  let stale = false
  for (let page = 1; page <= 100; page++) {
    const query = new URLSearchParams({ locale, page: String(page) })
    const res = await fetchJsonWithMeta(`/api/${path}?${query}`)
    const data = res.data as Paged<T>
    if (res.stale) stale = true
    if (!Array.isArray(data?.docs)) throw new Error('Invalid CMS response')
    result.push(...data.docs)
    if (!data.hasNextPage) return { docs: result, stale }
  }
  throw new Error('Too many CMS pages')
}

function extractHomeBlock(page: CmsPage | null | undefined): CmsHomeBlockMeta | undefined {
  if (!page || !Array.isArray(page.layout)) return undefined
  const grid = page.layout.find((block) => block?.blockType === 'productGrid')
  if (!grid) return undefined
  return {
    heading: typeof grid.heading === 'string' && grid.heading.trim() ? grid.heading.trim() : undefined,
    intro: typeof grid.intro === 'string' && grid.intro.trim() ? grid.intro.trim() : undefined,
    showBuyButton: grid.showBuyButton !== false,
    limit: typeof grid.limit === 'number' && grid.limit > 0 ? Math.min(100, grid.limit) : undefined,
    mode: typeof grid.mode === 'string' ? grid.mode : undefined,
  }
}

function extractAboutContent(page: CmsPage | null | undefined): CmsAboutContent | undefined {
  if (!page) return undefined
  const paragraphs: string[] = []
  if (page.hero?.subheading && page.hero.subheading.trim()) {
    paragraphs.push(page.hero.subheading.trim())
  }
  for (const block of page.layout ?? []) {
    if (!block) continue
    if (block.richText) {
      const text = bodyToText(block.richText)
      if (text) paragraphs.push(...text.split(/\n+/).filter(Boolean))
    }
    if (block.content) {
      const text = bodyToText(block.content)
      if (text) paragraphs.push(...text.split(/\n+/).filter(Boolean))
    }
    if (Array.isArray(block.columns)) {
      for (const col of block.columns as Array<{ richText?: CmsProduct['body'] }>) {
        if (col?.richText) {
          const text = bodyToText(col.richText)
          if (text) paragraphs.push(...text.split(/\n+/).filter(Boolean))
        }
      }
    }
  }
  if (!paragraphs.length && !page.title) return undefined
  return {
    title: page.title?.trim() || undefined,
    paragraphs,
  }
}

async function fetchSlot(slotKey: 'home' | 'about' | 'heroImage', locale: string): Promise<{ bound: boolean; doc: unknown } | null> {
  try {
    const res = await fetchJsonWithMeta(`/api/slot/${slotKey}?${new URLSearchParams({ locale })}`)
    const payload = res.data as { bound?: boolean; doc?: unknown }
    return { bound: Boolean(payload?.bound), doc: payload?.doc ?? null }
  } catch {
    return null
  }
}

/**
 * Reads the site descriptor, published catalogue, POS café taxonomy, and bound content slots.
 */
export async function loadCmsMenu(requestedLocale?: string): Promise<CmsMenuPayload | null> {
  try {
    const siteRes = await fetchJsonWithMeta('/api/site')
    const site = siteRes.data as SiteDescriptor
    if (
      !site ||
      site.contractVersion !== 1 ||
      site.status !== 'active' ||
      !site.media?.origin ||
      !site.store ||
      !isCurrencyCode(site.store.currency)
    ) {
      return null
    }
    const available = Array.isArray(site.availableLocales) && site.availableLocales.length
      ? site.availableLocales
      : [site.defaultLocale || 'fa']
    const locale =
      requestedLocale && available.includes(requestedLocale)
        ? requestedLocale
        : site.defaultLocale || 'fa'

    const productsRes = await pages<CmsProduct>('products', locale)
    let stale = siteRes.stale || productsRes.stale
    let products = productsRes.docs.filter((p) => p._status === undefined || p._status === 'published')
    let categories: CmsCategorySummary[] = []

    if (products.some((p) => p.menuSourceSystem === 'biza_miz')) {
      products = products.filter((p) => p.menuSourceSystem === 'biza_miz')
      const termsRes = await pages<Exclude<CmsTerm, string>>('cafe-menu-categories', locale)
      if (termsRes.stale) stale = true
      const terms = termsRes.docs
      const byId = new Map(terms.map((term) => [term.id, term]))
      for (const product of products) {
        if (product.menuSourceSystem !== 'biza_miz') continue
        product.terms = (product.terms ?? []).map(
          (term) => byId.get(typeof term === 'string' ? term : term.id) ?? term,
        )
      }
      categories = [...terms]
        .filter((t) => Boolean(t.id && (t.name || t.title)))
        .sort(
          (a, b) =>
            (a.menuOrder ?? 0) - (b.menuOrder ?? 0) ||
            (a.menuSourceId ?? a.id ?? '').localeCompare(b.menuSourceId ?? b.id ?? ''),
        )
        .map((t) => ({
          id: String(t.id),
          name: String(t.name ?? t.title),
          menuOrder: t.menuOrder ?? 0,
        }))
    }

    const mappedDrinks = mapProducts(products, site)

    // Optionally resolve bound content slots in parallel (non-fatal if absent)
    const bindings = site.themeRuntime?.bindings
    const [homeSlot, aboutSlot, heroSlot] = await Promise.all([
      bindings?.home ? fetchSlot('home', locale) : Promise.resolve(null),
      bindings?.about ? fetchSlot('about', locale) : Promise.resolve(null),
      bindings?.heroImage ? fetchSlot('heroImage', locale) : Promise.resolve(null),
    ])

    const homeBlock = extractHomeBlock(homeSlot?.doc as CmsPage | null)
    const about = extractAboutContent(aboutSlot?.doc as CmsPage | null)
    const heroImageUrl = mediaUrl(heroSlot?.doc as CmsProduct['image'], site.media.origin)
    const drinks =
      homeBlock?.limit && mappedDrinks.length > homeBlock.limit
        ? mappedDrinks.slice(0, homeBlock.limit)
        : mappedDrinks

    return {
      site,
      locale,
      drinks,
      categories,
      stale,
      homeBlock,
      about,
      heroImageUrl,
    }
  } catch {
    return null
  }
}

/** Fetch active online payment methods eligible for the given basket total (integer minor units). */
export async function fetchPaymentMethods(amount?: number): Promise<PaymentMethodOption[] | null> {
  try {
    const query =
      typeof amount === 'number' && Number.isInteger(amount) && amount >= 0
        ? `?${new URLSearchParams({ amount: String(amount) })}`
        : ''
    const res = await fetch(`/api/payments/methods${query}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return null
    const json = (await res.json()) as { methods?: PaymentMethodOption[] }
    return Array.isArray(json?.methods) ? json.methods : []
  } catch {
    return null
  }
}

export type SubmitCheckoutResult = {
  ok: boolean
  status: number
  data: CheckoutResponse
  retryAfterSeconds?: number
}

/**
 * Submit a café or store cart checkout via same-origin `/api/checkout`.
 * Enforces theme-cafe-menu.md §3.2: a 200 without confirmationUrl or redirectUrl is a failure.
 */
export async function submitCheckout(payload: CheckoutRequestPayload): Promise<SubmitCheckoutResult> {
  const response = await fetch('/api/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  })
  const retryAfterHeader = response.headers.get('retry-after')
  const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : undefined
  let data: CheckoutResponse = {}
  try {
    data = (await response.json()) as CheckoutResponse
  } catch {
    data = {}
  }

  // §3.2: A 200 with no confirmationUrl AND no redirectUrl is a dropped/honeypot response — treat as failure!
  const hasDestination = Boolean(data.confirmationUrl || data.redirectUrl)
  const succeeded = (response.ok || (response.status === 503 && Boolean(data.pending))) && hasDestination

  return {
    ok: succeeded,
    status: response.status,
    data,
    retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
  }
}

export type FetchReceiptResult =
  | { ok: true; order: CmsOrderReceipt }
  | { ok: false; status: number; error?: string; message: string }

/** Load a signed order receipt verified server-side at `/api/receipt/:orderId?r=<sig>`. */
export async function fetchSignedReceipt(
  orderId: string,
  signature: string,
  locale = 'fa',
): Promise<FetchReceiptResult> {
  try {
    const query = new URLSearchParams({ r: signature, locale })
    const response = await fetch(`/api/receipt/${encodeURIComponent(orderId)}?${query}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    const json = (await response.json().catch(() => ({}))) as {
      ok?: boolean
      order?: CmsOrderReceipt
      error?: string
      message?: string
    }
    if (response.ok && json.ok && json.order) {
      return { ok: true, order: json.order }
    }
    return {
      ok: false,
      status: response.status,
      error: json.error,
      message:
        json.message ||
        (response.status === 503
          ? 'نمایش رسید امضاشده روی این سایت پیکربندی نشده است.'
          : 'رسید سفارش پیدا نشد یا امضای آن معتبر نیست.'),
    }
  } catch {
    return {
      ok: false,
      status: 0,
      message: 'ارتباط با سرور برای دریافت رسید برقرار نشد.',
    }
  }
}
