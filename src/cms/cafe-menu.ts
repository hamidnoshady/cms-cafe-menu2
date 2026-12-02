/**
 * Deterministic café menu, modifier, and basket rules mirroring Eshobe CMS
 * (`src/lib/cafe-menu.ts` and `src/lib/cafe-order.ts`).
 *
 * Browser calculations are previews only; checkout re-validates and recalculates
 * all prices server-side against freshly read published products.
 */
import type {
  CmsModifierGroup,
  CmsModifierOption,
  FulfillmentState,
  ModifierChoice,
  ModifierSnapshot,
  OrderPaymentStatus,
  ServiceMode,
} from './types'

export const CAFE_MENU_TAXONOMY = 'cafe_menu_category'
/** POS "no limit" sentinel accepted by CMS; effective max is capped at active options.length. */
export const MAX_MENU_SELECTIONS = 999
export const MAX_MENU_OPTIONS = 100
export const MAX_CART_LINES = 50

export type NormalizedModifierOption = {
  sourceId: string
  label: string
  priceDelta: number
  menuOrder: number
}

export type NormalizedModifierGroup = {
  sourceId: string
  label: string
  minSelections: number
  maxSelections: number
  effectiveMax: number
  menuOrder: number
  options: NormalizedModifierOption[]
}

export function menuSort<
  T extends { menuOrder?: number | null; sourceId?: string | null; id?: string | null },
>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const byOrder = (a.menuOrder ?? 0) - (b.menuOrder ?? 0)
    if (byOrder) return byOrder
    const left = a.sourceId ?? a.id ?? ''
    const right = b.sourceId ?? b.id ?? ''
    return left < right ? -1 : left > right ? 1 : 0
  })
}

/**
 * Normalize CMS modifier groups per theme-cafe-menu.md §2.4:
 * - Drop inactive groups and inactive options
 * - Drop groups with 0 active options
 * - Cap effective maxSelections at active options.length (handling the 999 sentinel)
 * - Sort deterministically by menuOrder then sourceId
 */
export function normalizeModifierGroups(
  groups: readonly CmsModifierGroup[] | null | undefined,
): NormalizedModifierGroup[] {
  if (!Array.isArray(groups) || !groups.length) return []
  const seenGroups = new Set<string>()
  const result: NormalizedModifierGroup[] = []

  for (const group of menuSort<CmsModifierGroup>(groups)) {
    if (group.active === false) continue
    const sourceId = typeof group.sourceId === 'string' ? group.sourceId.trim() : ''
    if (!sourceId || seenGroups.has(sourceId)) continue
    seenGroups.add(sourceId)

    const seenOptions = new Set<string>()
    const options: NormalizedModifierOption[] = []
    for (const option of menuSort<CmsModifierOption>(group.options ?? [])) {
      if (option.active === false) continue
      const optId = typeof option.sourceId === 'string' ? option.sourceId.trim() : ''
      if (!optId || seenOptions.has(optId)) continue
      const delta = option.priceDelta ?? 0
      if (!Number.isSafeInteger(delta)) continue
      seenOptions.add(optId)
      options.push({
        sourceId: optId,
        label: (option.label ?? optId).trim() || optId,
        priceDelta: delta,
        menuOrder: option.menuOrder ?? 0,
      })
      if (options.length >= MAX_MENU_OPTIONS) break
    }

    if (!options.length) continue

    const rawMin = group.minSelections ?? 0
    const rawMax = group.maxSelections ?? 1
    if (
      !Number.isSafeInteger(rawMin) ||
      !Number.isSafeInteger(rawMax) ||
      rawMin < 0 ||
      rawMax < 1 ||
      rawMax > MAX_MENU_SELECTIONS ||
      rawMin > rawMax
    ) {
      continue
    }

    const effectiveMax = Math.min(rawMax, options.length)
    result.push({
      sourceId,
      label: (group.label ?? sourceId).trim() || sourceId,
      minSelections: rawMin,
      maxSelections: rawMax,
      effectiveMax,
      menuOrder: group.menuOrder ?? 0,
      options,
    })
  }

  return result
}

export type ModifierValidationResult =
  | {
      ok: true
      priceDelta: number
      choices: ModifierChoice[]
      snapshots: ModifierSnapshot[]
    }
  | {
      ok: false
      missingGroups: NormalizedModifierGroup[]
    }

/**
 * Validate selected modifier options against active groups, compute signed integer
 * price delta, and produce canonical choices + snapshots.
 */
export function resolveModifierSelection(
  groups: readonly NormalizedModifierGroup[],
  selectedByGroup: Record<string, string[]>,
): ModifierValidationResult {
  const missingGroups: NormalizedModifierGroup[] = []
  const choices: ModifierChoice[] = []
  const snapshots: ModifierSnapshot[] = []
  let priceDelta = 0

  for (const group of groups) {
    const rawIds = selectedByGroup[group.sourceId] ?? []
    const uniqueValidIds: string[] = []
    const optionMap = new Map(group.options.map((o) => [o.sourceId, o]))

    for (const id of rawIds) {
      if (optionMap.has(id) && !uniqueValidIds.includes(id)) {
        uniqueValidIds.push(id)
      }
    }

    // Order chosen optionIds in deterministic option menuOrder
    const orderedIds = group.options
      .map((o) => o.sourceId)
      .filter((id) => uniqueValidIds.includes(id))

    if (orderedIds.length < group.minSelections || orderedIds.length > group.effectiveMax) {
      missingGroups.push(group)
      continue
    }

    if (orderedIds.length > 0) {
      choices.push({ groupId: group.sourceId, optionIds: orderedIds })
      for (const optionId of orderedIds) {
        const option = optionMap.get(optionId)!
        priceDelta += option.priceDelta
        snapshots.push({
          groupSourceId: group.sourceId,
          groupLabel: group.label,
          optionSourceId: option.sourceId,
          optionLabel: option.label,
          priceDelta: option.priceDelta,
          quantity: 1,
        })
      }
    }
  }

  if (missingGroups.length > 0) {
    return { ok: false, missingGroups }
  }

  return { ok: true, priceDelta, choices, snapshots }
}

export function canonicalModifierKey(choices: readonly ModifierChoice[] | undefined): string {
  if (!choices || !choices.length) return ''
  return [...choices]
    .filter((c) => c.optionIds.length > 0)
    .sort((a, b) => (a.groupId < b.groupId ? -1 : a.groupId > b.groupId ? 1 : 0))
    .map((c) => `${c.groupId}=${[...c.optionIds].sort().join(',')}`)
    .join(';')
}

/**
 * Deterministic basket fingerprint matching Eshobe CMS's `cartFingerprint`
 * so `checkoutRequestId` stays identical on retries of the same basket
 * and rotates whenever lines, variations, quantities, or modifiers change.
 */
export function cartFingerprint(
  lines: ReadonlyArray<{
    productId: string
    variation?: string
    quantity: number
    modifiers?: readonly ModifierChoice[]
  }>,
): string {
  const canonical = [...lines]
    .map((line) => ({
      p: line.productId,
      v: line.variation ?? '',
      q: line.quantity,
      m: canonicalModifierKey(line.modifiers),
    }))
    .sort((a, b) =>
      a.p !== b.p
        ? a.p < b.p
          ? -1
          : 1
        : a.v !== b.v
          ? a.v < b.v
            ? -1
            : 1
          : a.m !== b.m
            ? a.m < b.m
              ? -1
              : 1
            : a.q - b.q,
    )
  const source = JSON.stringify(canonical)
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca6b, 0xc2b2ae35]
  let hash = ''
  for (const seed of seeds) {
    let value = seed >>> 0
    for (let index = 0; index < source.length; index += 1) {
      value ^= source.charCodeAt(index)
      value = Math.imul(value, 0x01000193) >>> 0
    }
    hash += value.toString(36).padStart(7, '0')
  }
  return hash
}

const TABLE_TOKEN_RE = /^[A-Za-z0-9._~:/+-]{8,512}$/
const CHECKOUT_REQUEST_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/

/** Shape-only guard for QR table token (never validates table existence). */
export function isTableToken(value: unknown): value is string {
  return typeof value === 'string' && TABLE_TOKEN_RE.test(value)
}

export function isCheckoutRequestId(value: unknown): value is string {
  return typeof value === 'string' && CHECKOUT_REQUEST_ID_RE.test(value)
}

/** Extract opaque Biza table token from `?tableToken=` or legacy `?t=`. */
export function readTableTokenFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search)
    const raw = params.get('tableToken') ?? params.get('t')
    if (!raw) return null
    const trimmed = raw.trim()
    return isTableToken(trimmed) ? trimmed : null
  } catch {
    return null
  }
}

/** Normalize Persian/Arabic digits to ASCII digits and validate Iranian mobile number. */
export function normalizePhoneInput(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s\-()]+/g, '')
    .trim()
}

export function isValidPhone(raw: string): boolean {
  const normalized = normalizePhoneInput(raw)
  return /^0?9\d{9}$/.test(normalized)
}

export const FULFILLMENT_LABELS: Record<FulfillmentState, { fa: string; en: string }> = {
  awaiting_approval: { fa: 'در انتظار تأیید کافه', en: 'Awaiting café approval' },
  accepted: { fa: 'پذیرفته شد', en: 'Accepted' },
  preparing: { fa: 'در حال آماده‌سازی', en: 'Preparing' },
  ready: { fa: 'آمادهٔ تحویل', en: 'Ready for pickup' },
  served: { fa: 'تحویل شد', en: 'Served' },
  rejected: { fa: 'سفارش پذیرفته نشد', en: 'Order rejected' },
  cancelled: { fa: 'لغو شد', en: 'Cancelled' },
}

export const PAYMENT_STATUS_LABELS: Record<OrderPaymentStatus, { fa: string; en: string }> = {
  pending: { fa: 'در انتظار پرداخت', en: 'Pending payment' },
  paid: { fa: 'پرداخت شده', en: 'Paid' },
  cancelled: { fa: 'لغو شده', en: 'Cancelled' },
  refunded: { fa: 'بازگشت وجه انجام شد', en: 'Refunded' },
}

export const SERVICE_MODE_LABELS: Record<ServiceMode, { fa: string; en: string }> = {
  dine_in: { fa: 'حضوری (سر میز)', en: 'Dine-in (at table)' },
  takeaway: { fa: 'بیرون‌بر', en: 'Takeaway' },
}

export const TERMINAL_FULFILLMENT_STATES: ReadonlySet<FulfillmentState> = new Set([
  'served',
  'rejected',
  'cancelled',
])

export function isValidHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const parsed = new URL(url, 'https://example.invalid')
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}
