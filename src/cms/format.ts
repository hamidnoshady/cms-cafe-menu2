/**
 * Formatting & CSS token helpers mirroring `@eshobe/site-runtime`
 * (THEME_API.md §9–§10 & THEME_SETTINGS_STANDARD.md).
 */
import type { CurrencyCode, ResponsiveFontSizeValue, SiteTheme, ThemeRuntimeSettings } from './types'

export const currencies: Record<
  CurrencyCode,
  { code: CurrencyCode; minorDigits: number; unit: { fa: string; en: string } }
> = {
  IRT: { code: 'IRT', minorDigits: 0, unit: { fa: 'تومان', en: 'Toman' } },
  IRR: { code: 'IRR', minorDigits: 0, unit: { fa: 'ریال', en: 'IRR' } },
  USD: { code: 'USD', minorDigits: 2, unit: { fa: 'دلار', en: '$' } },
  EUR: { code: 'EUR', minorDigits: 2, unit: { fa: 'یورو', en: '€' } },
}

export const isCurrencyCode = (value: unknown): value is CurrencyCode =>
  typeof value === 'string' && Object.hasOwn(currencies, value)

const intlLocale = (locale: string) => (locale === 'fa' ? 'fa-IR' : 'en-US')

export function formatNumber(value: number, locale = 'fa'): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value)
}

/** Phone / postal codes keep their leading zero — never use formatNumber. */
export function toLocaleDigits(value: string, locale = 'fa'): string {
  if (locale !== 'fa') return value
  return value.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
}

/** Integer minor units → localized string with the site's unit word. */
export function formatPrice(minor: number, currency: CurrencyCode, locale = 'fa'): string {
  const info = currencies[currency] ?? currencies.IRT
  const major = minor / 10 ** info.minorDigits
  const number = new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: info.minorDigits,
    maximumFractionDigits: info.minorDigits,
  }).format(major)
  const unit = locale === 'fa' ? info.unit.fa : info.unit.en
  return `${number} ${unit}`
}

/** Signed modifier price delta (e.g. +۲۰٬۰۰۰ تومان, -۵٬۰۰۰ تومان). */
export function formatSignedPriceDelta(minor: number, currency: CurrencyCode, locale = 'fa'): string {
  if (minor === 0) return locale === 'fa' ? 'رایگان' : 'Free'
  const sign = minor > 0 ? '+' : '−'
  return `${sign}${formatPrice(Math.abs(minor), currency, locale)}`
}

/** Shamsi on fa, Gregorian on en, fixed Asia/Tehran timezone. */
export function formatDate(
  date: string | number | Date,
  locale = 'fa',
  options: Intl.DateTimeFormatOptions = {},
): string {
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) return ''
  const hasFieldOptions =
    options.year !== undefined ||
    options.month !== undefined ||
    options.day !== undefined ||
    options.weekday !== undefined ||
    options.hour !== undefined ||
    options.minute !== undefined ||
    options.second !== undefined
  const resolvedOptions: Intl.DateTimeFormatOptions = hasFieldOptions
    ? { timeZone: 'Asia/Tehran', ...options }
    : { dateStyle: 'long', timeZone: 'Asia/Tehran', ...options }
  return new Intl.DateTimeFormat(intlLocale(locale), resolvedOptions).format(parsed)
}

export const dirFor = (locale: string): 'rtl' | 'ltr' => (locale === 'fa' ? 'rtl' : 'ltr')

/** Default locale has no prefix: localeHref('/about','en','fa') → '/en/about'. */
export function localeHref(path: string, locale: string, defaultLocale: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  if (locale === defaultLocale) return normalized
  return `/${locale}${normalized === '/' ? '' : normalized}`
}

/* ------------------------------------------------------------------ */
/* Theme tokens & responsive typography → CSS (THEME_API.md §9, §17b) */
/* ------------------------------------------------------------------ */

const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)

/** WCAG luminance threshold 0.179 → readable black/white foreground. */
export function readableOn(hex: string): string {
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  const rgb = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
  const linear = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  return luminance > 0.179 ? '#000000' : '#ffffff'
}

const radiusMap: Record<string, string> = {
  none: '0',
  sm: '0.25rem',
  md: '0.625rem',
  lg: '1rem',
}

/**
 * Convert site theme tokens to CSS variables. Non-hex values are dropped (no CSS injection).
 * When `applyColors` is true, also overrides Daneh's espresso/copper/paper palette tokens.
 */
export function themeCss(
  theme: SiteTheme | null | undefined,
  { applyColors = false }: { applyColors?: boolean } = {},
): string {
  if (!theme) return ''
  const body: string[] = []
  if (isHexColor(theme.primary)) {
    const fg = readableOn(theme.primary)
    body.push(`--primary:${theme.primary};--primary-foreground:${fg}`)
    if (applyColors) {
      body.push(`--coffee:${theme.primary};--coffee-deep:${theme.primary}`)
    }
  }
  if (isHexColor(theme.accent)) {
    const fg = readableOn(theme.accent)
    body.push(`--accent:${theme.accent};--accent-foreground:${fg}`)
    if (applyColors) {
      body.push(`--copper:${theme.accent}`)
    }
  }
  if (theme.radius && radiusMap[theme.radius]) body.push(`--radius:${radiusMap[theme.radius]}`)
  const lineHeight =
    typeof theme.lineHeight === 'number' && theme.lineHeight >= 1.4 && theme.lineHeight <= 2.4
      ? theme.lineHeight
      : 1.8
  body.push(`--line-height:${lineHeight}`)
  const light: string[] = []
  if (isHexColor(theme.background)) {
    light.push(`--background:${theme.background}`)
    if (applyColors) light.push(`--bg:${theme.background}`)
  }
  if (isHexColor(theme.foreground)) {
    light.push(`--foreground:${theme.foreground}`)
    if (applyColors) light.push(`--ink:${theme.foreground}`)
  }
  const parts: string[] = []
  if (body.length) parts.push(`body{${body.join(';')};}`)
  if (light.length) parts.push(`html:not([data-theme='dark']) body{${light.join(';')};}`)
  return parts.join('')
}

const isFinitePx = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

/**
 * Safe responsive typography CSS emitter mirroring Eshobe CMS's `responsiveFontSizeCss`
 * (THEME_API.md §17b & THEME_SETTINGS_STANDARD.md §3).
 * Uses Desktop >= 1024px, Tablet <= 1023px, Mobile <= 767px and strict numeric validation.
 */
export function responsiveFontSizeCss(
  cssVar: string,
  value: ResponsiveFontSizeValue | null | undefined,
  bounds: { min: number; max: number },
): string {
  if (!value || typeof value !== 'object') return ''
  if (!/^--[a-z][a-z0-9-]*$/.test(cssVar)) return ''
  const parts: string[] = []
  const desktop = isFinitePx(value.desktop, bounds.min, bounds.max) ? value.desktop : null
  const tablet = isFinitePx(value.tablet, bounds.min, bounds.max) ? value.tablet : desktop
  const mobile = isFinitePx(value.mobile, bounds.min, bounds.max) ? value.mobile : tablet
  if (desktop !== null) parts.push(`:root{${cssVar}:${desktop}px;}`)
  if (tablet !== null && tablet !== desktop) {
    parts.push(`@media (max-width:1023px){:root{${cssVar}:${tablet}px;}}`)
  }
  if (mobile !== null && mobile !== tablet) {
    parts.push(`@media (max-width:767px){:root{${cssVar}:${mobile}px;}}`)
  }
  if (value.locales && typeof value.locales === 'object') {
    for (const loc of ['fa', 'en'] as const) {
      const override = value.locales[loc]
      if (!override || typeof override !== 'object') continue
      const ld = isFinitePx(override.desktop, bounds.min, bounds.max) ? override.desktop : null
      const lt = isFinitePx(override.tablet, bounds.min, bounds.max) ? override.tablet : ld
      const lm = isFinitePx(override.mobile, bounds.min, bounds.max) ? override.mobile : lt
      if (ld !== null) parts.push(`:root[lang="${loc}"]{${cssVar}:${ld}px;}`)
      if (lt !== null && lt !== ld) {
        parts.push(`@media (max-width:1023px){:root[lang="${loc}"]{${cssVar}:${lt}px;}}`)
      }
      if (lm !== null && lm !== lt) {
        parts.push(`@media (max-width:767px){:root[lang="${loc}"]{${cssVar}:${lm}px;}}`)
      }
    }
  }
  return parts.join('')
}

/** Combine site theme tokens + responsive typography runtime settings into one safe CSS string. */
export function buildSiteRuntimeCss(
  theme: SiteTheme | null | undefined,
  settings: ThemeRuntimeSettings | null | undefined,
): string {
  const chunks: string[] = []
  const applyColors = Boolean(settings?.applySiteColors)
  const baseCss = themeCss(theme, { applyColors })
  if (baseCss) chunks.push(baseCss)
  if (settings?.titleSize) {
    const css = responsiveFontSizeCss('--daneh-title-size', settings.titleSize, { min: 20, max: 72 })
    if (css) chunks.push(`${css}\n.hero h1{font-size:var(--daneh-title-size);}`)
  }
  if (settings?.headingSize) {
    const css = responsiveFontSizeCss('--daneh-heading-size', settings.headingSize, { min: 14, max: 48 })
    if (css) chunks.push(`${css}\n.section-heading h2{font-size:var(--daneh-heading-size);}`)
  }
  if (settings?.bodySize) {
    const css = responsiveFontSizeCss('--daneh-body-size', settings.bodySize, { min: 12, max: 24 })
    if (css) chunks.push(`${css}\n.product-description p,.info-view p{font-size:var(--daneh-body-size);}`)
  }
  return chunks.filter(Boolean).join('\n')
}
