import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Coffee,
  CreditCard,
  Loader2,
  RefreshCw,
  ShoppingBag,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react'
import { fetchSignedReceipt } from '../cms/client'
import {
  FULFILLMENT_LABELS,
  PAYMENT_STATUS_LABELS,
  SERVICE_MODE_LABELS,
  TERMINAL_FULFILLMENT_STATES,
} from '../cms/cafe-menu'
import { formatDate, formatNumber, formatPrice, formatSignedPriceDelta } from '../cms/format'
import type { CmsOrderReceipt, FulfillmentState } from '../cms/types'
import { BeanMark } from './Brand'
import { Button } from '@/components/ui/button'

const PROGRESS_STEPS: FulfillmentState[] = [
  'awaiting_approval',
  'accepted',
  'preparing',
  'ready',
  'served',
]

export function CmsReceiptView({
  orderId,
  signature,
  locale = 'fa',
  brandLabel = 'DANEH / ORDER RECEIPT',
  onBackToMenu,
  standalone = false,
}: {
  orderId: string
  signature: string
  locale?: string
  brandLabel?: string
  onBackToMenu: () => void
  standalone?: boolean
}) {
  const isFa = locale !== 'en'
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [order, setOrder] = useState<CmsOrderReceipt | null>(null)
  const [error, setError] = useState<{ status: number; message: string } | null>(null)

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true)
      else setLoading(true)
      const res = await fetchSignedReceipt(orderId, signature, locale)
      if (res.ok) {
        setOrder(res.order)
        setError(null)
      } else {
        setError({ status: res.status, message: res.message })
      }
      setLoading(false)
      setRefreshing(false)
    },
    [orderId, signature, locale],
  )

  useEffect(() => {
    void load(false)
  }, [load])

  // Poll live POS fulfillment status every 10s while non-terminal.
  useEffect(() => {
    const fulfillment = order?.cafe?.fulfillment
    if (!order || (fulfillment && TERMINAL_FULFILLMENT_STATES.has(fulfillment))) return
    const timer = window.setInterval(() => {
      void load(true)
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [order, load])

  const body = (() => {
    if (loading && !order) {
      return (
        <div className="cms-receipt-state">
          <Loader2 className="animate-spin" size={30} />
          <p>{isFa ? 'در حال دریافت رسید سفارش…' : 'Loading your order receipt…'}</p>
        </div>
      )
    }

    if (error && !order) {
      return (
        <div className="cms-receipt-state error" role="alert">
          <AlertTriangle size={32} />
          <h2 id={standalone ? undefined : 'drawer-title'}>
            {isFa ? 'نمایش رسید ممکن نیست' : 'Unable to display receipt'}
          </h2>
          <p>{error.message}</p>
        </div>
      )
    }

    if (!order) return null

    const fulfillment = order.cafe?.fulfillment ?? null
    const isRejected = fulfillment === 'rejected'
    const isCancelled = fulfillment === 'cancelled' || order.status === 'cancelled'
    const isTerminal = Boolean(fulfillment && TERMINAL_FULFILLMENT_STATES.has(fulfillment))
    const stepIndex = fulfillment ? PROGRESS_STEPS.indexOf(fulfillment) : -1

    const fulfillmentLabel = fulfillment
      ? FULFILLMENT_LABELS[fulfillment]?.[isFa ? 'fa' : 'en'] ?? fulfillment
      : null

    // Render BOTH axes accurately (theme-cafe-menu.md §5):
    // Never invite payment for a rejected or cancelled order.
    const paymentAxisLabel = (() => {
      if (order.status === 'paid') {
        if (isRejected) {
          return isFa
            ? 'پرداخت‌شده — کافه در حال پیگیری بازگشت وجه است'
            : 'Paid — café is handling the refund'
        }
        return PAYMENT_STATUS_LABELS.paid[isFa ? 'fa' : 'en']
      }
      if (order.status === 'refunded') {
        return PAYMENT_STATUS_LABELS.refunded[isFa ? 'fa' : 'en']
      }
      if (order.status === 'cancelled') {
        return PAYMENT_STATUS_LABELS.cancelled[isFa ? 'fa' : 'en']
      }
      // status === 'pending'
      if (isRejected || isCancelled) {
        return isFa ? 'پرداختی انجام نشده است' : 'No payment collected'
      }
      if (order.payment?.provider === 'counter' || order.cafe?.paymentChoice === 'counter') {
        return isFa ? 'پرداخت در صندوق (پرداخت نشده)' : 'Pay at counter (unpaid)'
      }
      return PAYMENT_STATUS_LABELS.pending[isFa ? 'fa' : 'en']
    })()

    const serviceModeLabel = order.cafe?.serviceMode
      ? SERVICE_MODE_LABELS[order.cafe.serviceMode]?.[isFa ? 'fa' : 'en']
      : null

    const createdLabel = formatDate(order.createdAt, locale, {
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })

    return (
      <>
        <span className={`success-icon${isRejected || isCancelled ? ' rejected' : ''}`}>
          {isRejected || isCancelled ? <XCircle size={26} /> : <Check size={26} />}
        </span>
        <div className="panel-kicker">
          {isFa ? 'رسید رسمی سفارش' : 'Verified Order Receipt'}
        </div>
        <h2 id={standalone ? undefined : 'drawer-title'}>
          {isRejected
            ? isFa
              ? 'سفارش پذیرفته نشد'
              : 'Order was not accepted'
            : isCancelled
              ? isFa
                ? 'سفارش لغو شد'
                : 'Order cancelled'
              : isFa
                ? 'سفارش شما ثبت شد'
                : 'Your order is submitted'}
        </h2>

        {/* Both status axes rendered independently (theme-cafe-menu.md §5) */}
        <div className="receipt-axes">
          {fulfillmentLabel && (
            <div
              className={`receipt-axis-card ${isRejected || isCancelled ? 'is-danger' : fulfillment === 'ready' || fulfillment === 'served' ? 'is-ready' : ''}`}
              data-testid="receipt-fulfillment"
            >
              <div className="axis-head">
                <Coffee size={15} />
                <span>{isFa ? 'وضعیت آماده‌سازی کافه' : 'Café fulfillment'}</span>
              </div>
              <strong>{fulfillmentLabel}</strong>
              {isRejected && order.cafe?.fulfillmentReason && (
                <p className="rejection-reason" role="status" data-testid="rejection-reason">
                  <span>{isFa ? 'دلیل رد سفارش:' : 'Reason:'}</span>{' '}
                  {order.cafe.fulfillmentReason}
                </p>
              )}
              {stepIndex >= 0 && (
                <ol className="fulfillment-steps" aria-label={isFa ? 'مراحل آماده‌سازی' : 'Order progress'}>
                  {PROGRESS_STEPS.map((step, idx) => (
                    <li
                      key={step}
                      className={idx <= stepIndex ? 'done' : ''}
                      aria-current={idx === stepIndex ? 'step' : undefined}
                    >
                      <span>{FULFILLMENT_LABELS[step][isFa ? 'fa' : 'en']}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          <div
            className={`receipt-axis-card ${order.status === 'paid' ? 'is-paid' : ''}`}
            data-testid="receipt-payment"
          >
            <div className="axis-head">
              <CreditCard size={15} />
              <span>{isFa ? 'وضعیت پرداخت' : 'Payment status'}</span>
            </div>
            <strong>{paymentAxisLabel}</strong>
            {order.payment?.paidAt && (
              <small>
                {isFa ? 'زمان پرداخت: ' : 'Paid at: '}
                {formatDate(order.payment.paidAt, locale, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </small>
            )}
            {order.payment?.reference && (
              <small dir="ltr" className="mono">
                Ref: {order.payment.reference}
              </small>
            )}
          </div>
        </div>

        <div className="receipt-paper">
          <BeanMark className="receipt-mark" />
          <span className="eyebrow" lang="en" dir="ltr">
            {brandLabel}
          </span>
          <div className="receipt-meta">
            <span>{isFa ? 'شمارهٔ پیگیری' : 'Order reference'}</span>
            <b dir="ltr" className="mono">
              {order.reference || order.id.slice(0, 8)}
            </b>
          </div>
          <div className="receipt-meta">
            <span>{isFa ? 'زمان ثبت' : 'Submitted'}</span>
            <b>{createdLabel}</b>
          </div>
          {serviceModeLabel && (
            <div className="receipt-meta">
              <span>{isFa ? 'نوع سرویس' : 'Service mode'}</span>
              <b>
                {order.cafe?.serviceMode === 'dine_in' ? (
                  <UtensilsCrossed size={13} className="inline-icon" />
                ) : (
                  <ShoppingBag size={13} className="inline-icon" />
                )}
                {serviceModeLabel}
              </b>
            </div>
          )}
          {order.cafe?.tableLabel && (
            <div className="receipt-meta" data-testid="receipt-table-label">
              <span>{isFa ? 'میز' : 'Table'}</span>
              <b>{order.cafe.tableLabel}</b>
            </div>
          )}
          {order.buyer?.name && (
            <div className="receipt-meta">
              <span>{isFa ? 'نام مهمان' : 'Guest'}</span>
              <b>{order.buyer.name}</b>
            </div>
          )}

          <ul>
            {order.items.map((line, idx) => (
              <li key={idx}>
                <span>
                  {line.productTitle}
                  <small>
                    {line.variationLabel ? `${line.variationLabel} · ` : ''}
                    {formatNumber(line.quantity, locale)} {isFa ? 'عدد' : '×'}
                  </small>
                  {line.modifiers && line.modifiers.length > 0 && (
                    <span className="receipt-line-mods">
                      {line.modifiers.map((mod, mIdx) => (
                        <small key={`${mod.groupSourceId}-${mod.optionSourceId}-${mIdx}`}>
                          + {mod.groupLabel ? `${mod.groupLabel}: ` : ''}
                          {mod.optionLabel}
                          {mod.priceDelta !== 0
                            ? ` (${formatSignedPriceDelta(mod.priceDelta, order.currency, locale)})`
                            : ''}
                        </small>
                      ))}
                    </span>
                  )}
                </span>
                <span className="price">{formatPrice(line.total, order.currency, locale)}</span>
              </li>
            ))}
          </ul>

          <div className="receipt-breakdown">
            {order.discountTotal > 0 && (
              <div className="receipt-sub-row">
                <span>{isFa ? 'تخفیف' : 'Discount'}</span>
                <span>−{formatPrice(order.discountTotal, order.currency, locale)}</span>
              </div>
            )}
            {order.shippingTotal > 0 && (
              <div className="receipt-sub-row">
                <span>{isFa ? 'ارسال' : 'Shipping'}</span>
                <span>{formatPrice(order.shippingTotal, order.currency, locale)}</span>
              </div>
            )}
            {order.taxTotal > 0 && (
              <div className="receipt-sub-row">
                <span>{isFa ? 'مالیات' : 'Tax'}</span>
                <span>{formatPrice(order.taxTotal, order.currency, locale)}</span>
              </div>
            )}
            {(order.fees ?? []).map((fee, idx) => (
              <div className="receipt-sub-row" key={idx}>
                <span>{fee.name || (isFa ? 'کارمزد' : 'Fee')}</span>
                <span>{formatPrice(fee.total, order.currency, locale)}</span>
              </div>
            ))}
          </div>

          <div className="checkout-total">
            <span>{isFa ? 'مجموع کل' : 'Total'}</span>
            <span className="price">{formatPrice(order.total, order.currency, locale)}</span>
          </div>
        </div>

        {/* Payment instructions ONLY when server sends them (pending, non-counter, non-rejected) */}
        {order.paymentInstructions && !isRejected && !isCancelled && order.status === 'pending' && (
          <div className="payment-instructions-box">
            <h3>{isFa ? 'راهنمای پرداخت' : 'Payment instructions'}</h3>
            <p>{order.paymentInstructions}</p>
          </div>
        )}

        {!isTerminal && (
          <div className="receipt-refresh-row">
            <Clock size={14} />
            <span>
              {isFa
                ? 'وضعیت سفارش به‌صورت خودکار به‌روزرسانی می‌شود.'
                : 'Order status updates automatically.'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void load(true)}
              disabled={refreshing}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              {isFa ? 'به‌روزرسانی' : 'Refresh'}
            </Button>
          </div>
        )}
      </>
    )
  })()

  if (standalone) {
    return (
      <section className="standalone-receipt-page">
        <div className="standalone-receipt-card">
          <div className="receipt-view">{body}</div>
          <div className="standalone-receipt-actions">
            <Button className="primary-action w-full" size="lg" onClick={onBackToMenu}>
              {isFa ? 'بازگشت به منو' : 'Back to menu'}
              <ArrowLeft className="dir-arrow" />
            </Button>
          </div>
        </div>
      </section>
    )
  }

  return (
    <>
      <div className="drawer-scroll receipt-view">{body}</div>
      <div className="drawer-footer">
        <Button className="primary-action w-full" size="lg" onClick={onBackToMenu}>
          {isFa ? 'بازگشت به منو' : 'Back to menu'}
          <ArrowLeft className="dir-arrow" />
        </Button>
      </div>
    </>
  )
}
