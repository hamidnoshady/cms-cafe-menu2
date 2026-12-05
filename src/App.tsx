import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  Coffee,
  Globe,
  MousePointer2,
  ShoppingBag,
  UtensilsCrossed,
} from 'lucide-react'
import { Brand, CafeSeal, Rosette } from './components/Brand'
import { Menu } from './components/Menu'
import { Button } from '@/components/ui/button'
import { Drawer } from './components/Drawer'
import { CmsReceiptView } from './components/CmsReceipt'
import { CartView, ProductView, ReceiptView, type AddToCartPayload } from './components/Order'
import { useHeroIntro, useMenuInteractions } from './hooks/motion'
import { numberFA, type Drink, type DrinkSize } from './menu'
import {
  loadCmsMenu,
  type CmsAboutContent,
  type CmsCategorySummary,
  type CmsHomeBlockMeta,
} from './cms/client'
import { readTableTokenFromSearch, MAX_CART_LINES } from './cms/cafe-menu'
import { buildSiteRuntimeCss, dirFor, formatNumber, localeHref } from './cms/format'
import { mediaUrl } from './cms/map'
import type { CurrencyCode, SiteDescriptor } from './cms/types'
import {
  MAX_QUANTITY,
  itemKey,
  loadCart,
  loadReceipt,
  makeReceipt,
  saveCart,
  type CartItem,
} from './order'

type Panel = 'cart' | 'product' | 'receipt' | 'cms-receipt' | 'about' | 'guide'

type ReceiptRoute = {
  orderId: string
  signature: string
}

const CHECKOUT_PATH_RE = /^\/(?:(?:fa|en)\/)?checkout\/([0-9a-f-]{36})\/?$/i

export function parseReceiptLocation(pathname: string, search: string): ReceiptRoute | null {
  const match = pathname.match(CHECKOUT_PATH_RE)
  if (!match) return null
  const params = new URLSearchParams(search)
  const sig = params.get('r')
  if (!sig) return null
  return { orderId: match[1], signature: sig }
}

function InfoView({
  mode,
  onClose,
  locale = 'fa',
  brandName = 'کافه دانه',
  aboutContent,
  isCms = false,
}: {
  mode: 'about' | 'guide'
  onClose: () => void
  locale?: string
  brandName?: string
  aboutContent?: CmsAboutContent
  isCms?: boolean
}) {
  const isFa = locale !== 'en'
  return (
    <>
      <div className="drawer-scroll info-view">
        <div className="panel-kicker">
          <span className="tiny-dot" />
          {brandName}
        </div>
        <h2 id="drawer-title">
          {mode === 'about'
            ? aboutContent?.title || (isFa ? `درباره‌ی ${brandName}` : `About ${brandName}`)
            : isFa
              ? 'راهنمای سفارش'
              : 'How to Order'}
        </h2>
        {mode === 'about' ? (
          aboutContent && aboutContent.paragraphs.length > 0 ? (
            <>
              {aboutContent.paragraphs.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </>
          ) : (
            <>
              <img
                className="about-photo"
                src="/assets/house-latte.webp"
                alt={isFa ? 'یک فنجان لاته‌ی دانه با طرح برگ روی فوم شیر' : 'House latte cup'}
              />
              <h3>{isFa ? 'یک فنجان، کمی مکث.' : 'One cup, a quiet pause.'}</h3>
              <p>
                {isFa
                  ? 'منوی دانه از یک منوی کاغذی شروع می‌شود: قهوه‌های آشنا، نوشیدنی‌های بدون قهوه و چند ترکیب ویژه برای وقتی که دلتان طعمی تازه می‌خواهد.'
                  : 'Our menu begins with classic espresso drinks, non-coffee favorites, and seasonal house signatures crafted by our baristas.'}
              </p>
              <p>
                {isFa
                  ? 'در بخش «ویژه‌های دانه» می‌توانید ترکیب‌های باریستا با گلابی، هلو، کنجد سیاه و پرتقال را کشف کنید.'
                  : 'Explore our signature drinks for distinctive flavor pairings brewed fresh to order.'}
              </p>
            </>
          )
        ) : (
          <ol className="guide-list">
            {(isFa
              ? [
                  {
                    title: 'نوشیدنی‌تان را پیدا کنید',
                    desc: 'منوی کاغذی را ببینید یا از دسته‌بندی و جست‌وجو استفاده کنید. با انتخاب نام، قیمت یا علامت مثبت، جزئیات و افزودنی‌های نوشیدنی باز می‌شود.',
                    Icon: BookOpen,
                  },
                  {
                    title: 'اندازه، افزودنی و تعداد را انتخاب کنید',
                    desc: 'اندازه‌ی فنجان، افزودنی‌های دلخواه و تعداد را مشخص کنید؛ سپس «افزودن به سفارش» را بزنید.',
                    Icon: MousePointer2,
                  },
                  {
                    title: isCms ? 'سفارش را ثبت و پیگیری کنید' : 'سفارش را تأیید کنید',
                    desc: isCms
                      ? 'از «سفارش من» نوع سرویس (سر میز با QR یا بیرون‌بر) و شیوهٔ پرداخت (در صندوق یا آنلاین) را انتخاب کنید و وضعیت آماده‌سازی را روی رسید رسمی ببینید.'
                      : 'از «سفارش من» در بالای صفحه، انتخاب‌ها را بررسی کنید. بعد از تأیید، رسید را به باریستا نشان دهید. پرداخت در کافه انجام می‌شود.',
                    Icon: Check,
                  },
                ]
              : [
                  {
                    title: 'Browse the menu',
                    desc: 'Filter by category or search by name and ingredients. Select any drink to view sizes and add-ons.',
                    Icon: BookOpen,
                  },
                  {
                    title: 'Customize size & add-ons',
                    desc: 'Choose cup size, required or optional add-ons, and quantity, then add to your basket.',
                    Icon: MousePointer2,
                  },
                  {
                    title: isCms ? 'Place & track your order' : 'Confirm your order',
                    desc: isCms
                      ? 'Choose dine-in (via table QR) or takeaway, pay at the counter or online, and track live status on your verified receipt.'
                      : 'Review your selections in My Order and show the receipt to the barista at the counter.',
                    Icon: Check,
                  },
                ]
            ).map(({ title, desc, Icon }, i) => (
              <li key={title}>
                <span className="guide-icon">
                  <Icon size={20} />
                </span>
                <div>
                  <small>{isFa ? `مرحله ${numberFA(i + 1)}` : `Step ${i + 1}`}</small>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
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

export default function App({
  catalog: initialCatalog,
  categories: initialCategories = [],
  cartKey,
  currency,
  locale: initialLocale = 'fa',
  isCms,
  site: initialSite = null,
  initialStale = false,
  homeBlock: initialHomeBlock,
  aboutContent: initialAbout,
  heroImageUrl: initialHeroImageUrl,
  onLocaleChange,
}: {
  catalog: Drink[]
  categories?: CmsCategorySummary[]
  cartKey?: string
  currency: CurrencyCode
  locale?: string
  isCms: boolean
  site?: SiteDescriptor | null
  initialStale?: boolean
  homeBlock?: CmsHomeBlockMeta
  aboutContent?: CmsAboutContent
  heroImageUrl?: string
  onLocaleChange?: (nextLocale: string) => void
}) {
  const [site, setSite] = useState<SiteDescriptor | null>(initialSite)
  const [catalog, setCatalog] = useState<Drink[]>(initialCatalog)
  const [categories, setCategories] = useState<CmsCategorySummary[]>(initialCategories)
  const [homeBlock, setHomeBlock] = useState<CmsHomeBlockMeta | undefined>(initialHomeBlock)
  const [aboutContent, setAboutContent] = useState<CmsAboutContent | undefined>(initialAbout)
  const [heroImageUrl, setHeroImageUrl] = useState<string | undefined>(initialHeroImageUrl)
  const [cmsStale, setCmsStale] = useState(initialStale)

  // Sync props when locale switches
  useEffect(() => {
    setSite(initialSite)
    setCatalog(initialCatalog)
    setCategories(initialCategories)
    setHomeBlock(initialHomeBlock)
    setAboutContent(initialAbout)
    setHeroImageUrl(initialHeroImageUrl)
    setCmsStale(initialStale)
  }, [
    initialSite,
    initialCatalog,
    initialCategories,
    initialHomeBlock,
    initialAbout,
    initialHeroImageUrl,
    initialStale,
  ])

  const locale = initialLocale
  const isFa = locale !== 'en'
  const showcase = typeof window !== 'undefined' && (window as unknown as { __ESHOBE_SHOWCASE__?: boolean }).__ESHOBE_SHOWCASE__ === true

  // Table QR token: read verbatim from ?tableToken= or ?t=, kept in memory only, never rendered!
  const [tableToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? readTableTokenFromSearch(window.location.search) : null,
  )

  // Standalone or active CMS signed receipt route (/checkout/<orderId>?r=<sig>)
  const [receiptRoute, setReceiptRoute] = useState<ReceiptRoute | null>(() =>
    typeof window !== 'undefined'
      ? parseReceiptLocation(window.location.pathname, window.location.search)
      : null,
  )
  const [isStandaloneReceipt, setIsStandaloneReceipt] = useState<boolean>(() => Boolean(receiptRoute))

  // Keep CMS cart strictly in memory (theme-cafe-menu.md §7); local demo cart persists in localStorage
  const [cart, setCart] = useState<CartItem[]>(() => (isCms ? [] : loadCart(initialCatalog, cartKey)))
  const [receipt, setReceipt] = useState(loadReceipt)
  const [panel, setPanel] = useState<Panel>('cart')
  const [open, setOpen] = useState(false)
  const [product, setProduct] = useState<{ drink: Drink; size: DrinkSize; pick: number } | null>(
    null,
  )

  const hero = useRef<HTMLElement>(null)
  const page = useRef<HTMLDivElement>(null)
  useHeroIntro(hero)
  useMenuInteractions(page, '[data-magnetic]')

  // Sync document dir, lang, title, and runtime CSS tokens + responsive typography
  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = dirFor(locale)
    if (isCms && site) {
      const displayName = site.branding?.displayName || site.branding?.displayNameFa || site.name
      if (displayName) {
        document.title = isFa ? `منوی ${displayName}` : `${displayName} — Menu`
      }
      const css = buildSiteRuntimeCss(site.theme, site.themeRuntime?.settings)
      let tag = document.getElementById('eshobe-theme-css') as HTMLStyleElement | null
      if (css) {
        if (!tag) {
          tag = document.createElement('style')
          tag.id = 'eshobe-theme-css'
          document.head.appendChild(tag)
        }
        tag.textContent = css
      } else if (tag) {
        tag.remove()
      }
    }
  }, [isCms, site, locale, isFa])

  // Handle browser back/forward navigation for /checkout/:id?r=
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseReceiptLocation(window.location.pathname, window.location.search)
      setReceiptRoute(parsed)
      setIsStandaloneReceipt(Boolean(parsed))
      if (!parsed && panel === 'cms-receipt') {
        setOpen(false)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [panel])

  useEffect(() => {
    if (!isCms) saveCart(cart, cartKey)
  }, [cart, cartKey, isCms])

  // Refresh CMS menu every 60 seconds (aligned with POS sync tick, theme-cafe-menu.md §7)
  useEffect(() => {
    if (!isCms) return
    let cancelled = false
    const refresh = async () => {
      const fresh = await loadCmsMenu(locale)
      if (cancelled) return
      if (!fresh) {
        setCmsStale(true)
        return
      }
      // Never reinterpret a cart in another currency or tenant.
      if (
        fresh.site.store.currency !== currency ||
        `daneh.cart.cms.${fresh.site.slug}.v1` !== cartKey
      ) {
        setCmsStale(true)
        return
      }
      setCmsStale(fresh.stale)
      setSite(fresh.site)
      setCatalog(fresh.drinks)
      setCategories(fresh.categories)
      setHomeBlock(fresh.homeBlock)
      setAboutContent(fresh.about)
      setHeroImageUrl(fresh.heroImageUrl)
      setCart((previous) =>
        previous.filter((line) => {
          const drink = fresh.drinks.find((d) => d.id === line.drinkId)
          return (
            drink &&
            (!drink.availability || drink.availability === 'available') &&
            drink.sizes.some(
              (s) => s.id === line.sizeId && (!s.availability || s.availability === 'available'),
            )
          )
        }),
      )
      setProduct((previous) => {
        if (!previous) return null
        const drink = fresh.drinks.find((d) => d.id === previous.drink.id)
        return drink && drink.sizes.some((s) => s.id === previous.size) ? { ...previous, drink } : null
      })
    }
    const timer = window.setInterval(refresh, 60_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [isCms, cartKey, currency, locale])

  const count = cart.reduce((sum, line) => sum + line.quantity, 0)
  const settings = site?.themeRuntime?.settings
  const showEnglishNames = settings?.showEnglishNames !== false
  const showBuyButton = !showcase && homeBlock?.showBuyButton !== false

  const displayName = useMemo(() => {
    if (!isCms || !site) return isFa ? 'کافه دانه' : 'Daneh Coffee House'
    return site.branding?.displayName || site.branding?.displayNameFa || site.name
  }, [isCms, site, isFa])

  const logoMedia = site?.branding?.primaryLogo ?? site?.branding?.logo ?? site?.branding?.homeLogo ?? null
  const logoUrl = isCms && site ? mediaUrl(logoMedia, site.media.origin) : undefined
  const brandCode = isCms && site ? `${site.slug.toUpperCase()} / MENU` : 'DANEH / Nº 01'
  const heroTitle = homeBlock?.heading || (isCms ? (isFa ? `منوی ${displayName}` : `${displayName} Menu`) : isFa ? 'منوی کافه دانه' : 'Daneh Coffee Menu')
  const heroSubtitle =
    (typeof settings?.heroSubtitle === 'string' && settings.heroSubtitle.trim()) ||
    homeBlock?.intro ||
    (isCms && site?.branding?.tagline) ||
    (isFa
      ? 'از قهوه‌های کلاسیک تا ترکیب‌های ویژه‌ی باریستا.'
      : 'From classic espresso to seasonal barista signatures.')
  const heroNote =
    (typeof settings?.heroNote === 'string' && settings.heroNote.trim()) ||
    (isFa ? 'تازه‌دم، برای شما' : 'Freshly brewed for you')

  const availableLocales = site?.availableLocales?.length ? site.availableLocales : [locale]
  const canSwitchLocale = isCms && availableLocales.length > 1 && Boolean(onLocaleChange)

  const show = (view: Panel) => {
    setPanel(view)
    setOpen(true)
  }
  const close = () => setOpen(false)

  function pick(drink: Drink, size?: DrinkSize) {
    setProduct((previous) => ({
      drink,
      size: size || drink.sizes[0].id,
      pick: (previous?.pick || 0) + 1,
    }))
    show('product')
  }

  function add(payload: AddToCartPayload) {
    const { sizeId, quantity, modifiers, modifierSnapshots, modifierDelta } = payload
    if (
      cmsStale ||
      !product ||
      (product.drink.availability && product.drink.availability !== 'available') ||
      !product.drink.sizes.some(
        (s) => s.id === sizeId && (!s.availability || s.availability === 'available'),
      )
    ) {
      return
    }
    const drinkId = product.drink.id
    const nextLine: CartItem = {
      drinkId,
      sizeId,
      quantity,
      ...(modifiers.length ? { modifiers } : {}),
      ...(modifierSnapshots.length ? { modifierSnapshots } : {}),
      ...(modifierDelta ? { modifierDelta } : {}),
    }
    const key = itemKey(nextLine)
    setCart((previous) => {
      const existing = previous.find((i) => itemKey(i) === key)
      if (existing) {
        return previous.map((i) =>
          itemKey(i) === key
            ? { ...i, quantity: Math.min(MAX_QUANTITY, i.quantity + quantity) }
            : i,
        )
      }
      if (previous.length >= MAX_CART_LINES) return previous
      return [...previous, nextLine]
    })
    show('cart')
  }

  function confirmLocal() {
    if (!cart.length || cmsStale) return
    setReceipt(makeReceipt(cart, catalog, currency))
    setCart([])
    show('receipt')
  }

  function handleCmsOrderSuccess(confirmationUrl: string) {
    setCart([])
    try {
      const parsedUrl = new URL(confirmationUrl, window.location.origin)
      const parsedRoute = parseReceiptLocation(parsedUrl.pathname, parsedUrl.search)
      if (parsedRoute) {
        setReceiptRoute(parsedRoute)
        setIsStandaloneReceipt(false)
        window.history.pushState({}, '', `${parsedUrl.pathname}${parsedUrl.search}`)
        show('cms-receipt')
        return
      }
    } catch {
      /* fallback below */
    }
    window.location.assign(confirmationUrl)
  }

  function returnToMenuFromReceipt() {
    setIsStandaloneReceipt(false)
    setOpen(false)
    const basePath = localeHref('/menu', locale, site?.defaultLocale || 'fa')
    const query = tableToken ? `?tableToken=${encodeURIComponent(tableToken)}` : ''
    window.history.pushState({}, '', `${basePath}${query}`)
  }

  const menuLinkHref = isStandaloneReceipt
    ? localeHref('/menu', locale, site?.defaultLocale || 'fa')
    : '#menu'

  return (
    <>
      <a className="skip-link" href="#menu">
        {isFa ? 'رفتن به منوی نوشیدنی‌ها' : 'Skip to menu'}
      </a>
      <header className="site-header">
        <div className="page-width header-inner">
          <a
            href={isStandaloneReceipt ? menuLinkHref : '#top'}
            className="brand-link"
            aria-label={isFa ? `${displayName}، ابتدای صفحه` : `${displayName}, top of page`}
            onClick={
              isStandaloneReceipt
                ? (e) => {
                    e.preventDefault()
                    returnToMenuFromReceipt()
                  }
                : undefined
            }
          >
            <Brand
              displayName={displayName}
              subtitle={isCms ? site?.domain : 'DANEH COFFEE HOUSE'}
              logoUrl={logoUrl}
              logoAlt={logoMedia?.alt || displayName}
              isCms={isCms}
            />
          </a>
          <nav className="main-nav" aria-label={isFa ? 'ناوبری اصلی' : 'Main navigation'}>
            <a
              href={menuLinkHref}
              className="nav-current"
              aria-current={isStandaloneReceipt ? undefined : 'page'}
              onClick={
                isStandaloneReceipt
                  ? (e) => {
                      e.preventDefault()
                      returnToMenuFromReceipt()
                    }
                  : undefined
              }
            >
              {isFa ? 'منوی کافه' : 'Menu'}
            </a>
            <button onClick={() => show('about')}>
              {isFa ? (isCms ? 'درباره‌ی ما' : 'درباره‌ی دانه') : 'About'}
            </button>
            <button onClick={() => show('guide')}>
              {isFa ? 'راهنمای سفارش' : 'Order guide'}
            </button>
          </nav>
          <div className="header-actions">
            {canSwitchLocale && (
              <button
                type="button"
                className="locale-switch-btn"
                onClick={() => {
                  const next = availableLocales.find((l) => l !== locale) || locale
                  onLocaleChange?.(next)
                }}
                aria-label={locale === 'fa' ? 'Switch to English' : 'تغییر زبان به فارسی'}
              >
                <Globe size={14} />
                <span lang="en">{locale === 'fa' ? 'EN' : 'FA'}</span>
              </button>
            )}
            {showBuyButton && (
              <button
                className="order-button"
                data-magnetic
                onClick={() => show('cart')}
                aria-label={
                  isFa
                    ? `سفارش من، ${formatNumber(count, locale)} فنجان`
                    : `My order, ${formatNumber(count, locale)} items`
                }
                aria-haspopup="dialog"
              >
                <ShoppingBag size={18} strokeWidth={1.65} />
                <span>{isFa ? 'سفارش من' : 'My order'}</span>
                <span className="order-count" key={count}>
                  {formatNumber(count, locale)}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="page-width main-content" ref={page}>
        {isStandaloneReceipt && receiptRoute ? (
          <CmsReceiptView
            orderId={receiptRoute.orderId}
            signature={receiptRoute.signature}
            locale={locale}
            brandLabel={`${displayName.toUpperCase()} / RECEIPT`}
            onBackToMenu={returnToMenuFromReceipt}
            standalone
          />
        ) : (
          <>
            <section className="hero" aria-labelledby="menu-title" ref={hero}>
              <img
                className="hero-image"
                src={heroImageUrl || '/assets/house-latte.webp'}
                width="1792"
                height="592"
                alt={
                  isFa
                    ? 'لاته با طرح برگ در فنجان سفالی، کنار دانه‌های قهوه'
                    : 'Specialty latte art in ceramic cup'
                }
                fetchPriority="high"
              />
              <div className="hero-copy">
                <div className="hero-kicker">
                  <span className="short-rule" />
                  <span lang="en" dir="ltr">
                    THE COFFEE MENU
                  </span>
                  <Rosette />
                </div>
                <h1 id="menu-title">{heroTitle}</h1>
                <p>{heroSubtitle}</p>
                <div className="hero-note">
                  <span className="hero-note-rule" />
                  {tableToken ? (
                    <>
                      <UtensilsCrossed size={14} strokeWidth={1.6} />
                      <span>
                        {isFa ? 'سفارش سر میز فعال است' : 'Table ordering enabled'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Coffee size={14} strokeWidth={1.6} />
                      <span>{heroNote}</span>
                    </>
                  )}
                </div>
              </div>
              <CafeSeal
                label={
                  isCms && site
                    ? `${site.slug.toUpperCase()} · FRESHLY BREWED · `
                    : 'DANEH COFFEE HOUSE · SLOW BREW · '
                }
              />
              <span className="hero-plate" lang="en" dir="ltr">
                <i />
                FIG. 01 — HOUSE LATTE
              </span>
            </section>
            <Menu
              onPick={pick}
              drinks={catalog}
              cmsCategories={categories}
              brandCode={brandCode}
              showEnglishNames={showEnglishNames}
              showBuyButton={showBuyButton}
            />
          </>
        )}
      </main>

      <footer className="site-footer page-width">
        <div className="footer-brand">
          <Rosette />
          <span className="eyebrow">
            {isCms && site ? displayName : 'DANEH COFFEE HOUSE'}
          </span>
        </div>
        <div className="footer-links">
          <button onClick={() => show('about')}>
            {isFa ? (isCms ? 'درباره‌ی ما' : 'درباره‌ی دانه') : 'About'}
          </button>
          <button onClick={() => show('guide')}>
            {isFa ? 'راهنمای سفارش' : 'Order guide'}
          </button>
        </div>
        <a href="#top">
          {isFa ? 'بازگشت به بالا' : 'Back to top'}
          <ArrowUp size={14} />
        </a>
      </footer>

      <Drawer
        open={open}
        onClose={close}
        section={panel}
        brandLabel={isCms ? displayName : 'DANEH COFFEE HOUSE'}
        closeLabel={isFa ? 'بستن پنل' : 'Close panel'}
      >
        {panel === 'product' && product && (
          <ProductView
            key={product.pick}
            stale={cmsStale}
            showBuyButton={showBuyButton}
            drink={product.drink}
            initialSize={product.size}
            cart={cart}
            onAdd={add}
            onCart={() => show('cart')}
          />
        )}
        {panel === 'cart' && (
          <CartView
            cart={cart}
            stale={cmsStale}
            isCms={isCms}
            tableToken={tableToken}
            initialPaymentMethods={site?.payments?.methods ?? []}
            catalog={catalog}
            lastReceipt={Boolean(receipt || receiptRoute)}
            onUpdate={(key, quantity) =>
              setCart((previous) =>
                previous.map((line) =>
                  itemKey(line) === key
                    ? { ...line, quantity: Math.min(MAX_QUANTITY, Math.max(1, quantity)) }
                    : line,
                ),
              )
            }
            onRemove={(key) =>
              setCart((previous) => previous.filter((line) => itemKey(line) !== key))
            }
            onClose={close}
            onReceipt={() => show(receiptRoute ? 'cms-receipt' : 'receipt')}
            onConfirmLocal={confirmLocal}
            onCmsOrderSuccess={handleCmsOrderSuccess}
          />
        )}
        {panel === 'receipt' && receipt && <ReceiptView receipt={receipt} onClose={close} />}
        {panel === 'cms-receipt' && receiptRoute && (
          <CmsReceiptView
            orderId={receiptRoute.orderId}
            signature={receiptRoute.signature}
            locale={locale}
            brandLabel={`${displayName.toUpperCase()} / RECEIPT`}
            onBackToMenu={returnToMenuFromReceipt}
          />
        )}
        {(panel === 'about' || panel === 'guide') && (
          <InfoView
            mode={panel}
            onClose={close}
            locale={locale}
            brandName={displayName}
            aboutContent={aboutContent}
            isCms={isCms}
          />
        )}
      </Drawer>
    </>
  )
}
