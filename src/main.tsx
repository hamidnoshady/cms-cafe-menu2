import { StrictMode, useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { loadCmsMenu, type CmsMenuPayload } from './cms/client'
import { localeHref } from './cms/format'
import { MoneyContext } from './cms/money-context'
import { drinks } from './menu'

function detectUrlLocale(pathname: string): string | undefined {
  if (pathname === '/en' || pathname.startsWith('/en/')) return 'en'
  if (pathname === '/fa' || pathname.startsWith('/fa/')) return 'fa'
  return undefined
}

function Root({ initialCms }: { initialCms: CmsMenuPayload | null }) {
  const [cms, setCms] = useState<CmsMenuPayload | null>(initialCms)

  const handleLocaleChange = useCallback(
    async (nextLocale: string) => {
      if (!cms) return
      const fresh = await loadCmsMenu(nextLocale)
      if (!fresh) return
      setCms(fresh)
      const stripped = window.location.pathname.replace(/^\/(?:fa|en)(?=\/|$)/, '') || '/'
      const nextPath = localeHref(stripped, fresh.locale, fresh.site.defaultLocale || 'fa')
      window.history.replaceState({}, '', `${nextPath}${window.location.search}`)
    },
    [cms],
  )

  const catalog = cms?.drinks ?? drinks
  const currency = cms?.site.store.currency ?? 'IRT'
  const locale = cms?.locale ?? 'fa'
  const cartKey = cms ? `daneh.cart.cms.${cms.site.slug}.v1` : undefined

  return (
    <MoneyContext.Provider value={{ currency, locale }}>
      <App
        catalog={catalog}
        categories={cms?.categories ?? []}
        cartKey={cartKey}
        currency={currency}
        locale={locale}
        isCms={Boolean(cms)}
        site={cms?.site ?? null}
        initialStale={cms?.stale ?? false}
        homeBlock={cms?.homeBlock}
        aboutContent={cms?.about}
        heroImageUrl={cms?.heroImageUrl}
        onLocaleChange={handleLocaleChange}
      />
    </MoneyContext.Provider>
  )
}

async function start() {
  const requestedLocale = detectUrlLocale(window.location.pathname)
  const cms = await loadCmsMenu(requestedLocale)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root initialCms={cms} />
    </StrictMode>,
  )
}

void start()
