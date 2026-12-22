// free-for.dev catalogue: free-tier developer services, read live from
// github.com/ripienaar/free-for-dev.
//
// Plain JS so the web UI (JARVIS tool + /api/free-for-dev), the CLI
// (scripts/free-for-dev.mjs) and tests share one parser. Types live in
// free-for-dev.d.mts.
//
// The list is fetched from the upstream README at run time and cached in
// memory. Nothing from it is copied into this repo: the upstream repository
// publishes no licence file, so GhostForge links to it and shows its entries
// with attribution instead of bundling a snapshot.

export const SOURCE_REPO = 'https://github.com/ripienaar/free-for-dev'
export const SOURCE_SITE = 'https://free-for.dev'
export const DEFAULT_README_URL = 'https://raw.githubusercontent.com/ripienaar/free-for-dev/master/README.md'
export const ATTRIBUTION = 'free-for.dev (github.com/ripienaar/free-for-dev), community-maintained'

const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 15_000
const MAX_README_BYTES = 4 * 1024 * 1024

// Words that say nothing about which service is wanted.
const STOPWORDS = new Set([
  'a', 'an', 'and', 'any', 'are', 'best', 'can', 'do', 'for', 'free', 'freebies', 'from', 'get', 'give',
  'good', 'have', 'i', 'in', 'is', 'it', 'list', 'me', 'my', 'need', 'of', 'on', 'or', 'plan', 'plans',
  'please', 'service', 'services', 'some', 'suggest', 'that', 'the', 'there', 'tier', 'tiers', 'to',
  'tool', 'tools', 'want', 'what', 'which', 'with', 'without', 'paying', 'cost', 'costs', 'cheap',
  'option', 'options', 'alternative', 'alternatives', 'recommend', 'show', 'find', 'where',
])

// Everyday words → words that appear in the upstream section headings, so
// "free database" finds "Managed Data Services" and "free vps" finds "IaaS".
const QUERY_ALIASES = {
  database: ['data', 'database'], db: ['data', 'database'], postgres: ['data', 'postgres'],
  postgresql: ['data', 'postgres'], mysql: ['data', 'mysql'], mongodb: ['data', 'mongodb'],
  redis: ['data', 'redis'], sql: ['data', 'sql'],
  hosting: ['hosting', 'paas'], host: ['hosting', 'paas'], website: ['hosting', 'web'],
  deploy: ['paas', 'hosting', 'deploy'], server: ['iaas', 'paas', 'server'], vps: ['iaas', 'vps'],
  vm: ['iaas', 'vm'], cloud: ['cloud'], ci: ['ci', 'cd'], cicd: ['ci', 'cd'],
  pipeline: ['ci', 'cd'], auth: ['authentication', 'auth'], login: ['authentication', 'login'],
  sso: ['authentication', 'sso'], oauth: ['authentication', 'oauth'], mail: ['email'],
  smtp: ['email', 'smtp'], ai: ['generative', 'ai'], llm: ['generative', 'llm'], gpt: ['generative', 'ai'],
  ml: ['ml', 'ai'], logs: ['log'], logging: ['log'], metrics: ['monitoring'], uptime: ['monitoring', 'uptime'],
  errors: ['crash', 'exception'], tunnel: ['tunneling'], ngrok: ['tunneling'], websocket: ['socket'],
  queue: ['messaging', 'queue'], pubsub: ['messaging'], kafka: ['messaging', 'kafka'],
  domain: ['domain'], dns: ['dns'], cdn: ['cdn'], ddos: ['cdn', 'protection'],
  storage: ['storage'], files: ['storage'], images: ['media', 'image'], s3: ['storage', 's3'],
  payments: ['payment'], billing: ['payment', 'billing'], analytics: ['analytics'],
  maps: ['maps'], search: ['search'], forms: ['forms'], cms: ['cms'], fonts: ['font'],
  git: ['source', 'git'], repo: ['source', 'repos'], ide: ['ide'], editor: ['ide', 'editor'],
  docker: ['docker'], container: ['docker', 'container'], kubernetes: ['kubernetes'], k8s: ['kubernetes'],
  testing: ['testing'], tests: ['testing'], security: ['security'], ssl: ['pki', 'ssl'], tls: ['pki', 'tls'],
  backend: ['baas', 'backend'], firebase: ['baas', 'firebase'], nocode: ['low-code'], lowcode: ['low-code'],
  screenshot: ['screenshot'], comments: ['commenting'], blog: ['blogging'], translation: ['translation'],
  sms: ['sms', 'mobile', 'number'], push: ['push', 'messaging'], chat: ['collaboration', 'chat'],
}

/** Lower-case slug for an upstream heading, e.g. "CI and CD" → "ci-and-cd". */
export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Markdown inline text → plain text (links keep their label). */
export function plainText(markdown) {
  const text = String(markdown || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
  // No markup survives: every angle bracket goes, so a tag (whole, nested or
  // broken) can never form wherever the text is shown. Tag names that were
  // inside brackets stay as words, which is harmless in a description.
  return text
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Only plain web links are kept, so nothing like javascript: reaches a page. */
export function safeUrl(url) {
  const value = String(url || '').trim()
  if (!/^https?:\/\//i.test(value)) return ''
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : ''
  } catch {
    return ''
  }
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/
// "  * [Name](https://url) - description" (description optional, so provider
// parents such as "  * [Amazon Web Services](https://aws.amazon.com)" match too)
const LINK_ITEM = /^(\s*)[*+-]\s+\[([^\]]+)\]\(([^)\s]+)\)\s*(?:[-–—:]+\s*(.*))?$/

/**
 * Parse the upstream README into categories and services.
 * Only "## " sections after the table of contents are read; anchor-only links
 * and non-http links are skipped; duplicates (same category + url) are dropped.
 */
export function parseFreeForDev(readme) {
  const categories = []
  const items = []
  const seen = new Set()
  let category = null
  let parent = null

  for (const line of String(readme || '').split(/\r?\n/)) {
    const heading = line.match(HEADING)
    if (heading) {
      const level = heading[1].length
      const name = plainText(heading[2])
      if (level === 2 && name && !/table of contents/i.test(name)) {
        const id = slugify(name)
        category = categories.find(c => c.id === id) || null
        if (!category) {
          category = { id, name, count: 0 }
          categories.push(category)
        }
      } else if (level <= 2) {
        category = null
      }
      parent = null
      continue
    }
    if (!category) continue

    const match = line.match(LINK_ITEM)
    if (!match) continue
    const [, indent, rawName, rawUrl, rawDescription] = match
    const url = safeUrl(rawUrl)
    const name = plainText(rawName)
    if (!url || !name) continue

    const depth = indent.replace(/\t/g, '    ').length
    const description = plainText(rawDescription || '')
    if (depth <= 2) parent = { name, depth }
    const provider = parent && depth > parent.depth ? parent.name : undefined

    const key = `${category.id}|${url}|${name.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)

    const item = {
      id: `${category.id}/${slugify(provider ? `${provider} ${name}` : name) || items.length}`,
      name,
      url,
      description,
      category: category.id,
      categoryName: category.name,
    }
    if (provider) item.provider = provider
    items.push(item)
    category.count += 1
  }

  return { categories: categories.filter(c => c.count > 0), items }
}

function tokens(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9+#.]+/).filter(Boolean)
}

/** Query words that carry meaning, each with its heading aliases. */
export function queryTerms(query) {
  const words = [...new Set(tokens(query).filter(w => !STOPWORDS.has(w)))]
  return words.map(word => ({ word, aliases: (QUERY_ALIASES[word] || []).filter(a => a !== word) }))
}

const boundaryCache = new Map()
/** Short terms ("ci", "ai", "db") must match a whole word; longer ones may match inside one. */
function contains(text, term) {
  if (term.length > 3) return text.includes(term)
  let re = boundaryCache.get(term)
  if (!re) {
    re = new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`)
    boundaryCache.set(term, re)
  }
  return re.test(text)
}

/** Match a category by id, exact name, or the start of its name. */
export function findCategory(categories, wanted) {
  const value = String(wanted || '').trim().toLowerCase()
  if (!value || value === 'all') return null
  const slug = slugify(value)
  return categories.find(c => c.id === slug || c.name.toLowerCase() === value)
    || categories.find(c => c.id.startsWith(slug) || c.name.toLowerCase().startsWith(value))
    || categories.find(c => c.id.includes(slug))
    || null
}

/**
 * Rank services for a free-text need. A word in the service name counts most,
 * then its section heading, then its description; every meaningful query word
 * found adds to the score.
 */
export function searchFreeForDev(catalog, { query = '', category = '', limit = 10, offset = 0 } = {}) {
  const { categories, items } = catalog
  const cat = findCategory(categories, category)
  let pool = cat ? items.filter(i => i.category === cat.id) : items
  const terms = queryTerms(query)

  let ranked
  if (!terms.length) {
    ranked = pool
  } else {
    // Rarer words say more about what is wanted ("postgres" over "database"),
    // so a direct hit on a rare word weighs a little more.
    const texts = pool.map(i => `${i.name} ${i.provider || ''} ${i.categoryName} ${i.description}`.toLowerCase())
    const rarity = new Map(terms.map(({ word }) => {
      const df = texts.reduce((n, t) => n + (contains(t, word) ? 1 : 0), 0)
      return [word, 1 + 0.25 * Math.log((pool.length + 1) / (df + 1))]
    }))
    const scored = []
    for (const item of pool) {
      const name = item.name.toLowerCase()
      const provider = (item.provider || '').toLowerCase()
      const heading = item.categoryName.toLowerCase()
      const description = item.description.toLowerCase()
      const hitFor = term => {
        if (name === term) return 12
        let hit = 0
        if (contains(heading, term)) hit = 6
        if (contains(name, term)) hit = Math.max(hit, 5)
        if (provider && contains(provider, term)) hit = Math.max(hit, 4)
        if (contains(description, term)) hit = Math.max(hit, 2)
        return hit
      }
      let score = 0
      let wordsHit = 0
      for (const { word, aliases } of terms) {
        const direct = hitFor(word) * (rarity.get(word) || 1)
        let viaAlias = 0
        for (const alias of aliases) viaAlias = Math.max(viaAlias, hitFor(alias) * 0.8)
        // The stronger signal counts in full; the weaker one breaks ties.
        const best = Math.max(direct, viaAlias) + 0.5 * Math.min(direct, viaAlias)
        if (best) {
          score += best
          wordsHit += 1
        }
      }
      if (!score) continue
      // Prefer services that match every word the user typed.
      if (terms.length > 1 && wordsHit === terms.length) score += 6
      scored.push({ item, score })
    }
    scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    ranked = scored.map(s => s.item)
  }

  const start = Math.max(0, Number(offset) || 0)
  const size = Math.max(1, Math.min(Number(limit) || 10, 500))
  return { category: cat, total: ranked.length, items: ranked.slice(start, start + size) }
}

let cache = null // { url, catalog, fetchedAt }

/**
 * Fetch and parse the live list, cached in memory for six hours. When a
 * refresh fails, the last good copy is returned with stale: true.
 */
export async function loadFreeForDev({ url, force = false, fetchImpl = globalThis.fetch } = {}) {
  const source = url || process.env.GF_FREE_FOR_DEV_URL || DEFAULT_README_URL
  const now = Date.now()
  if (!force && cache && cache.url === source && now - cache.fetchedAt < CACHE_TTL_MS) {
    return { ...cache.catalog, fetchedAt: new Date(cache.fetchedAt).toISOString(), stale: false, source: SOURCE_REPO }
  }

  try {
    const res = await fetchImpl(source, {
      headers: { Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.1' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    if (text.length > MAX_README_BYTES) throw new Error('the list is larger than expected')
    const catalog = parseFreeForDev(text)
    if (!catalog.items.length) throw new Error('no services found in the list')
    cache = { url: source, catalog, fetchedAt: now }
    return { ...catalog, fetchedAt: new Date(now).toISOString(), stale: false, source: SOURCE_REPO }
  } catch (error) {
    if (cache && cache.url === source) {
      return { ...cache.catalog, fetchedAt: new Date(cache.fetchedAt).toISOString(), stale: true, source: SOURCE_REPO }
    }
    throw new Error(`Could not load the free-for.dev list: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Forget the cached copy (tests). */
export function clearFreeForDevCache() {
  cache = null
}

function itemLine(item) {
  const label = item.provider ? `${item.provider} ${item.name}` : item.name
  const desc = item.description ? ` — ${item.description}` : ''
  return `• ${label} [${item.categoryName}]${desc.length > 240 ? `${desc.slice(0, 237)}…` : desc}\n  ${item.url}`
}

/**
 * Plain-text answer for JARVIS / the CLI. With no query or category it lists
 * the categories; otherwise the best matches.
 */
export function formatFreeForDev(catalog, { query = '', category = '', limit = 8 } = {}) {
  const header = `Free-tier services from ${ATTRIBUTION}${catalog.stale ? ' (cached copy; the live list could not be reached)' : ''}:`
  const footer = 'Free tiers change often, so check the provider\'s own pricing page before relying on one.'
  if (!String(query).trim() && !String(category).trim()) {
    const rows = catalog.categories.map(c => `• ${c.name} (${c.count})`)
    return `${header}\n\n${catalog.items.length} services in ${catalog.categories.length} categories:\n${rows.join('\n')}\n\nAsk for a category or a need, e.g. "free Postgres database" or category "Email".\n${SOURCE_SITE}`
  }
  const result = searchFreeForDev(catalog, { query, category, limit })
  if (!result.items.length) {
    const where = result.category ? ` in ${result.category.name}` : ''
    return `${header}\n\nNo match for "${query || category}"${where}. Categories: ${catalog.categories.map(c => c.name).join(', ')}.\n${SOURCE_SITE}`
  }
  const scope = result.category ? ` in ${result.category.name}` : ''
  const more = result.total > result.items.length ? ` (top ${result.items.length} of ${result.total})` : ''
  return `${header}${scope}${more}\n\n${result.items.map(itemLine).join('\n')}\n\n${footer}\nFull list: ${SOURCE_SITE}`
}
