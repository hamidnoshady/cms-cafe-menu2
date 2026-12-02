/**
 * CMS product → local `Drink` mapping (THEME_API.md §6–§7, theme-cafe-menu.md §2).
 *
 * Translates CMS products, variations, POS categories, availability, and active
 * modifier groups into the theme's `Drink` model while preserving Daneh's aesthetic.
 */
import type { Drink, DrinkSize, SizeOption } from '../menu'
import { normalizeModifierGroups } from './cafe-menu'
import type { CmsMedia, CmsProduct, CmsTerm, LexicalNode, SiteDescriptor } from './types'

const toAsciiDigits = (value: string) =>
  value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))

/** Lexical rich text → plain text (paragraphs/lists become newlines). */
export function lexicalToText(node: LexicalNode | null | undefined): string {
  if (!node) return ''
  if (node.type === 'text' && typeof node.text === 'string') return node.text
  const children = (node.children ?? []).map(lexicalToText).filter(Boolean)
  const text = children.join('')
  if (['paragraph', 'heading', 'listitem', 'quote'].includes(node.type ?? '')) {
    return text ? `${text}\n` : ''
  }
  if (node.type === 'list') return text
  return text
}

export function bodyToText(body: CmsProduct['body']): string {
  if (!body?.root) return ''
  return lexicalToText(body.root).replace(/\n{3,}/g, '\n\n').trim()
}

function termText(term: CmsTerm): string {
  if (typeof term === 'string') return term
  return `${term.slug ?? ''} ${term.name ?? ''} ${term.title ?? ''}`.trim()
}

function attributeValue(product: CmsProduct, keys: string[]): string {
  for (const attribute of product.attributes ?? []) {
    const key = (attribute.key ?? '').toLowerCase()
    if (keys.includes(key)) {
      const value = attribute.options?.[0]?.value
      if (value) return value
    }
  }
  return ''
}

function attributeValuesText(product: CmsProduct): string {
  const parts: string[] = []
  for (const attribute of product.attributes ?? []) {
    parts.push(attribute.key ?? '', attribute.name ?? '')
    for (const option of attribute.options ?? []) parts.push(option.value ?? '')
  }
  return parts.join(' ')
}

export function inferCategory(product: CmsProduct): Drink['category'] {
  const haystacks = [
    ...(product.terms ?? []).map(termText),
    attributeValue(product, ['category', 'دسته', 'دسته‌بندی']),
    product.slug ?? '',
  ]
  const text = haystacks.join(' ').toLowerCase()
  if (text.includes('signature') || text.includes('ویژه')) return 'signature'
  if (text.includes('other') || text.includes('non-coffee') || text.includes('بدون')) return 'other'
  if (text.includes('classic') || text.includes('کلاسیک')) return 'classic'
  return 'classic'
}

export function inferCold(product: CmsProduct): boolean {
  const text = [
    ...(product.terms ?? []).map(termText),
    attributeValue(product, ['temperature', 'serving', 'دما', 'نوع سرو']),
    attributeValuesText(product),
  ]
    .join(' ')
    .toLowerCase()
  return text.includes('cold') || text.includes('سرد') || text.includes('یخ')
}

export function inferEnglish(product: CmsProduct): string {
  const fromAttribute = attributeValue(product, ['english', 'en', 'نام انگلیسی'])
  if (fromAttribute) return fromAttribute
  const slug = product.slug ?? ''
  // Ignore auto-generated POS slugs like `cafe-item-209392d0...`
  if (/^cafe-item-[0-9a-f-]+$/i.test(slug)) return ''
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return slug
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  }
  return ''
}

function inferSizeId(
  label: string,
  key: string,
  attributeValues: Record<string, string | null | undefined> | null | undefined,
  index: number,
  total: number,
): DrinkSize {
  const text = [label, key, ...Object.values(attributeValues ?? {})]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  if (/(^|\b)s(\b|$)|کوچک|small/.test(text)) return 'S'
  if (/(^|\b)m(\b|$)|متوسط|medium/.test(text)) return 'M'
  if (/(^|\b)l(\b|$)|بزرگ|large/.test(text)) return 'L'
  if (total === 1) return 'one'
  return key || `size-${index + 1}`
}

function inferMl(
  label: string,
  attributeValues: Record<string, string | null | undefined> | null | undefined,
  _sizeId: DrinkSize,
): number | undefined {
  const text = toAsciiDigits([label, ...Object.values(attributeValues ?? {})].filter(Boolean).join(' '))
  const match = text.match(/\d{2,4}/)
  if (match) return Number(match[0])
  return undefined
}

export function mediaUrl(media: CmsMedia | string | null | undefined, origin: string): string | undefined {
  if (!media || typeof media === 'string') return undefined
  const url = media.sizes?.medium?.url ?? media.url
  if (!url) return undefined
  try {
    const resolved = new URL(url, origin)
    if (resolved.pathname.startsWith('/api/media/file/')) return `${resolved.pathname}${resolved.search}`
    return resolved.protocol === 'https:' || resolved.protocol === 'http:' ? resolved.toString() : undefined
  } catch {
    return undefined
  }
}

/** Match the café menu's stock decision (theme-cafe-menu.md §2.6); unknown tracked inventory fails closed. */
export function availability(item: {
  menuAvailability?: string | null
  trackInventory?: boolean | null
  inventory?: number | null
}): 'available' | 'sold_out' | 'unavailable' {
  if (item.menuAvailability === 'sold_out') return 'sold_out'
  if (item.menuAvailability && item.menuAvailability !== 'available') return 'unavailable'
  if (item.trackInventory) {
    if (!Number.isSafeInteger(item.inventory) || Number(item.inventory) < 0) return 'unavailable'
    if (item.inventory === 0) return 'sold_out'
  }
  return 'available'
}

export function hasRequiredModifiers(product: CmsProduct): boolean {
  const normalized = normalizeModifierGroups(product.modifierGroups)
  if (normalized.some((group) => group.minSelections > 0)) return true
  // Also fail closed if a raw active required group has zero valid options
  return (product.modifierGroups ?? []).some(
    (group) => group.active !== false && (group.minSelections ?? 0) > 0,
  )
}

export function mapProductToDrink(
  product: CmsProduct,
  site: Pick<SiteDescriptor, 'media'>,
): Drink | null {
  const type = product.productType ?? 'simple'
  if (type === 'grouped' || type === 'external') return null
  if (!product.title || !product.slug) return null
  if (!Number.isInteger(product.price) || product.price < 0) return null

  const origin = site.media?.origin ?? ''
  const image =
    mediaUrl(product.image, origin) ??
    mediaUrl((product.gallery ?? [])[0] as CmsMedia | undefined, origin)

  let sizes: SizeOption[]
  const variations = (product.variations ?? []).filter((v) => v.active !== false)
  if (type === 'variable') {
    if (!variations.length) return null
    const usedIds = new Set<string>()
    sizes = variations.map((variation, index) => {
      const label = variation.label ?? variation.key ?? ''
      let id = inferSizeId(label, variation.key ?? '', variation.attributeValues, index, variations.length)
      if (usedIds.has(id)) id = variation.key || `variation-${index + 1}`
      if (usedIds.has(id)) id = `variation-${index + 1}`
      usedIds.add(id)
      return {
        id,
        ml: inferMl(label, variation.attributeValues, id),
        price: variation.price,
        label: label || undefined,
        variationKey: variation.key ?? undefined,
        availability: availability(variation),
      }
    })
  } else {
    sizes = [{ id: 'one', price: product.price }]
  }
  if (!sizes.length || sizes.some((s) => !Number.isInteger(s.price) || s.price < 0)) return null

  const summary = (product.summary ?? '').trim()
  const description = bodyToText(product.body) || summary
  const modifierGroups = normalizeModifierGroups(product.modifierGroups)
  const resolvedTerms = (product.terms ?? []).filter(
    (term): term is Exclude<CmsTerm, string> => typeof term !== 'string' && !!(term.name || term.title),
  )
  const primaryTerm = resolvedTerms.sort((a, b) => (a.menuOrder ?? 0) - (b.menuOrder ?? 0))[0]

  // If a raw required modifier group exists with 0 valid options, mark product unavailable so checkout cannot fail silently
  const rawRequiredCount = (product.modifierGroups ?? []).filter(
    (g) => g.active !== false && (g.minSelections ?? 0) > 0,
  ).length
  const normalizedRequiredCount = modifierGroups.filter((g) => g.minSelections > 0).length
  const baseAvailability = availability(product)
  const finalAvailability =
    rawRequiredCount > normalizedRequiredCount && baseAvailability === 'available'
      ? 'unavailable'
      : baseAvailability

  return {
    id: product.id,
    cmsId: product.id,
    availability: finalAvailability,
    requiresModifiers: hasRequiredModifiers(product),
    hasModifiers: modifierGroups.length > 0,
    modifierGroups,
    cmsCategory: (primaryTerm?.name ?? primaryTerm?.title) ?? undefined,
    cmsCategoryId: primaryTerm?.id ?? primaryTerm?.menuSourceId ?? primaryTerm?.slug ?? undefined,
    cmsCategoryOrder: primaryTerm?.menuOrder ?? undefined,
    menuOrder: product.menuOrder ?? 0,
    isPosManaged: product.menuSourceSystem === 'biza_miz',
    name: product.title,
    english: inferEnglish(product),
    category: inferCategory(product),
    ingredients: summary || attributeValue(product, ['ingredients', 'ترکیبات']),
    description,
    cold: inferCold(product),
    sizes,
    image,
  }
}

export function mapProducts(
  products: CmsProduct[],
  site: Pick<SiteDescriptor, 'media'>,
): Drink[] {
  const seen = new Set<string>()
  const drinks: Drink[] = []
  const categoryOrder = (product: CmsProduct) => {
    const terms = (product.terms ?? []).filter((term): term is Exclude<CmsTerm, string> => typeof term !== 'string')
    return terms.length ? Math.min(...terms.map((term) => term.menuOrder ?? 0)) : Number.MAX_SAFE_INTEGER
  }
  const ordered = [...products].sort(
    (a, b) =>
      categoryOrder(a) - categoryOrder(b) ||
      (a.menuOrder ?? 0) - (b.menuOrder ?? 0) ||
      (a.menuSourceId ?? a.id).localeCompare(b.menuSourceId ?? b.id),
  )
  for (const product of ordered) {
    const drink = mapProductToDrink(product, site)
    if (!drink || seen.has(drink.id)) continue
    seen.add(drink.id)
    drinks.push(drink)
  }
  return drinks
}
