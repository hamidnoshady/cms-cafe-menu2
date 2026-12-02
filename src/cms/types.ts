/**
 * Eshobe CMS — Full Theme API & Café Menu types (THEME_API.md, theme-cafe-menu.md,
 * THEME_SETTINGS_STANDARD.md, payment-gateways.md — contractVersion = 1).
 *
 * Tenant always comes from the same-origin `/api/*` proxy (proxiesApi) —
 * never from a query param, and the site API key never reaches the browser.
 */

export type CurrencyCode = 'IRT' | 'IRR' | 'USD' | 'EUR'

export type SiteTheme = {
  primary?: string | null
  accent?: string | null
  background?: string | null
  foreground?: string | null
  radius?: 'none' | 'sm' | 'md' | 'lg' | null
  lineHeight?: number | null
}

export type CmsMedia = {
  id: string
  url?: string | null
  alt?: string | null
  mimeType?: string | null
  width?: number | null
  height?: number | null
  updatedAt?: string | null
  sizes?: Record<string, { url?: string | null } | undefined> | null
} | null

export type PaymentMethodOption = {
  id: string
  label: string
  labelEn?: string | null
  blurb?: string | null
  kind: 'psp' | 'bnpl' | string
  mode?: 'live' | 'sandbox' | string
  priority?: number
  requiresMobile?: boolean
  minAmount?: number | null
  maxAmount?: number | null
}

export type ResponsiveFontSizeBreakpoint = {
  desktop?: number
  tablet?: number
  mobile?: number
}

export type ResponsiveFontSizeValue = {
  desktop: number
  tablet: number
  mobile: number
  unit?: 'px'
  locales?: Partial<Record<'fa' | 'en', ResponsiveFontSizeBreakpoint>>
}

export type ThemeBinding = {
  id: string
  type: 'page' | 'post' | 'category' | 'form' | 'media'
  slug?: string | null
  title?: string | null
  url?: string | null
  alt?: string | null
} | null

export type ThemeRuntimeSettings = {
  titleSize?: ResponsiveFontSizeValue
  headingSize?: ResponsiveFontSizeValue
  bodySize?: ResponsiveFontSizeValue
  applySiteColors?: boolean
  showEnglishNames?: boolean
  heroSubtitle?: string
  heroNote?: string
  [key: string]: unknown
}

export type SiteDescriptor = {
  availableLocales: string[]
  blocks: string[]
  contractVersion: number
  defaultLocale: string
  domain: string
  branding?: {
    displayName?: string | null
    displayNameFa?: string | null
    shortName?: string | null
    tagline?: string | null
    primaryLogo?: CmsMedia
    compactLogo?: CmsMedia
    homeLogo?: CmsMedia
    lightLogo?: CmsMedia
    darkLogo?: CmsMedia
    favicon?: CmsMedia
    socialImage?: CmsMedia
    logo?: CmsMedia
    logoCompact?: CmsMedia
    defaultOgImage?: CmsMedia
    [key: string]: unknown
  } | null
  media: { basePath: string; origin: string }
  menus?: {
    items?: Array<{
      id: string
      slug: string
      name: string
      location?: string | null
      locations?: string[]
      updatedAt?: string | null
    }>
    locations?: string[]
  } | null
  name: string
  slug: string
  status: 'active' | 'suspended' | 'archived'
  store: { currency: CurrencyCode; paymentProvider: string }
  payments?: {
    currency?: CurrencyCode
    defaultProvider?: string | null
    methods?: PaymentMethodOption[]
  } | null
  theme?: SiteTheme | null
  themeRuntime?: {
    theme?: { key?: string | null }
    package?: { key?: string | null }
    settingsVersion?: number
    settings?: ThemeRuntimeSettings
    bindings?: Record<string, ThemeBinding>
  } | null
  type: 'business' | 'portfolio' | 'store'
  id?: string
}

export type LexicalNode = {
  type?: string
  text?: string
  children?: LexicalNode[]
  fields?: Record<string, unknown>
  [key: string]: unknown
}

export type LexicalValue = { root?: LexicalNode } | null | undefined

export type CmsTerm =
  | {
      id?: string
      name?: string | null
      title?: string | null
      slug?: string | null
      description?: string | null
      menuOrder?: number | null
      menuSourceId?: string | null
    }
  | string

export type CmsModifierOption = {
  sourceId?: string | null
  label?: string | null
  priceDelta?: number | null
  active?: boolean | null
  menuOrder?: number | null
}

export type CmsModifierGroup = {
  sourceId?: string | null
  label?: string | null
  minSelections?: number | null
  maxSelections?: number | null
  active?: boolean | null
  menuOrder?: number | null
  options?: CmsModifierOption[] | null
}

export type CmsProduct = {
  id: string
  title: string
  slug: string
  summary?: string | null
  image?: CmsMedia | string | null
  price: number
  compareAtPrice?: number | null
  sku?: string | null
  trackInventory?: boolean | null
  inventory?: number | null
  externalInventory?: boolean | null
  menuAvailability?: 'available' | 'sold_out' | 'unavailable' | null
  menuSourceSystem?: string | null
  menuSourceId?: string | null
  menuOrder?: number | null
  modifierGroups?: CmsModifierGroup[] | null
  body?: LexicalValue
  productType?: 'simple' | 'variable' | 'grouped' | 'external' | null
  attributes?: Array<{
    key?: string | null
    name?: string | null
    visible?: boolean | null
    usedForVariation?: boolean | null
    options?: Array<{ value?: string | null }> | null
  }> | null
  variations?: Array<{
    key?: string | null
    label?: string | null
    sku?: string | null
    price: number
    compareAtPrice?: number | null
    trackInventory?: boolean | null
    inventory?: number | null
    menuAvailability?: 'available' | 'sold_out' | 'unavailable' | null
    image?: CmsMedia | string | null
    attributeValues?: Record<string, string | null | undefined> | null
    active?: boolean | null
  }> | null
  gallery?: Array<CmsMedia | string> | null
  terms?: CmsTerm[] | null
  externalUrl?: string | null
  buttonText?: string | null
  _status?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export type CmsPageBlock = {
  blockType: string
  mode?: 'catalog' | 'cafe' | string
  populateBy?: 'collection' | 'selection' | string
  limit?: number | null
  columns?: number | null
  showBuyButton?: boolean | null
  heading?: string | null
  intro?: string | null
  columnsContent?: unknown[]
  richText?: LexicalValue
  content?: LexicalValue
  [key: string]: unknown
}

export type CmsPage = {
  id: string
  title?: string | null
  slug?: string | null
  hero?: {
    heading?: string | null
    subheading?: string | null
    media?: CmsMedia | string | null
  } | null
  layout?: CmsPageBlock[] | null
  meta?: {
    title?: string | null
    description?: string | null
  } | null
}

export type Paged<T> = {
  docs: T[]
  totalDocs: number
  limit: number
  totalPages: number
  page: number
  hasPrevPage: boolean
  hasNextPage: boolean
}

export type ServiceMode = 'dine_in' | 'takeaway'
export type PaymentChoice = 'counter' | 'online'
export type OrderPaymentStatus = 'pending' | 'paid' | 'cancelled' | 'refunded'
export type FulfillmentState =
  | 'awaiting_approval'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'rejected'
  | 'cancelled'

export type ModifierChoice = {
  groupId: string
  optionIds: string[]
}

export type ModifierSnapshot = {
  groupSourceId: string
  groupLabel: string
  optionSourceId: string
  optionLabel: string
  priceDelta: number
  quantity: number
}

export type CheckoutLinePayload = {
  product: string
  variation?: string
  quantity: number
  modifiers?: ModifierChoice[]
}

export type CheckoutRequestPayload = {
  items: CheckoutLinePayload[]
  name: string
  phone: string
  email?: string
  note?: string
  locale: string
  checkoutRequestId: string
  serviceMode: ServiceMode
  tableToken?: string
  paymentChoice: PaymentChoice
  gateway?: string
}

export type CheckoutResponse = {
  ok?: boolean
  retry?: boolean
  pending?: boolean
  orderId?: string
  reference?: string
  confirmationUrl?: string | null
  redirectUrl?: string | null
  message?: string
  available?: number
  methods?: PaymentMethodOption[]
}

export type CmsOrderReceiptItem = {
  product?: string | { id?: string }
  productTitle: string
  variationKey?: string | null
  variationLabel?: string | null
  sku?: string | null
  quantity: number
  unitPrice: number
  subtotal?: number
  taxTotal?: number
  total: number
  modifiers?: ModifierSnapshot[] | null
}

export type CmsOrderReceipt = {
  id: string
  reference: string
  status: OrderPaymentStatus
  currency: CurrencyCode
  createdAt: string
  items: CmsOrderReceiptItem[]
  subtotal: number
  discountTotal: number
  shippingTotal: number
  taxTotal: number
  fees?: Array<{ name?: string | null; total: number }>
  total: number
  buyer?: {
    name?: string | null
    note?: string | null
  } | null
  payment?: {
    provider?: string | null
    reference?: string | null
    paidAt?: string | null
  } | null
  refunds?: Array<{
    amount: number
    reason?: string | null
    refundedAt?: string | null
    transactionId?: string | null
  }>
  cafe?: {
    serviceMode?: ServiceMode | null
    paymentChoice?: PaymentChoice | null
    fulfillment?: FulfillmentState | null
    fulfillmentAt?: string | null
    fulfillmentReason?: string | null
    tableLabel?: string | null
  } | null
  paymentInstructions?: string | null
}
