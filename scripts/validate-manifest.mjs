import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ALLOWED_SITE_TYPES = new Set(['business', 'portfolio', 'store'])
const ALLOWED_DESIGN_KEYS = new Set([
  'primary',
  'accent',
  'background',
  'foreground',
  'radius',
  'lineHeight',
])
const ALLOWED_RADII = new Set(['none', 'sm', 'md', 'lg'])
const ALLOWED_DEPLOYMENT_KEYS = new Set([
  'strategy',
  'registryProvider',
  'registryImageRepository',
  'registryVisibility',
])
const ALLOWED_BUILD_KEYS = new Set([
  'buildPack',
  'pack',
  'baseDirectory',
  'dockerfileLocation',
  'installCommand',
  'buildCommand',
  'startCommand',
  'publishDirectory',
  'port',
  'healthCheckPath',
  'isStatic',
])
const ALLOWED_BUILD_PACKS = new Set(['nixpacks', 'dockerfile', 'static', 'dockercompose'])
const ALLOWED_SETTING_TYPES = new Set([
  'boolean',
  'text',
  'number',
  'select',
  'responsiveFontSize',
])
const PLATFORM_ENV_KEYS = new Set([
  'ESHOBE_CMS_URL',
  'ESHOBE_SITE_DOMAIN',
  'ESHOBE_SITE_ID',
  'ESHOBE_API_KEY',
  'ESHOBE_DEFAULT_LOCALE',
  'ESHOBE_LOCALES',
  'ESHOBE_SITE_TYPE',
  'ESHOBE_CURRENCY',
  'ESHOBE_REVALIDATE_SECRET',
  'ESHOBE_CONTRACT_VERSION',
  'ESHOBE_PUBLIC_ORIGIN',
])

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const ENV_KEY_RE = /^[A-Z][A-Z0-9_]{0,63}$/
const GHCR_REPO_RE = /^ghcr\.io\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?(?:\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)+$/

const errors = []
const fail = (msg) => errors.push(msg)

const manifestPath = resolve('eshobe.theme.json')
let manifest
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
} catch (err) {
  console.error(`Failed to read/parse eshobe.theme.json: ${err.message}`)
  process.exit(1)
}

if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
  console.error('eshobe.theme.json must be a JSON object')
  process.exit(1)
}

const SHOWCASE_DATASETS = { 'cafe-menu': 'store', architecture: 'portfolio', retail: 'store', portfolio: 'portfolio', business: 'business' }
if (!manifest.showcase || typeof manifest.showcase !== 'object') {
  fail('showcase.dataset is required for the automatic demo')
} else {
  const key = manifest.showcase.dataset
  if (typeof key !== 'string' || !/^[a-z][a-z0-9-]{0,60}$/.test(key)) fail('showcase.dataset is invalid')
  const expectedType = SHOWCASE_DATASETS[key]
  if (!expectedType) fail(`showcase.dataset ${key} is not a known dataset`)
  if (!Array.isArray(manifest.siteTypes) || !manifest.siteTypes.includes(expectedType)) {
    fail(`showcase.dataset ${key} requires siteTypes to include ${expectedType}`)
  }
}

if (!Number.isInteger(manifest.contractVersion) || manifest.contractVersion < 1) {
  fail('contractVersion must be an integer >= 1')
}

if (typeof manifest.name !== 'string' || !manifest.name.trim()) {
  fail('name must be a non-empty string')
}

if (manifest.siteTypes !== undefined) {
  if (!Array.isArray(manifest.siteTypes) || manifest.siteTypes.length === 0) {
    fail('siteTypes must be a non-empty array when provided')
  } else {
    for (const st of manifest.siteTypes) {
      if (!ALLOWED_SITE_TYPES.has(st)) fail(`Invalid siteType: ${st}`)
    }
  }
}

if (manifest.proxiesApi !== undefined && typeof manifest.proxiesApi !== 'boolean') {
  fail('proxiesApi must be a boolean')
}

if (manifest.design !== undefined) {
  if (!manifest.design || typeof manifest.design !== 'object' || Array.isArray(manifest.design)) {
    fail('design must be an object')
  } else {
    for (const key of Object.keys(manifest.design)) {
      if (!ALLOWED_DESIGN_KEYS.has(key)) fail(`Unknown design key: ${key}`)
    }
    for (const colorKey of ['primary', 'accent', 'background', 'foreground']) {
      if (manifest.design[colorKey] !== undefined && !HEX_COLOR_RE.test(String(manifest.design[colorKey]))) {
        fail(`design.${colorKey} must be a valid hex color`)
      }
    }
    if (manifest.design.radius !== undefined && !ALLOWED_RADII.has(manifest.design.radius)) {
      fail(`design.radius must be one of none|sm|md|lg`)
    }
    if (
      manifest.design.lineHeight !== undefined &&
      (typeof manifest.design.lineHeight !== 'number' ||
        manifest.design.lineHeight < 1.4 ||
        manifest.design.lineHeight > 2.4)
    ) {
      fail('design.lineHeight must be a number between 1.4 and 2.4')
    }
  }
}

if (manifest.deployment !== undefined) {
  if (!manifest.deployment || typeof manifest.deployment !== 'object' || Array.isArray(manifest.deployment)) {
    fail('deployment must be an object')
  } else {
    for (const key of Object.keys(manifest.deployment)) {
      if (!ALLOWED_DEPLOYMENT_KEYS.has(key)) fail(`Unknown deployment key: ${key}`)
    }
    const { strategy, registryProvider, registryImageRepository, registryVisibility } = manifest.deployment
    if (strategy !== 'coolify_build' && strategy !== 'registry_image') {
      fail('deployment.strategy must be coolify_build or registry_image')
    }
    if (strategy === 'registry_image') {
      if (registryProvider !== 'ghcr') {
        fail('deployment.registryProvider must be "ghcr" when strategy is registry_image')
      }
      if (typeof registryImageRepository !== 'string' || !GHCR_REPO_RE.test(registryImageRepository)) {
        fail('deployment.registryImageRepository must match ghcr.io/owner/image (lowercase, no tag/digest)')
      }
    }
    if (
      registryVisibility !== undefined &&
      registryVisibility !== 'public' &&
      registryVisibility !== 'private'
    ) {
      fail('deployment.registryVisibility must be public or private')
    }
  }
}

if (manifest.build !== undefined) {
  if (!manifest.build || typeof manifest.build !== 'object' || Array.isArray(manifest.build)) {
    fail('build must be an object')
  } else {
    for (const key of Object.keys(manifest.build)) {
      if (!ALLOWED_BUILD_KEYS.has(key)) fail(`Unknown build key: ${key}`)
    }
    const pack = manifest.build.buildPack ?? manifest.build.pack
    if (pack !== undefined && !ALLOWED_BUILD_PACKS.has(pack)) {
      fail(`Invalid build.buildPack: ${pack}`)
    }
    for (const pathKey of ['baseDirectory', 'healthCheckPath']) {
      const value = manifest.build[pathKey]
      if (value !== undefined && value !== null) {
        if (typeof value !== 'string' || !value.startsWith('/') || value.includes('..')) {
          fail(`build.${pathKey} must start with "/" and not contain ".."`)
        }
      }
    }
    if (manifest.build.dockerfileLocation !== undefined && manifest.build.dockerfileLocation !== null) {
      if (
        typeof manifest.build.dockerfileLocation !== 'string' ||
        manifest.build.dockerfileLocation.includes('..') ||
        manifest.build.dockerfileLocation.length > 500
      ) {
        fail('build.dockerfileLocation must be a safe path <= 500 chars')
      }
    }
    if (manifest.build.port !== undefined) {
      const port = Number(manifest.build.port)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        fail('build.port must be an integer between 1 and 65535')
      }
    }
  }
}

if (manifest.env !== undefined) {
  if (!Array.isArray(manifest.env) || manifest.env.length > 50) {
    fail('env must be an array of at most 50 entries')
  } else {
    const seen = new Set()
    for (const entry of manifest.env) {
      if (!entry || typeof entry !== 'object') {
        fail('env entry must be an object')
        continue
      }
      if (typeof entry.key !== 'string' || !ENV_KEY_RE.test(entry.key)) {
        fail(`Invalid env key: ${entry.key}`)
      } else if (seen.has(entry.key)) {
        fail(`Duplicate env key: ${entry.key}`)
      } else {
        seen.add(entry.key)
      }
      const source = entry.source ?? 'tenant'
      if (source !== 'tenant' && source !== 'platform') {
        fail(`Invalid env source for ${entry.key}: ${source}`)
      }
      if (source === 'tenant' && PLATFORM_ENV_KEYS.has(entry.key)) {
        fail(`Protected platform env key cannot be declared as tenant: ${entry.key}`)
      }
    }
  }
}

if (manifest.settings !== undefined) {
  if (!manifest.settings || typeof manifest.settings !== 'object' || Array.isArray(manifest.settings)) {
    fail('settings must be an object')
  } else {
    const keys = Object.keys(manifest.settings)
    if (keys.length > 50) fail('settings cannot have more than 50 entries')
    for (const key of keys) {
      const def = manifest.settings[key]
      if (!def || typeof def !== 'object' || !ALLOWED_SETTING_TYPES.has(def.type)) {
        fail(`Invalid setting type for ${key}: ${def?.type}`)
      }
    }
  }
}

if (manifest.contentSlots !== undefined) {
  if (!Array.isArray(manifest.contentSlots) || manifest.contentSlots.length > 50) {
    fail('contentSlots must be an array of at most 50 entries')
  }
}

if (errors.length > 0) {
  console.error('eshobe.theme.json validation failed:')
  for (const err of errors) console.error(`  - ${err}`)
  process.exit(1)
}

console.log(
  `eshobe.theme.json valid (key=${manifest.key ?? manifest.name}, strategy=${manifest.deployment?.strategy ?? 'default'}, contractVersion=${manifest.contractVersion})`,
)
