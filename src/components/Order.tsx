import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Coffee,
  CreditCard,
  Flame,
  Loader2,
  Minus,
  Plus,
  ReceiptText,
  ShoppingBag,
  Snowflake,
  Trash2,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react'
import { numberFA, sizeName, sizeLabel, type Drink, type DrinkSize } from '../menu'
import { MAX_QUANTITY, itemKey, resolveItem, type CartItem, type Receipt } from '../order'
import {
  cartFingerprint,
  isValidHttpUrl,
  isValidPhone,
  normalizePhoneInput,
  resolveModifierSelection,
} from '../cms/cafe-menu'
import { fetchPaymentMethods, submitCheckout } from '../cms/client'
import {
  currencies,
  formatNumber,
  formatPrice,
  formatSignedPriceDelta,
} from '../cms/format'
import { useMoney } from '../cms/money-context'
import type {
  CurrencyCode,
  ModifierChoice,
  ModifierSnapshot,
  PaymentChoice,
  PaymentMethodOption,
  ServiceMode,
} from '../cms/types'
import { BeanMark } from './Brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'

export function Price({ value, currency: override }: { value: number; currency?: CurrencyCode }) {
  const money = useMoney()
  const currency = override ?? money.currency
  const formatted = formatPrice(value, currency, money.locale)
  const unit = currencies[currency].unit[money.locale === 'fa' ? 'fa' : 'en']
  return (
    <span className="price">
      {formatted.slice(0, -unit.length).trimEnd()} <small>{unit}</small>
    </span>
  )
}

function Stepper({
  quantity,
  onChange,
  max = MAX_QUANTITY,
  name,
}: {
  quantity: number
  onChange: (value: number) => void
  max?: number
  name: string
}) {
  const { locale } = useMoney()
  const isFa = locale !== 'en'
  return (
    <div
      className="stepper"
      dir="ltr"
      role="group"
      aria-label={isFa ? `تعداد ${name}` : `Quantity for ${name}`}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="stepper-btn"
        aria-label={isFa ? `کم کردن تعداد ${name}` : `Decrease ${name} quantity`}
        disabled={quantity <= 1}
        onClick={() => onChange(quantity - 1)}
      >
        <Minus />
      </Button>
      <output aria-live="polite" aria-atomic="true" key={quantity}>
        {formatNumber(quantity, locale)}
      </output>
      <Button
        variant="ghost"
        size="icon-sm"
        className="stepper-btn"
        aria-label={isFa ? `زیاد کردن تعداد ${name}` : `Increase ${name} quantity`}
        disabled={quantity >= max}
        onClick={() => onChange(quantity + 1)}
      >
        <Plus />
      </Button>
    </div>
  )
}

export type AddToCartPayload = {
  sizeId: DrinkSize
  quantity: number
  modifiers: ModifierChoice[]
  modifierSnapshots: ModifierSnapshot[]
  modifierDelta: number
}

export function ProductView({
  drink,
  initialSize,
  cart,
  onAdd,
  onCart,
  stale = false,
  showBuyButton = true,
}: {
  stale?: boolean
  showBuyButton?: boolean
  drink: Drink
  initialSize: DrinkSize
  cart: CartItem[]
  onAdd: (payload: AddToCartPayload) => void
  onCart: () => void
}) {
  const { currency, locale } = useMoney()
  const isFa = locale !== 'en'
  const [sizeId, setSizeId] = useState(initialSize)
  const [qty, setQty] = useState(1)
  const [selectedMods, setSelectedMods] = useState<Record<string, string[]>>({})

  const size = drink.sizes.find((s) => s.id === sizeId) ?? drink.sizes[0]
  const modifierGroups = drink.modifierGroups ?? []

  const modResult = useMemo(
    () => resolveModifierSelection(modifierGroups, selectedMods),
    [modifierGroups, selectedMods],
  )

  const modifierDelta = modResult.ok ? modResult.priceDelta : 0
  const unitPrice = Math.max(0, size.price + modifierDelta)

  const unavailable =
    (drink.availability && drink.availability !== 'available') ||
    (size.availability && size.availability !== 'available')
  const needsRequiredMods = !modResult.ok
  const blocked = Boolean(unavailable || stale)

  const candidateKey = itemKey({
    drinkId: drink.id,
    sizeId: size.id,
    modifiers: modResult.ok ? modResult.choices : undefined,
  })
  const existingQty = cart.find((i) => itemKey(i) === candidateKey)?.quantity || 0
  const remaining = MAX_QUANTITY - existingQty
  const quantity = Math.min(qty, Math.max(1, remaining))

  function toggleModifierOption(groupId: string, optionId: string, minSel: number, effectiveMax: number) {
    setSelectedMods((prev) => {
      const current = prev[groupId] ?? []
      const exists = current.includes(optionId)
      if (effectiveMax === 1) {
        if (exists) {
          return minSel === 0 ? { ...prev, [groupId]: [] } : prev
        }
        return { ...prev, [groupId]: [optionId] }
      }
      if (exists) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) }
      }
      if (current.length >= effectiveMax) return prev
      return { ...prev, [groupId]: [...current, optionId] }
    })
  }

  return (
    <>
      <div className="drawer-scroll product-view" key={drink.id}>
        <div className="panel-kicker">
          <span className="tiny-dot" />
          {isFa ? 'جزئیات نوشیدنی' : 'Drink Details'}
        </div>
        <div className="product-intro">
          <div>
            <h2 id="drawer-title">{drink.name}</h2>
            {drink.english && (
              <p className="english-sub" lang="en" dir="ltr">
                {drink.english}
              </p>
            )}
          </div>
          {drink.image && <img src={drink.image} alt="" width="72" height="72" />}
        </div>
        <div className="detail-price">
          <small>{isFa ? 'قیمت یک فنجان' : 'Unit price'}</small>
          <Price value={unitPrice} />
        </div>
        <div className="product-description">
          <h3>{isFa ? 'درباره‌ی نوشیدنی' : 'About this drink'}</h3>
          <p>{drink.description || drink.ingredients}</p>
          <div className="detail-tags">
            <Badge variant={drink.cold ? 'cold' : 'warm'}>
              {drink.cold ? <Snowflake /> : <Flame />}
              {drink.cold ? (isFa ? 'سرد' : 'Cold') : isFa ? 'گرم' : 'Hot'}
            </Badge>
            {size.ml != null && (
              <Badge variant="default">
                {formatNumber(size.ml, locale)} {isFa ? 'میلی‌لیتر' : 'ml'}
              </Badge>
            )}
            {drink.availability === 'sold_out' && (
              <Badge variant="default">{isFa ? 'تمام شد' : 'Sold out'}</Badge>
            )}
          </div>
        </div>

        {drink.sizes.length > 1 ? (
          <fieldset className="size-picker">
            <legend>{isFa ? 'اندازه‌ی فنجان' : 'Cup size'}</legend>
            <div className="size-options">
              {drink.sizes.map((option) => (
                <label key={option.id} className={size.id === option.id ? 'chosen' : ''}>
                  <input
                    type="radio"
                    name="drink-size"
                    value={option.id}
                    checked={size.id === option.id}
                    disabled={option.availability !== undefined && option.availability !== 'available'}
                    onChange={() => {
                      setSizeId(option.id)
                      setQty(1)
                    }}
                  />
                  {option.id === 'S' || option.id === 'M' || option.id === 'L' ? (
                    <span lang="en">{option.id}</span>
                  ) : null}
                  {sizeLabel(option, locale)}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <p className="one-size-note">
            <Coffee size={16} />
            {isFa ? 'این نوشیدنی در یک اندازه سرو می‌شود.' : 'Served in one standard size.'}
          </p>
        )}

        {/* Active CMS Modifier Groups (theme-cafe-menu.md §2.4) */}
        {modifierGroups.length > 0 && (
          <div className="modifier-groups">
            {modifierGroups.map((group) => {
              const chosen = selectedMods[group.sourceId] ?? []
              const isRequired = group.minSelections > 0
              const satisfied = chosen.length >= group.minSelections
              const isSingle = group.effectiveMax === 1
              const ruleText = isRequired
                ? group.minSelections === group.effectiveMax
                  ? isFa
                    ? `ضروری · انتخاب ${formatNumber(group.minSelections, locale)} مورد`
                    : `Required · pick ${group.minSelections}`
                  : isFa
                    ? `ضروری · ${formatNumber(group.minSelections, locale)} تا ${formatNumber(group.effectiveMax, locale)} مورد`
                    : `Required · ${group.minSelections}–${group.effectiveMax}`
                : group.effectiveMax < group.options.length
                  ? isFa
                    ? `اختیاری · حداکثر ${formatNumber(group.effectiveMax, locale)} مورد`
                    : `Optional · up to ${group.effectiveMax}`
                  : isFa
                    ? 'اختیاری'
                    : 'Optional'

              return (
                <fieldset
                  key={group.sourceId}
                  className={`modifier-group${isRequired && !satisfied ? ' needs-choice' : ''}`}
                >
                  <legend className="modifier-legend">
                    <span>{group.label}</span>
                    <small className={isRequired ? 'req-tag' : 'opt-tag'}>{ruleText}</small>
                  </legend>
                  <div
                    className="modifier-options"
                    role={isSingle ? 'radiogroup' : 'group'}
                    aria-label={group.label}
                  >
                    {group.options.map((opt) => {
                      const checked = chosen.includes(opt.sourceId)
                      const limitReached = !isSingle && !checked && chosen.length >= group.effectiveMax
                      return (
                        <button
                          key={opt.sourceId}
                          type="button"
                          role={isSingle ? 'radio' : 'checkbox'}
                          aria-checked={checked}
                          disabled={limitReached || blocked}
                          className={`modifier-option${checked ? ' selected' : ''}`}
                          onClick={() =>
                            toggleModifierOption(
                              group.sourceId,
                              opt.sourceId,
                              group.minSelections,
                              group.effectiveMax,
                            )
                          }
                        >
                          <span className="modifier-check" aria-hidden="true">
                            {checked ? <Check size={13} strokeWidth={2.5} /> : null}
                          </span>
                          <span className="modifier-label">{opt.label}</span>
                          <span className="modifier-delta">
                            {formatSignedPriceDelta(opt.priceDelta, currency, locale)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              )
            })}
          </div>
        )}
      </div>

      {showBuyButton && (
        <div className="drawer-footer">
          <div className="qty-row">
            <span>{isFa ? 'تعداد سفارش' : 'Quantity'}</span>
            <Stepper quantity={quantity} max={remaining} onChange={setQty} name={drink.name} />
          </div>
          {blocked ? (
            <p className="limit-note" role="status">
              {stale
                ? isFa
                  ? 'به‌روزرسانی منو ناموفق بود؛ برای سفارش اتصال را بررسی کنید.'
                  : 'Menu refresh failed; please check your connection.'
                : drink.availability === 'sold_out' || size.availability === 'sold_out'
                  ? isFa
                    ? 'این نوشیدنی در حال حاضر تمام شده است.'
                    : 'This drink is currently sold out.'
                  : isFa
                    ? 'این نوشیدنی در حال حاضر موجود نیست.'
                    : 'This drink is currently unavailable.'}
            </p>
          ) : remaining === 0 ? (
            <>
              <p className="limit-note">
                {isFa
                  ? 'حداکثر تعداد این نوشیدنی در سفارش انتخاب شده است.'
                  : 'Maximum quantity reached for this item.'}
              </p>
              <Button className="primary-action w-full" size="lg" onClick={onCart}>
                {isFa ? 'مشاهده سفارش من' : 'View my order'}
                <ArrowLeft className="dir-arrow" />
              </Button>
            </>
          ) : (
            <>
              {needsRequiredMods && (
                <p className="limit-note required-hint" role="status">
                  {isFa
                    ? `لطفاً گزینه‌های ضروری (${modResult.missingGroups.map((g) => g.label).join('، ')}) را انتخاب کنید.`
                    : `Please select required options: ${modResult.missingGroups.map((g) => g.label).join(', ')}.`}
                </p>
              )}
              <Button
                className="primary-action w-full"
                size="lg"
                disabled={needsRequiredMods}
                onClick={() => {
                  if (!modResult.ok) return
                  onAdd({
                    sizeId: size.id,
                    quantity,
                    modifiers: modResult.choices,
                    modifierSnapshots: modResult.snapshots,
                    modifierDelta: modResult.priceDelta,
                  })
                }}
              >
                <span>
                  <ShoppingBag />
                  {isFa ? 'افزودن به سفارش' : 'Add to order'}
                </span>
                <Price value={unitPrice * quantity} />
              </Button>
            </>
          )}
        </div>
      )}
    </>
  )
}

export function CartView({
  cart,
  lastReceipt,
  catalog,
  onUpdate,
  onRemove,
  onClose,
  onConfirmLocal,
  onCmsOrderSuccess,
  onReceipt,
  stale = false,
  isCms = false,
  tableToken = null,
  initialPaymentMethods = [],
}: {
  stale?: boolean
  isCms?: boolean
  tableToken?: string | null
  initialPaymentMethods?: PaymentMethodOption[]
  cart: CartItem[]
  lastReceipt: boolean
  catalog: Drink[]
  onUpdate: (key: string, quantity: number) => void
  onRemove: (key: string) => void
  onClose: () => void
  onConfirmLocal: () => void
  onCmsOrderSuccess?: (confirmationUrl: string) => void
  onReceipt: () => void
}) {
  const { locale } = useMoney()
  const isFa = locale !== 'en'
  const hasTable = Boolean(tableToken)
  const count = cart.reduce((sum, item) => sum + item.quantity, 0)
  const total = cart.reduce((sum, line) => sum + resolveItem(line, catalog).unitPrice * line.quantity, 0)

  // Café checkout state (only active when connected to Eshobe CMS)
  const [serviceMode, setServiceMode] = useState<ServiceMode>(hasTable ? 'dine_in' : 'takeaway')
  const [methods, setMethods] = useState<PaymentMethodOption[]>(initialPaymentMethods)
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>(
    initialPaymentMethods.length > 0 ? 'online' : 'counter',
  )
  const [gateway, setGateway] = useState<string>(initialPaymentMethods[0]?.id ?? '')
  const [guestName, setGuestName] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [guestNote, setGuestNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  // Keep dine_in unselected if tableToken isn't present
  useEffect(() => {
    if (!hasTable && serviceMode === 'dine_in') setServiceMode('takeaway')
  }, [hasTable, serviceMode])

  // Refresh eligible online payment methods for the current basket total
  useEffect(() => {
    if (!isCms || !cart.length) return
    let cancelled = false
    void fetchPaymentMethods(total).then((fresh) => {
      if (cancelled || !fresh) return
      setMethods(fresh)
      if (!fresh.length && paymentChoice === 'online') {
        setPaymentChoice('counter')
        setGateway('')
      } else if (fresh.length && !fresh.some((m) => m.id === gateway)) {
        setGateway(fresh[0].id)
      }
    })
    return () => {
      cancelled = true
    }
  }, [isCms, total, cart.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // Idempotency key per basket composition (theme-cafe-menu.md §3)
  const requestIdRef = useRef<string>('')
  const basketKey = useMemo(
    () =>
      cartFingerprint(
        cart.map((line) => {
          const { drink, size } = resolveItem(line, catalog)
          return {
            productId: drink.cmsId ?? drink.id,
            variation: size.variationKey ?? '',
            quantity: line.quantity,
            modifiers: line.modifiers,
          }
        }),
      ),
    [cart, catalog],
  )

  async function handleCmsCheckout(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!cart.length || submitting || stale) return
    setSubmitError('')

    const trimmedName = guestName.trim()
    const normalizedPhone = normalizePhoneInput(guestPhone)
    if (!trimmedName) {
      setSubmitError(isFa ? 'لطفاً نام خود را وارد کنید.' : 'Please enter your name.')
      return
    }
    if (!isValidPhone(normalizedPhone)) {
      setSubmitError(
        isFa
          ? 'شماره موبایل معتبر وارد کنید (مثلاً 09123456789).'
          : 'Please enter a valid mobile number (e.g. 09123456789).',
      )
      return
    }
    if (serviceMode === 'dine_in' && !tableToken) {
      setSubmitError(
        isFa
          ? 'برای سفارش حضوری سر میز باید QR میز را اسکن کنید.'
          : 'Scan a table QR code for dine-in ordering.',
      )
      return
    }

    const randomPart = () =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
    if (requestIdRef.current.split(':')[1] !== basketKey) {
      requestIdRef.current = `${randomPart()}:${basketKey}`
    }

    setSubmitting(true)
    try {
      const items = cart.map((line) => {
        const { drink, size } = resolveItem(line, catalog)
        return {
          product: drink.cmsId ?? drink.id,
          ...(size.variationKey ? { variation: size.variationKey } : {}),
          quantity: line.quantity,
          ...(line.modifiers?.length ? { modifiers: line.modifiers } : {}),
        }
      })

      const result = await submitCheckout({
        items,
        name: trimmedName,
        phone: normalizedPhone,
        ...(guestNote.trim() ? { note: guestNote.trim().slice(0, 500) } : {}),
        locale,
        checkoutRequestId: requestIdRef.current,
        serviceMode,
        // §4: Forward tableToken verbatim ONLY for dine_in; takeaway must never carry one.
        ...(serviceMode === 'dine_in' && tableToken ? { tableToken } : {}),
        paymentChoice,
        ...(paymentChoice === 'online' && gateway ? { gateway } : {}),
      })

      if (!result.ok) {
        if (result.status === 409 && Array.isArray(result.data.methods)) {
          setMethods(result.data.methods)
          if (!result.data.methods.length) {
            setPaymentChoice('counter')
            setGateway('')
          } else if (!result.data.methods.some((m) => m.id === gateway)) {
            setGateway(result.data.methods[0].id)
          }
        }
        if (result.status === 429) {
          setSubmitError(
            result.data.message ||
              (isFa
                ? 'تعداد درخواست‌ها زیاد است؛ چند لحظه صبر کنید و دوباره تلاش کنید.'
                : 'Too many requests; please wait a moment and try again.'),
          )
        } else {
          setSubmitError(
            result.data.message ||
              (isFa
                ? 'ثبت سفارش انجام نشد. لطفاً دوباره تلاش کنید.'
                : 'Could not place the order. Please try again.'),
          )
        }
        return
      }

      // Reset requestId once order is accepted so the next basket starts fresh.
      requestIdRef.current = ''

      if (result.data.redirectUrl && isValidHttpUrl(result.data.redirectUrl)) {
        window.location.assign(result.data.redirectUrl)
        return
      }

      if (result.data.confirmationUrl && onCmsOrderSuccess) {
        onCmsOrderSuccess(result.data.confirmationUrl)
      }
    } catch {
      setSubmitError(
        isFa
          ? 'خطا در برقراری ارتباط با سرور سفارش. می‌توانید بدون ثبت تکراری دوباره تلاش کنید.'
          : 'Network error submitting order. You can safely retry.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <div className="drawer-scroll cart-view">
        <div className="panel-kicker">
          <span className="tiny-dot" />
          {isFa ? 'سبد نوشیدنی‌ها' : 'Drink Basket'}
        </div>
        <div className="cart-title">
          <h2 id="drawer-title">{isFa ? 'سفارش من' : 'My Order'}</h2>
          <span className="count-pill">
            {formatNumber(count, locale)} {isFa ? 'فنجان' : 'cups'}
          </span>
        </div>

        {cart.length ? (
          <>
            <p className="panel-lead">
              {isFa
                ? 'پیش از تأیید، نوشیدنی‌ها، افزودنی‌ها و تعدادشان را بررسی کنید.'
                : 'Review your drinks, add-ons, and quantities before confirming.'}
            </p>
            <ul className="cart-lines">
              {cart.map((line) => {
                const { drink, size, unitPrice } = resolveItem(line, catalog)
                const key = itemKey(line)
                return (
                  <li className="cart-line" key={key}>
                    <div className="line-header">
                      {drink.image ? (
                        <img src={drink.image} alt="" className="cart-thumb" />
                      ) : (
                        <span className="cart-thumb illustrated">
                          <Coffee size={24} strokeWidth={1.4} />
                        </span>
                      )}
                      <div className="line-name">
                        <h3>{drink.name}</h3>
                        <p>
                          {sizeLabel(size, locale)}
                          {size.ml != null && (
                            <>
                              <i>·</i>
                              {formatNumber(size.ml, locale)} {isFa ? 'میلی‌لیتر' : 'ml'}
                            </>
                          )}
                        </p>
                        {line.modifierSnapshots && line.modifierSnapshots.length > 0 && (
                          <div className="cart-line-mods">
                            {line.modifierSnapshots.map((mod, idx) => (
                              <small key={`${mod.groupSourceId}-${mod.optionSourceId}-${idx}`}>
                                {mod.groupLabel}: {mod.optionLabel}
                              </small>
                            ))}
                          </div>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="remove-item rounded-full"
                        onClick={() => onRemove(key)}
                        aria-label={
                          isFa
                            ? `حذف ${drink.name} ${sizeLabel(size, locale)}`
                            : `Remove ${drink.name} ${sizeLabel(size, locale)}`
                        }
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <div className="line-total">
                      <Price value={unitPrice * line.quantity} />
                      <Stepper
                        quantity={line.quantity}
                        onChange={(value) => onUpdate(key, value)}
                        name={`${drink.name} ${sizeLabel(size, locale)}`}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
            <Button variant="link" className="text-action" onClick={onClose}>
              <Plus />
              {isFa ? 'انتخاب نوشیدنی دیگر' : 'Add another drink'}
            </Button>

            {/* Full Eshobe CMS Café Checkout Form (NO company honeypot field per §3.2) */}
            {isCms && (
              <form
                id="cms-checkout-form"
                className="cms-checkout-form"
                onSubmit={handleCmsCheckout}
                noValidate
              >
                <Separator className="my-2 bg-[#ddd0bb]" />

                <fieldset className="checkout-group">
                  <legend>{isFa ? 'نوع سرویس' : 'Service mode'}</legend>
                  <div className="choice-grid">
                    <button
                      type="button"
                      className={`choice-card${serviceMode === 'dine_in' ? ' active' : ''}`}
                      disabled={!hasTable}
                      onClick={() => setServiceMode('dine_in')}
                      aria-pressed={serviceMode === 'dine_in'}
                    >
                      <UtensilsCrossed size={16} />
                      <span>{isFa ? 'حضوری (سر میز)' : 'Dine-in'}</span>
                    </button>
                    <button
                      type="button"
                      className={`choice-card${serviceMode === 'takeaway' ? ' active' : ''}`}
                      onClick={() => setServiceMode('takeaway')}
                      aria-pressed={serviceMode === 'takeaway'}
                    >
                      <ShoppingBag size={16} />
                      <span>{isFa ? 'بیرون‌بر' : 'Takeaway'}</span>
                    </button>
                  </div>
                  {hasTable ? (
                    <p className="field-hint">
                      {isFa
                        ? 'اسکن میز شناسایی شد؛ می‌توانید سر میز یا بیرون‌بر سفارش دهید.'
                        : 'Table QR detected — dine-in is ready.'}
                    </p>
                  ) : (
                    <p className="field-hint">
                      {isFa
                        ? 'برای سفارش سر میز، QR روی میز را اسکن کنید.'
                        : 'Scan your table QR code to enable dine-in.'}
                    </p>
                  )}
                </fieldset>

                <fieldset className="checkout-group">
                  <legend>{isFa ? 'شیوهٔ پرداخت' : 'Payment method'}</legend>
                  <div className="choice-grid">
                    <button
                      type="button"
                      className={`choice-card${paymentChoice === 'counter' ? ' active' : ''}`}
                      onClick={() => setPaymentChoice('counter')}
                      aria-pressed={paymentChoice === 'counter'}
                    >
                      <Wallet size={16} />
                      <span>{isFa ? 'پرداخت در صندوق' : 'Pay at counter'}</span>
                    </button>
                    {methods.length > 0 && (
                      <button
                        type="button"
                        className={`choice-card${paymentChoice === 'online' ? ' active' : ''}`}
                        onClick={() => {
                          setPaymentChoice('online')
                          if (!gateway && methods[0]) setGateway(methods[0].id)
                        }}
                        aria-pressed={paymentChoice === 'online'}
                      >
                        <CreditCard size={16} />
                        <span>{isFa ? 'پرداخت آنلاین' : 'Pay online'}</span>
                      </button>
                    )}
                  </div>

                  {paymentChoice === 'online' && methods.length > 0 && (
                    <div className="gateway-list" role="radiogroup" aria-label={isFa ? 'انتخاب درگاه پرداخت' : 'Select payment gateway'}>
                      {methods.map((method) => {
                        const selected = gateway === method.id
                        return (
                          <button
                            key={method.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={`gateway-option${selected ? ' selected' : ''}`}
                            onClick={() => setGateway(method.id)}
                          >
                            <span className="gateway-title">
                              <strong>{!isFa && method.labelEn ? method.labelEn : method.label}</strong>
                              {method.kind === 'bnpl' && (
                                <small className="bnpl-tag">{isFa ? 'اقساطی' : 'BNPL'}</small>
                              )}
                            </span>
                            {method.blurb && <span className="gateway-blurb">{method.blurb}</span>}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </fieldset>

                <div className="checkout-fields">
                  <label className="checkout-field">
                    <span>{isFa ? 'نام و نام خانوادگی' : 'Your name'}</span>
                    <Input
                      name="name"
                      type="text"
                      required
                      autoComplete="name"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder={isFa ? 'مثلاً سارا رضایی' : 'e.g. Sara Rezaei'}
                    />
                  </label>
                  <label className="checkout-field">
                    <span>{isFa ? 'شماره موبایل' : 'Mobile number'}</span>
                    <Input
                      name="phone"
                      type="tel"
                      dir="ltr"
                      inputMode="tel"
                      required
                      autoComplete="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="09123456789"
                    />
                  </label>
                  <label className="checkout-field">
                    <span>{isFa ? 'توضیحات برای باریستا (اختیاری)' : 'Note for barista (optional)'}</span>
                    <Input
                      name="note"
                      type="text"
                      maxLength={500}
                      value={guestNote}
                      onChange={(e) => setGuestNote(e.target.value)}
                      placeholder={isFa ? 'مثلاً کم‌شکر یا داغ‌تر' : 'e.g. less sugar, extra hot'}
                    />
                  </label>
                </div>

                {submitError && (
                  <p className="checkout-error" role="alert">
                    <AlertCircle size={15} />
                    <span>{submitError}</span>
                  </p>
                )}
              </form>
            )}
          </>
        ) : (
          <div className="empty-cart">
            <div className="empty-cart-icon">
              <ShoppingBag strokeWidth={1.2} size={38} />
            </div>
            <h3>{isFa ? 'سفارش شما هنوز خالی است' : 'Your order is empty'}</h3>
            <p>
              {isFa
                ? 'از منو یک نوشیدنی انتخاب کنید و آن را به سفارش خود اضافه کنید.'
                : 'Pick a drink from the menu to start your order.'}
            </p>
            <Button variant="outline" size="lg" className="rounded-full" onClick={onClose}>
              {isFa ? 'مشاهده‌ی منو' : 'Browse menu'}
              <ArrowLeft className="dir-arrow" />
            </Button>
            {lastReceipt && (
              <Button variant="link" onClick={onReceipt} className="text-action">
                <ReceiptText />
                {isFa ? 'مشاهده‌ی آخرین رسید' : 'View last receipt'}
              </Button>
            )}
          </div>
        )}
      </div>

      {cart.length > 0 && (
        <div className="drawer-footer">
          <Separator className="mb-3.5 bg-[#ddd0bb]" />
          <div className="checkout-total">
            <span>{isFa ? 'مجموع سفارش' : 'Order total'}</span>
            <Price value={total} />
          </div>
          {isCms ? (
            <Button
              type="submit"
              form="cms-checkout-form"
              className="primary-action w-full"
              size="lg"
              disabled={stale || submitting}
            >
              <span>
                {submitting ? <Loader2 className="animate-spin" /> : <Check />}
                {submitting
                  ? isFa
                    ? 'در حال ارسال سفارش…'
                    : 'Submitting order…'
                  : paymentChoice === 'online'
                    ? isFa
                      ? 'ثبت و پرداخت آنلاین'
                      : 'Place order & pay online'
                    : isFa
                      ? 'ثبت نهایی سفارش'
                      : 'Place order'}
              </span>
              <ArrowLeft className="dir-arrow" />
            </Button>
          ) : (
            <Button className="primary-action w-full" size="lg" onClick={onConfirmLocal} disabled={stale}>
              <span>
                <Check />
                {isFa ? 'تأیید نهایی سفارش' : 'Confirm order'}
              </span>
              <ArrowLeft className="dir-arrow" />
            </Button>
          )}
          <p className="checkout-note">
            {stale
              ? isFa
                ? 'به‌روزرسانی منو ناموفق بود؛ برای سفارش اتصال را بررسی کنید.'
                : 'Menu refresh failed; check your connection.'
              : isCms
                ? isFa
                  ? 'مبلغ نهایی توسط سرور محاسبه و در رسید رسمی ثبت می‌شود.'
                  : 'Final totals are confirmed server-side on your receipt.'
                : isFa
                  ? 'رسید را برای ثبت در کافه به باریستا نشان دهید.'
                  : 'Show this receipt to the barista at the counter.'}
          </p>
        </div>
      )}
    </>
  )
}

export function ReceiptView({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const { locale } = useMoney()
  const isFa = locale !== 'en'
  const date = new Intl.DateTimeFormat(isFa ? 'fa-IR' : 'en-US', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(receipt.createdAt)
  return (
    <>
      <div className="drawer-scroll receipt-view">
        <span className="success-icon">
          <Check size={26} />
        </span>
        <div className="panel-kicker">{isFa ? 'رسید انتخاب‌های شما' : 'Order Summary'}</div>
        <h2 id="drawer-title">{isFa ? 'سفارش تأیید شد' : 'Order confirmed'}</h2>
        <p className="panel-lead">
          {isFa
            ? 'برای آماده‌سازی نوشیدنی‌ها، این رسید را به باریستا نشان دهید.'
            : 'Show this receipt to the barista to prepare your drinks.'}
        </p>
        <div className="receipt-paper">
          <BeanMark className="receipt-mark" />
          <span className="eyebrow" lang="en">
            DANEH / ORDER RECEIPT
          </span>
          <div className="receipt-meta">
            <span>{isFa ? 'شماره‌ی رسید' : 'Receipt #'}</span>
            <b>#{numberFA(Number(receipt.code)).replaceAll('٬', '')}</b>
          </div>
          <div className="receipt-meta">
            <span>{isFa ? 'زمان' : 'Time'}</span>
            <b>{date}</b>
          </div>
          <ul>
            {receipt.lines.map((line, i) => (
              <li key={i}>
                <span>
                  {line.name}
                  <small>
                    {line.label ?? sizeName[line.sizeId] ?? line.sizeId} ·{' '}
                    {formatNumber(line.quantity, locale)} {isFa ? 'عدد' : '×'}
                  </small>
                </span>
                <Price value={line.unitPrice * line.quantity} currency={receipt.currency ?? 'IRT'} />
              </li>
            ))}
          </ul>
          <div className="checkout-total">
            <span>{isFa ? 'مجموع' : 'Total'}</span>
            <Price
              value={receipt.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)}
              currency={receipt.currency ?? 'IRT'}
            />
          </div>
        </div>
        <p className="receipt-local-note">
          {isFa
            ? 'این رسید روی همین دستگاه نگهداری می‌شود؛ سفارش به‌صورت آنلاین ارسال نشده است.'
            : 'This local receipt is stored on your device only.'}
        </p>
      </div>
      <div className="drawer-footer">
        <Button className="primary-action w-full" size="lg" onClick={onClose}>
          {isFa ? 'بازگشت به منو' : 'Back to menu'}
          <ArrowLeft className="dir-arrow" />
        </Button>
      </div>
    </>
  )
}
