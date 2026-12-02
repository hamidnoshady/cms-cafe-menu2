import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Coffee,
  CupSoda,
  Flame,
  LayoutGrid,
  Leaf,
  NotebookText,
  Plus,
  Search,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react'
import gsap from 'gsap'
import { Flip } from 'gsap/Flip'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'
import {
  drinks as fallbackDrinks,
  normalize,
  numberFA,
  sizeLabel,
  sizeName,
  sizeNameEn,
  type Category,
  type Drink,
  type DrinkSize,
  type Filter,
} from '../menu'
import { formatNumber, formatPrice } from '../cms/format'
import { useMoney } from '../cms/money-context'
import type { CmsCategorySummary } from '../cms/client'
import { BrassClip, Rosette } from './Brand'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

gsap.registerPlugin(Flip, ScrollTrigger, useGSAP)

export type PickDrink = (drink: Drink, size?: DrinkSize) => void

const defaultFilters = [
  { id: 'all', nameFa: 'همه منو', shortFa: 'همه', nameEn: 'Full Menu', shortEn: 'All', Icon: LayoutGrid },
  { id: 'classic', nameFa: 'قهوه‌های کلاسیک', shortFa: 'کلاسیک', nameEn: 'Classic Coffee', shortEn: 'Classic', Icon: Coffee },
  { id: 'other', nameFa: 'بدون قهوه', shortFa: 'بدون قهوه', nameEn: 'Non-Coffee', shortEn: 'Other', Icon: Leaf },
  { id: 'signature', nameFa: 'ویژه‌های دانه', shortFa: 'ویژه‌ها', nameEn: 'Signatures', shortEn: 'Specials', Icon: Sparkles },
] as const

const flipTargets = (root: HTMLElement) =>
  root.querySelectorAll<HTMLElement>('.flip-item:not([hidden])')

export function SectionHeading({
  icon,
  title,
  english,
  id,
}: {
  icon: ReactNode
  title: string
  english: string
  id: string
}) {
  return (
    <div className="section-heading" data-reveal>
      <span className="heading-icon">{icon}</span>
      <h2 id={id}>{title}</h2>
      <span className="heading-rule" />
      <span className="eyebrow heading-english" lang="en" dir="ltr">
        {english}
      </span>
    </div>
  )
}

/** Size columns present in the paper menu, in canonical S/M/L/one order. */
function sizeColumns(items: Drink[]): DrinkSize[] {
  const order: DrinkSize[] = ['S', 'M', 'L', 'one']
  const present = order.filter((id) => items.some((d) => d.sizes.some((s) => s.id === id)))
  const extra: DrinkSize[] = []
  for (const drink of items) {
    for (const size of drink.sizes) {
      if (!present.includes(size.id) && !extra.includes(size.id)) extra.push(size.id)
    }
  }
  const columns = [...present, ...extra]
  return columns.length ? columns : (['S', 'M', 'L'] as DrinkSize[])
}

/** Avoid repeating the same Latin drink name as a subtitle when browsing in English. */
function shouldShowEnglishSub(
  name: string,
  english: string | undefined,
  showEnglishNames: boolean,
  isFa: boolean,
): boolean {
  if (!showEnglishNames || !english?.trim()) return false
  if (isFa) return true
  const fold = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  return fold(name) !== fold(english)
}

function PriceTable({
  category,
  titleOverride,
  kickerOverride,
  items,
  onPick,
  showEnglishNames = true,
  showBuyButton = true,
}: {
  category: Exclude<Category, 'signature'>
  titleOverride?: string
  kickerOverride?: string
  items: Drink[]
  onPick: PickDrink
  showEnglishNames?: boolean
  showBuyButton?: boolean
}) {
  const classic = category === 'classic'
  const { currency, locale } = useMoney()
  const isFa = locale !== 'en'
  const compact = currency === 'IRT' && isFa
  const columns = sizeColumns(items)
  const headingTitle = titleOverride ?? (classic ? (isFa ? 'قهوه‌های کلاسیک' : 'Classic Coffee') : isFa ? 'بدون قهوه' : 'Non-Coffee')
  const kicker = kickerOverride ?? (classic ? '01 / THE CLASSICS' : '02 / NON-COFFEE')
  const labels = isFa ? sizeName : sizeNameEn

  return (
    <table className="price-table" data-cols={columns.length}>
      <caption className="sr-only">
        {headingTitle}
        {compact ? '، قیمت به هزار تومان' : ''}
      </caption>
      <colgroup>
        <col className="name-col" />
        {columns.map((id) => (
          <col key={id} className="price-col" />
        ))}
        {showBuyButton && <col className="action-col" />}
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className="table-group-title">
            <span className="table-kicker" lang="en" dir="ltr">
              {kicker}
            </span>
            <span className="table-title">
              <i aria-hidden="true">/</i>
              {headingTitle}
            </span>
          </th>
          {columns.map((s) => (
            <th key={s} scope="col" className="size-th">
              {s === 'S' || s === 'M' || s === 'L' ? (
                <span lang="en" className="size-letter">
                  {s}
                </span>
              ) : null}
              <small>{labels[s] ?? s}</small>
            </th>
          ))}
          {showBuyButton && (
            <th scope="col">
              <span className="sr-only">{isFa ? 'انتخاب' : 'Select'}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {items.map((drink) => {
          const isUnavailable = Boolean(drink.availability && drink.availability !== 'available')
          const statusBadge =
            drink.availability === 'sold_out'
              ? isFa
                ? 'تمام شد'
                : 'Sold out'
              : drink.availability === 'unavailable'
                ? isFa
                  ? 'ناموجود'
                  : 'Unavailable'
                : null

          return (
            <tr
              key={drink.id}
              className={`flip-item${isUnavailable ? ' is-unavailable' : ''}`}
              data-drink={drink.id}
            >
              <th scope="row">
                <button className="table-drink" onClick={() => onPick(drink)}>
                  <span className="drink-name-line">
                    <span>{drink.name}</span>
                    {statusBadge && <span className="availability-pill">{statusBadge}</span>}
                    {!statusBadge && drink.hasModifiers && (
                      <span
                        className="customizable-pill"
                        title={isFa ? 'دارای گزینه‌های افزودنی' : 'Customizable add-ons'}
                      >
                        <SlidersHorizontal size={11} />
                        {isFa ? 'افزودنی' : 'Add-ons'}
                      </span>
                    )}
                  </span>
                  {shouldShowEnglishSub(drink.name, drink.english, showEnglishNames, isFa) ? (
                    <small lang="en" dir="ltr">
                      {drink.english}
                    </small>
                  ) : null}
                </button>
              </th>
              {columns.map((id) => {
                const size = drink.sizes.find((s) => s.id === id)
                const sizeOut = Boolean(size?.availability && size.availability !== 'available')
                return (
                  <td key={id}>
                    {size ? (
                      <button
                        className={`table-price${isUnavailable || sizeOut ? ' price-out' : ''}`}
                        onClick={() => onPick(drink, id)}
                        aria-label={
                          isFa
                            ? `انتخاب ${drink.name}، ${sizeLabel(size, locale)}، ${formatPrice(size.price, currency, locale)}`
                            : `Select ${drink.name}, ${sizeLabel(size, locale)}, ${formatPrice(size.price, currency, locale)}`
                        }
                      >
                        {compact ? numberFA(size.price / 1000) : formatPrice(size.price, currency, locale)}
                      </button>
                    ) : (
                      <span className="unavailable" aria-label={isFa ? 'ارائه نمی‌شود' : 'Not available'}>
                        —
                      </span>
                    )}
                  </td>
                )
              })}
              {showBuyButton && (
                <td>
                  <button
                    className="table-add"
                    onClick={() => onPick(drink)}
                    disabled={isUnavailable}
                    aria-label={isFa ? `سفارش ${drink.name}` : `Order ${drink.name}`}
                  >
                    <Plus size={16} />
                  </button>
                </td>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function PaperMenu({
  items,
  onPick,
  brandCode = 'DANEH / Nº 01',
  showEnglishNames = true,
  showBuyButton = true,
  posCategories,
}: {
  items: Drink[]
  onPick: PickDrink
  brandCode?: string
  showEnglishNames?: boolean
  showBuyButton?: boolean
  posCategories?: CmsCategorySummary[]
}) {
  const { currency, locale } = useMoney()
  const isFa = locale !== 'en'

  // If POS categories exist and there are distinct CMS categories among paper items, group by POS category order
  const posGroups =
    posCategories && posCategories.length > 0
      ? (() => {
          const grouped: Array<{ id: string; name: string; items: Drink[] }> = []
          const used = new Set<string>()
          for (const cat of posCategories) {
            const catItems = items.filter((d) => d.cmsCategoryId === cat.id || d.cmsCategory === cat.name)
            if (catItems.length) {
              grouped.push({ id: cat.id, name: cat.name, items: catItems })
              for (const item of catItems) used.add(item.id)
            }
          }
          const uncategorized = items.filter((d) => !used.has(d.id))
          if (uncategorized.length) {
            grouped.push({
              id: 'other',
              name: isFa ? 'سایر نوشیدنی‌ها' : 'More Drinks',
              items: uncategorized,
            })
          }
          return grouped.length > 0 ? grouped : null
        })()
      : null

  const classic = items.filter((d) => d.category === 'classic')
  const other = items.filter((d) => d.category === 'other')
  const paired = posGroups ? posGroups.length === 2 : classic.length > 0 && other.length > 0

  return (
    <section className="paper-section flip-item" aria-labelledby="paper-heading">
      <SectionHeading
        icon={<NotebookText size={22} strokeWidth={1.6} />}
        title={isFa ? 'منوی کاغذی' : 'The Paper Menu'}
        english="THE PAPER MENU"
        id="paper-heading"
      />
      <div className="clipboard">
        <BrassClip />
        <div className="menu-sheet">
          <div className="sheet-meta">
            <span>
              <span className="tiny-dot" />
              {currency === 'IRT' && isFa
                ? 'قیمت‌ها به هزار تومان'
                : isFa
                  ? 'قیمت‌ها'
                  : 'Menu Prices'}
            </span>
            <span className="mono" dir="ltr" lang="en">
              {brandCode}
            </span>
          </div>
          <div className={`sheet-tables${paired ? ' paired' : ''}`}>
            {posGroups ? (
              posGroups.map((group, idx) => (
                <PriceTable
                  key={group.id}
                  category={idx % 2 === 0 ? 'classic' : 'other'}
                  titleOverride={group.name}
                  kickerOverride={`0${idx + 1} / MENU`}
                  items={group.items}
                  onPick={onPick}
                  showEnglishNames={showEnglishNames}
                  showBuyButton={showBuyButton}
                />
              ))
            ) : (
              <>
                {classic.length > 0 && (
                  <PriceTable
                    category="classic"
                    items={classic}
                    onPick={onPick}
                    showEnglishNames={showEnglishNames}
                    showBuyButton={showBuyButton}
                  />
                )}
                {other.length > 0 && (
                  <PriceTable
                    category="other"
                    items={other}
                    onPick={onPick}
                    showEnglishNames={showEnglishNames}
                    showBuyButton={showBuyButton}
                  />
                )}
              </>
            )}
          </div>
          <div className="sheet-foot">
            <i />
            <Rosette />
            <i />
          </div>
        </div>
      </div>
    </section>
  )
}

function SignatureRow({
  drink,
  index,
  onPick,
  showEnglishNames = true,
  showBuyButton = true,
}: {
  drink: Drink
  index: number
  onPick: PickDrink
  showEnglishNames?: boolean
  showBuyButton?: boolean
}) {
  const { currency, locale } = useMoney()
  const isFa = locale !== 'en'
  const price = drink.sizes[0].price
  const isUnavailable = Boolean(drink.availability && drink.availability !== 'available')
  const statusLabel =
    drink.availability === 'sold_out'
      ? isFa
        ? 'تمام شد'
        : 'Sold out'
      : drink.availability === 'unavailable'
        ? isFa
          ? 'ناموجود'
          : 'Unavailable'
        : null

  return (
    <article
      className={`signature-row flip-item${isUnavailable ? ' is-unavailable' : ''}`}
      data-drink={drink.id}
      data-signature
    >
      <button
        className="signature-main"
        onClick={() => onPick(drink)}
        aria-label={
          isFa
            ? `انتخاب ${drink.name}، ${formatPrice(price, currency, locale)}`
            : `Select ${drink.name}, ${formatPrice(price, currency, locale)}`
        }
      >
        <span className="signature-photo">
          {drink.image ? (
            <img
              src={drink.image}
              alt={drink.name}
              width="800"
              height="631"
              loading={index < 2 ? 'eager' : 'lazy'}
            />
          ) : (
            <span className="signature-photo-placeholder" aria-hidden="true">
              <Coffee size={36} strokeWidth={1.3} />
            </span>
          )}
        </span>
        <span className="signature-copy">
          <span className="signature-kicker">
            <span className="mono" lang="en" dir="ltr">
              {formatNumber(index + 1, locale)} — SIGNATURE
            </span>
            <Badge variant={drink.cold ? 'cold' : 'warm'}>
              {drink.cold ? <Snowflake /> : <Flame />}
              {drink.cold ? (isFa ? 'سرد' : 'Cold') : isFa ? 'گرم' : 'Hot'}
            </Badge>
            {statusLabel && <Badge variant="default">{statusLabel}</Badge>}
            {!statusLabel && drink.hasModifiers && (
              <span className="customizable-pill">
                <SlidersHorizontal size={11} />
                {isFa ? 'قابل سفارشی‌سازی' : 'Customizable'}
              </span>
            )}
          </span>
          <span className="signature-name">{drink.name}</span>
          {shouldShowEnglishSub(drink.name, drink.english, showEnglishNames, isFa) ? (
            <span className="signature-en" lang="en" dir="ltr">
              {drink.english}
            </span>
          ) : null}
          <span className="signature-desc">{drink.description}</span>
          {drink.ingredients && <span className="signature-ingredients">{drink.ingredients}</span>}
        </span>
      </button>
      <div className="signature-side">
        <span className="signature-price">{formatPrice(price, currency, locale)}</span>
        {showBuyButton && (
          <Button
            variant="default"
            size="lg"
            data-magnetic
            disabled={isUnavailable}
            onClick={() => onPick(drink)}
            aria-label={isFa ? `سفارش ${drink.name}` : `Order ${drink.name}`}
          >
            <Plus />
            {isUnavailable
              ? statusLabel
              : isFa
                ? 'افزودن به سفارش'
                : 'Add to order'}
          </Button>
        )}
      </div>
    </article>
  )
}

export function Menu({
  onPick,
  drinks = fallbackDrinks,
  cmsCategories = [],
  brandCode,
  showEnglishNames = true,
  showBuyButton = true,
}: {
  onPick: PickDrink
  drinks?: Drink[]
  cmsCategories?: CmsCategorySummary[]
  brandCode?: string
  showEnglishNames?: boolean
  showBuyButton?: boolean
}) {
  const { locale } = useMoney()
  const isFa = locale !== 'en'
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [mobileSearch, setMobileSearch] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const searchField = useRef<HTMLDivElement>(null)
  const searchToggle = useRef<HTMLButtonElement>(null)
  const board = useRef<HTMLDivElement>(null)
  const pendingFlip = useRef<Flip.FlipState | null>(null)
  const needle = normalize(query)

  const activePosCategories = cmsCategories.filter((cat) =>
    drinks.some((d) => d.cmsCategoryId === cat.id || d.cmsCategory === cat.name),
  )
  const usePosCategoryTabs = activePosCategories.length > 0

  const matches = drinks.filter((d) => {
    const matchesFilter =
      filter === 'all' ||
      (filter.startsWith('cms:')
        ? d.cmsCategoryId === filter.slice(4) || d.cmsCategory === activePosCategories.find((c) => c.id === filter.slice(4))?.name
        : d.category === filter)
    const matchesQuery =
      !needle ||
      normalize([d.name, d.english, d.ingredients, d.cmsCategory ?? ''].join(' ')).includes(needle)
    return matchesFilter && matchesQuery
  })

  const paper = matches.filter((d) => d.category !== 'signature')
  const specials = matches.filter((d) => d.category === 'signature')

  /** Capture the current layout so the next render can be flipped into place. */
  function morph(run: () => void) {
    if (board.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pendingFlip.current = Flip.getState(flipTargets(board.current))
    }
    run()
  }

  useLayoutEffect(() => {
    const state = pendingFlip.current
    pendingFlip.current = null
    if (!state || !board.current) return
    Flip.from(state, {
      duration: 0.6,
      ease: 'power3.inOut',
      absolute: true,
      nested: true,
      scale: true,
      stagger: 0.015,
      onEnter: (elements) =>
        gsap.fromTo(
          elements,
          { opacity: 0, y: 14, scale: 0.97 },
          { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: 'power2.out', stagger: 0.03 },
        ),
      onLeave: (elements) =>
        gsap.to(elements, { opacity: 0, scale: 0.96, duration: 0.25, ease: 'power2.in' }),
    })
  }, [filter])

  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from('[data-reveal]', {
          y: 26,
          opacity: 0,
          duration: 0.9,
          ease: 'power3.out',
          stagger: 0.08,
          delay: 0.12,
        })
        gsap.from('.sheet-tables', {
          y: 34,
          opacity: 0,
          duration: 1,
          ease: 'power3.out',
          delay: 0.2,
        })

        ScrollTrigger.batch('.signature-row', {
          start: 'top 88%',
          once: true,
          onEnter: (batch) =>
            gsap.fromTo(
              batch,
              { y: 48, opacity: 0 },
              { y: 0, opacity: 1, duration: 0.85, ease: 'power3.out', stagger: 0.12 },
            ),
        })

        gsap.utils.toArray<HTMLElement>('.signature-row').forEach((row) => {
          const photo = row.querySelector('.signature-photo img')
          if (!photo) return
          gsap.fromTo(
            photo,
            { yPercent: -3 },
            {
              yPercent: 3,
              ease: 'none',
              scrollTrigger: { trigger: row, start: 'top bottom', end: 'bottom top', scrub: true },
            },
          )
        })
      })
      return () => mm.revert()
    },
    { scope: board },
  )

  function pickFilter(next: string) {
    const value = (next || 'all') as Filter
    if (value === filter) return
    morph(() => setFilter(value))
  }

  function clearAll() {
    morph(() => {
      setFilter('all')
      setQuery('')
    })
    input.current?.focus()
  }

  useGSAP(
    () => {
      if (!mobileSearch || !searchField.current) return
      const mm = gsap.matchMedia()
      mm.add('(max-width: 740px) and (prefers-reduced-motion: no-preference)', () => {
        gsap.from(searchField.current, { opacity: 0, y: -6, duration: 0.24, ease: 'power2.out' })
      })
      return () => mm.revert()
    },
    { dependencies: [mobileSearch], revertOnUpdate: true },
  )

  useLayoutEffect(() => {
    if (mobileSearch) input.current?.focus()
  }, [mobileSearch])

  return (
    <div id="menu" className="menu-area" ref={board}>
      <div className={'menu-toolbar' + (mobileSearch ? ' mobile-search-open' : '')}>
        <ToggleGroup
          type="single"
          dir={isFa ? 'rtl' : 'ltr'}
          value={filter}
          onValueChange={pickFilter}
          aria-label={isFa ? 'دسته‌بندی نوشیدنی‌ها' : 'Drink categories'}
          className="filter-list"
        >
          {usePosCategoryTabs ? (
            <>
              <ToggleGroupItem
                value="all"
                aria-label={isFa ? 'همه منو' : 'Full Menu'}
                className="filter-tab data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-sm"
              >
                <LayoutGrid strokeWidth={1.7} />
                <span className="filter-full">{isFa ? 'همه منو' : 'Full Menu'}</span>
                <span className="filter-short">{isFa ? 'همه' : 'All'}</span>
              </ToggleGroupItem>
              {activePosCategories.map((cat) => (
                <ToggleGroupItem
                  key={cat.id}
                  value={`cms:${cat.id}`}
                  aria-label={cat.name}
                  className="filter-tab data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-sm"
                >
                  <Coffee strokeWidth={1.7} />
                  <span>{cat.name}</span>
                </ToggleGroupItem>
              ))}
            </>
          ) : (
            defaultFilters.map(({ id, nameFa, shortFa, nameEn, shortEn, Icon }) => {
              const name = isFa ? nameFa : nameEn
              const shortName = isFa ? shortFa : shortEn
              return (
                <ToggleGroupItem
                  key={id}
                  value={id}
                  aria-label={name}
                  className="filter-tab data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-sm"
                >
                  <Icon strokeWidth={1.7} />
                  <span className="filter-full">{name}</span>
                  <span className="filter-short">{shortName}</span>
                </ToggleGroupItem>
              )
            })
          )}
        </ToggleGroup>
        <Button
          ref={searchToggle}
          type="button"
          variant="ghost"
          size="icon"
          className="mobile-search-toggle"
          aria-expanded={mobileSearch}
          aria-controls="menu-search"
          aria-label={
            mobileSearch
              ? isFa
                ? 'بستن جست‌وجو'
                : 'Close search'
              : isFa
                ? 'باز کردن جست‌وجو'
                : 'Open search'
          }
          onClick={() => setMobileSearch((open) => !open)}
        >
          {mobileSearch ? <X /> : <Search />}
        </Button>
        <div id="menu-search" role="search" className="search-field" ref={searchField}>
          <Search size={19} strokeWidth={1.7} aria-hidden="true" />
          <Input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && mobileSearch && matchMedia('(max-width: 740px)').matches) {
                e.preventDefault()
                setMobileSearch(false)
                searchToggle.current?.focus()
              }
            }}
            aria-label={isFa ? 'جست‌وجو در منو' : 'Search menu'}
            placeholder={isFa ? 'جست‌وجو در منو…' : 'Search menu…'}
            autoComplete="off"
          />
          {query && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="search-clear"
              onClick={() => {
                morph(() => setQuery(''))
                input.current?.focus()
              }}
              aria-label={isFa ? 'پاک کردن جست‌وجو' : 'Clear search'}
            >
              <X />
            </Button>
          )}
        </div>
      </div>
      <p className="sr-only" aria-live="polite" role="status">
        {isFa
          ? `${formatNumber(matches.length, locale)} نوشیدنی نمایش داده می‌شود.`
          : `${formatNumber(matches.length, locale)} drinks shown.`}
      </p>
      <div className="catalog">
        {paper.length > 0 && (
          <PaperMenu
            items={paper}
            onPick={onPick}
            brandCode={brandCode}
            showEnglishNames={showEnglishNames}
            showBuyButton={showBuyButton}
            posCategories={usePosCategoryTabs ? activePosCategories : undefined}
          />
        )}
        {specials.length > 0 && (
          <section className="signatures flip-item" aria-labelledby="specials-heading">
            <SectionHeading
              icon={<Sparkles size={22} strokeWidth={1.6} />}
              title={isFa ? 'ویژه‌های دانه' : 'Signature Drinks'}
              english="SIGNATURE DRINKS"
              id="specials-heading"
            />
            <div className="signature-list">
              {specials.map((drink) => {
                const index = drinks.filter((d) => d.category === 'signature').indexOf(drink)
                return (
                  <SignatureRow
                    key={drink.id}
                    drink={drink}
                    index={index}
                    onPick={onPick}
                    showEnglishNames={showEnglishNames}
                    showBuyButton={showBuyButton}
                  />
                )
              })}
            </div>
          </section>
        )}
        {matches.length === 0 && (
          <section className="empty-search">
            <CupSoda size={40} strokeWidth={1.3} />
            <h2>
              {drinks.length === 0
                ? isFa
                  ? 'هنوز نوشیدنی‌ای در منو ثبت نشده است'
                  : 'No items in the menu yet'
                : isFa
                  ? 'نوشیدنی‌ای پیدا نشد'
                  : 'No matching drinks'}
            </h2>
            <p>
              {drinks.length === 0
                ? isFa
                  ? 'محصولات منتشرشده در CMS به‌طور خودکار در اینجا نمایش داده می‌شوند.'
                  : 'Published products in Eshobe CMS will appear here automatically.'
                : isFa
                  ? 'نام نوشیدنی یا یکی از ترکیباتش را جست‌وجو کنید.'
                  : 'Try searching by drink name or ingredient.'}
            </p>
            {drinks.length > 0 && (
              <Button variant="outline" size="lg" className="rounded-full" onClick={clearAll}>
                {isFa ? 'نمایش همه‌ی منو' : 'Show full menu'}
              </Button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
