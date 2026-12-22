'use client'

import { useCallback, useEffect, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import HFModelCard, { type HFModel } from '@/components/HFModelCard'
import { NETWORK_FAILURE, markRequestBody, readMarkResponse, type MarkResult } from '@/lib/marketplace-client'

interface MarketplaceItem {
  id: string
  name: string
  type: string
  category: string
  description: string
  source: string
  tags?: string[]
  install_command?: string
  installed?: boolean
}

interface AwesomeApp {
  id: string
  name: string
  path: string
  category: string
  description: string
  url: string
}

type Tab = 'claude' | 'commands' | 'huggingface' | 'awesome' | 'freedev'

interface FreeDevItem {
  id: string
  name: string
  url: string
  description: string
  category: string
  categoryName: string
  provider?: string
}

interface FreeDevCategory {
  id: string
  name: string
  count: number
}

interface FreeDevResponse {
  items: FreeDevItem[]
  categories: FreeDevCategory[]
  total: number
  offset: number
  fetchedAt?: string
  stale?: boolean
  error?: string
}

interface Source {
  id: string
  name: string
  type: string
  description: string
  url?: string
  docs?: string
  install_command?: string
  install_alt?: string
  install_claude_code?: string
  verify_command?: string
  categories?: string[]
}

const TYPE_COLORS: Record<string, string> = {
  skill:        'bg-violet-900/60 text-violet-300 border-violet-700',
  agent:        'bg-sky-900/60 text-sky-300 border-sky-700',
  template:     'bg-amber-900/60 text-amber-300 border-amber-700',
  'model-agent':'bg-emerald-900/60 text-emerald-300 border-emerald-700',
  tool:         'bg-rose-900/60 text-rose-300 border-rose-700',
}

const TYPE_ICONS: Record<string, string> = {
  skill: '⚡', agent: '🤖', template: '📋', 'model-agent': '🧠', tool: '🔧',
}

const CATEGORY_ICONS: Record<string, string> = {
  Quality: '✅', Security: '🔒', Git: '⚙️', Frontend: '🎨',
  Accessibility: '♿', 'AI Models': '🧠', Database: '🗄️', Architecture: '🏛️',
  DevOps: '🐳', Code: '💻', Search: '🔍', Learning: '🎓', Deployment: '🚀',
  Design: '🎨', 'Mac Control': '🖥️', 'Project Management': '🗂️', 'Claude Code Mods': '🧩',
}

const HF_SORT_OPTIONS = [
  { value: 'downloads', label: 'Most Downloads' },
  { value: 'likes', label: 'Most Likes' },
  { value: 'lastModified', label: 'Recently Updated' },
] as const

const HF_TYPE_FILTERS = [
  { value: 'all', label: 'All Types' },
  { value: 'LLM', label: '💬 LLM' },
  { value: 'Vision', label: '👁️ Vision' },
  { value: 'Audio', label: '🔊 Audio' },
  { value: 'Diffusion', label: '🎨 Diffusion' },
  { value: 'Other', label: '📦 Other' },
] as const

const AWESOME_CATEGORY_ICONS: Record<string, string> = {
  agents: '🤖', rag: '📚', voice: '🔊', 'multi-agent': '👥',
  'generative-ui': '🎨', 'computer-use': '🖥️', code: '💻', creative: '✨', other: '📦',
}

export default function MarketplacePage() {
  const [activeTab, setActiveTab] = useState<Tab>('claude')

  return (
    <div className="min-h-[100dvh] bg-[#030712]" style={{ backgroundImage: 'radial-gradient(ellipse 80% 40% at 50% -5%, #0a1a2e50, transparent)' }}>
      {/* ── Header ── */}
      <header className="sticky top-[var(--nav-h)] z-10 border-b border-white/[0.06] bg-[#030712]/90 backdrop-blur">
        <div className="flex items-center gap-2 px-4 py-2.5">
          <Link href="/dashboard" className="text-gray-500 hover:text-white transition text-lg leading-none"><span aria-hidden="true">‹</span><span className="sr-only">Back to dashboard</span></Link>
          <span className="text-sm font-bold text-white">👻 GhostForge</span>
          <h1 className="sr-only text-[10px] font-mono font-normal text-gray-600 sm:not-sr-only">MARKETPLACE</h1>
          <div className="ms-auto flex items-center gap-2">
            <Link href="/settings" className="rounded border border-amber-800/50 bg-amber-950/30 px-2 py-1 text-xs text-amber-300 hover:bg-amber-900/40 transition">
              ⚙️ Models
            </Link>
            <Link href="/features" className="rounded border border-violet-800/50 bg-violet-950/30 px-2 py-1 text-xs text-violet-300 hover:bg-violet-900/40 transition">
              🔧 Features
            </Link>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-0.5 overflow-x-auto px-4 pt-1 [&>*]:shrink-0">
          {([
            { key: 'claude' as Tab, label: 'Claude Marketplace', icon: '🧩' },
            { key: 'commands' as Tab, label: 'Commands', icon: '⚡' },
            { key: 'huggingface' as Tab, label: 'HuggingFace', icon: '🤗' },
            { key: 'awesome' as Tab, label: 'Awesome LLM Apps', icon: '🏆' },
            { key: 'freedev' as Tab, label: 'Free for Dev', icon: '🆓' },
          ]).map(tab => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`rounded-t px-3 py-1.5 text-xs font-medium transition border border-b-0 ${
                activeTab === tab.key
                  ? 'border-white/[0.12] bg-white/[0.06] text-white'
                  : 'border-transparent text-gray-600 hover:text-gray-400'
              }`}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>
      </header>

      {activeTab === 'claude' && <ClaudeTab />}
      {activeTab === 'commands' && <CommandsTab />}
      {activeTab === 'huggingface' && <HuggingFaceTab />}
      {activeTab === 'awesome' && <AwesomeLLMTab />}
      {activeTab === 'freedev' && <FreeForDevTab />}
    </div>
  )
}

/* ─────────────────────── Shared install-mark state ─────────────────────── */

interface MarketplaceResponse {
  items?: MarketplaceItem[]
  sources?: Source[]
  installed?: string[]
  marked?: string[]
  canEdit?: boolean
}

/**
 * Loads /api/marketplace and owns the installed/marked sets for a tab.
 * installed = verified installs (the TUI ran the command, or the catalog ships
 * it); marked = marked installed by hand on the web (nothing ran). Busy ids are
 * tracked in a Set so several cards can be in flight at once, and every
 * failure is shown instead of swallowed.
 */
function useMarketplaceMarks() {
  const router = useRouter()
  const [data, setData] = useState<MarketplaceResponse>({})
  const [installed, setInstalled] = useState<Set<string>>(new Set())
  const [marked, setMarked] = useState<Set<string>>(new Set())
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/marketplace')
      if (res.status === 401) { router.push('/login'); return }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json() as MarketplaceResponse
      setData(body)
      setInstalled(new Set(body.installed ?? []))
      setMarked(new Set(body.marked ?? []))
      setCanEdit(body.canEdit === true)
    } catch {
      setError('Could not load the marketplace. Reload the page to try again.')
    }
    setLoading(false)
  }, [router])

  useEffect(() => { void load() }, [load])

  const toggle = useCallback(async (id: string, mark: boolean) => {
    setBusy(prev => new Set(prev).add(id))
    setError(null)
    let result: MarkResult
    try {
      const res = await fetch('/api/marketplace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: markRequestBody(id, mark),
      })
      result = await readMarkResponse(res)
    } catch {
      result = NETWORK_FAILURE
    }
    if (result.ok) {
      setInstalled(new Set(result.installed))
      setMarked(new Set(result.marked))
    } else if (result.unauthorized) {
      router.push('/login')
    } else {
      setError(result.error)
    }
    setBusy(prev => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }, [router])

  return { data, installed, marked, canEdit, loading, busy, error, setError, toggle }
}

function MarkError({ error, onDismiss }: { error: string | null; onDismiss: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="mx-4 mb-2 flex items-start gap-2 rounded-lg border border-red-800/50 bg-red-950/30 px-3 py-2 text-xs text-red-300">
      <span className="flex-1">{error}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss error" className="text-red-400 hover:text-white">✕</button>
    </div>
  )
}

/* ─────────────────────── Claude Marketplace Tab ─────────────────────── */

function ClaudeTab() {
  const { data, installed, marked, canEdit, loading, busy, error, setError, toggle } = useMarketplaceMarks()
  const sources = useMemo(() => data.sources ?? [], [data.sources])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [copied, setCopied] = useState<string | null>(null)

  const copy = useCallback((id: string, cmd: string) => {
    void navigator.clipboard?.writeText(cmd).then(() => {
      setCopied(id)
      setTimeout(() => setCopied(c => (c === id ? null : c)), 1500)
    }).catch(() => {})
  }, [])

  const categories = useMemo(
    () => [...new Set(sources.flatMap(s => s.categories ?? []))].sort(),
    [sources],
  )

  const filtered = sources.filter(s => {
    if (category !== 'all' && !(s.categories ?? []).includes(category)) return false
    if (search) {
      const q = search.toLowerCase()
      if (!s.name.toLowerCase().includes(q) && !s.description.toLowerCase().includes(q) &&
          !(s.categories ?? []).some(c => c.toLowerCase().includes(q))) return false
    }
    return true
  })

  return (
    <main>
      <div className="space-y-2 px-4 py-3">
        <input
          type="search"
          placeholder="Search Claude skills, plugins, MCP servers, tools…"
          aria-label="Search Claude skills, plugins, MCP servers, and tools"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-white/20"
        />
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {['all', ...categories].map(c => (
            <button key={c} type="button" onClick={() => setCategory(c)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${category === c ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
              {c === 'all' ? 'All' : c}
            </button>
          ))}
        </div>
        <span className="text-[10px] text-gray-600">{filtered.length} of {sources.length} entries</span>
      </div>
      <MarkError error={error} onDismiss={() => setError(null)} />

      <div className="px-4 pb-8 max-w-6xl mx-auto">
        {loading ? (
          <div role="status" className="flex h-40 items-center justify-center">
            <span className="sr-only">Loading…</span>
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-transparent border-t-fuchsia-400" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-600">No entries match your search.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map(s => {
              const isVerified = installed.has(s.id)
              const isMarked = marked.has(s.id)
              const isInstalled = isVerified || isMarked
              const isBusy = busy.has(s.id)
              const cmd = s.install_claude_code || s.install_command || ''
              return (
                <div key={s.id}
                  className={`flex min-w-0 flex-col gap-2 break-words rounded-lg border p-3 transition ${isInstalled ? 'border-emerald-800/40 bg-emerald-950/10' : 'border-white/[0.06] bg-[#080d18] hover:border-white/[0.12]'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-gray-100 leading-tight">{s.name}</p>
                    {isInstalled && <span className="shrink-0 text-[10px] text-emerald-500">{isVerified ? '✓ installed' : '✓ marked installed'}</span>}
                  </div>
                  <p className="text-[11px] text-gray-500 leading-snug line-clamp-4">{s.description}</p>
                  {s.categories && s.categories.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {s.categories.slice(0, 4).map(c => (
                        <span key={c} className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-gray-600">#{c}</span>
                      ))}
                    </div>
                  )}
                  {cmd && (
                    <button type="button" onClick={() => copy(s.id, cmd)}
                      title="Copy install command"
                      className="rounded border border-white/[0.08] bg-black/30 px-2 py-1 text-start font-mono text-[10px] text-gray-400 hover:border-white/20 truncate">
                      {copied === s.id ? '✓ copied' : `$ ${cmd}`}
                    </button>
                  )}
                  <div className="mt-auto flex gap-1.5">
                    {canEdit && (
                      <button type="button" onClick={() => toggle(s.id, !isInstalled)} disabled={isBusy} aria-busy={isBusy}
                        className={`flex-1 rounded border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                          isInstalled
                            ? 'border-red-800/50 bg-red-950/30 text-red-400 hover:bg-red-900/40'
                            : 'border-sky-800/50 bg-sky-950/30 text-sky-300 hover:bg-sky-900/40'
                        }`}>
                        {isBusy ? '…' : isInstalled ? 'Mark not installed' : 'Mark installed'}
                      </button>
                    )}
                    {s.url && (
                      <a href={s.url} target="_blank" rel="noopener noreferrer"
                        className="rounded border border-white/[0.08] px-3 py-1.5 text-center text-xs font-medium text-gray-400 hover:border-white/20 hover:text-white">
                        Open ↗
                      </a>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </main>
  )
}

/* ─────────────────────── Commands Tab ─────────────────────── */

function CommandsTab() {
  const { data, installed, marked, canEdit, loading, busy, error, setError, toggle } = useMarketplaceMarks()
  const items = useMemo(() => data.items ?? [], [data.items])
  const [filter, setFilter] = useState<'all' | 'installed' | string>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [copied, setCopied] = useState<string | null>(null)

  const copy = useCallback((id: string, cmd: string) => {
    void navigator.clipboard?.writeText(cmd).then(() => {
      setCopied(id)
      setTimeout(() => setCopied(c => (c === id ? null : c)), 1500)
    }).catch(() => {})
  }, [])

  const isListed = (id: string) => installed.has(id) || marked.has(id)
  const listedCount = items.filter(i => isListed(i.id)).length

  const categories = [...new Set(items.map(i => i.category))]
  const types = [...new Set(items.map(i => i.type))]

  const filtered = items.filter(item => {
    if (filter === 'installed' && !isListed(item.id)) return false
    if (filter !== 'all' && filter !== 'installed' && item.category !== filter) return false
    if (typeFilter !== 'all' && item.type !== typeFilter) return false
    if (search && !item.name.toLowerCase().includes(search.toLowerCase()) &&
        !item.description.toLowerCase().includes(search.toLowerCase()) &&
        !(item.tags ?? []).some(t => t.toLowerCase().includes(search.toLowerCase()))) return false
    return true
  })

  return (
    <main>
      {/* Search + filters */}
      <div className="space-y-2 px-4 py-3">
        <input
          type="search"
          placeholder="Search plugins, agents, templates…"
          aria-label="Search plugins, agents, and templates"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-white/20"
        />
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {['all', 'installed'].map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${filter === f ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
              {f === 'all' ? 'All' : `✅ Installed (${listedCount})`}
            </button>
          ))}
          <div className="w-px bg-white/[0.06] mx-1 shrink-0" />
          {categories.map(cat => (
            <button key={cat} type="button" onClick={() => setFilter(filter === cat ? 'all' : cat)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${filter === cat ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
              {CATEGORY_ICONS[cat] ?? '📦'} {cat}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {['all', ...types].map(t => (
            <button key={t} type="button" onClick={() => setTypeFilter(t)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition border ${typeFilter === t ? 'border-white/20 bg-white/10 text-white' : 'border-transparent text-gray-600 hover:text-gray-400'}`}>
              {t === 'all' ? 'All types' : `${TYPE_ICONS[t] ?? '📦'} ${t}`}
            </button>
          ))}
        </div>
        <span className="text-[10px] text-gray-600">{filtered.length} items</span>
        <p className="text-[10px] text-gray-600">
          The web UI does not run installers. Copy the command and run it in your terminal, or install from the TUI
          (Marketplace → Install Item); &quot;Mark installed&quot; only records it here.
        </p>
      </div>
      <MarkError error={error} onDismiss={() => setError(null)} />

      <div className="px-4 pb-8 max-w-6xl mx-auto">
        {loading ? (
          <div role="status" className="flex h-40 items-center justify-center">
            <span className="sr-only">Loading…</span>
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-transparent border-t-sky-400" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-600">No items match your search.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map(item => {
              const isVerified = installed.has(item.id)
              const isMarked = !isVerified && marked.has(item.id)
              const isInstalled = isVerified || isMarked
              const isBusy = busy.has(item.id)
              return (
                <div key={item.id}
                  className={`flex flex-col gap-2 rounded-lg border p-3 transition ${isInstalled ? 'border-emerald-800/40 bg-emerald-950/10' : 'border-white/[0.06] bg-[#080d18] hover:border-white/[0.12]'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${TYPE_COLORS[item.type] ?? TYPE_COLORS.tool}`}>
                        {TYPE_ICONS[item.type] ?? '📦'} {item.type}
                      </span>
                      <span className="text-[10px] text-gray-600">{CATEGORY_ICONS[item.category] ?? ''} {item.category}</span>
                    </div>
                    {isVerified && <span className="text-[10px] text-emerald-500 shrink-0">✓ installed</span>}
                    {isMarked && <span className="text-[10px] text-amber-400 shrink-0" title="Marked by hand; no installer ran">☑ marked</span>}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-gray-100">{item.name}</p>
                    <p className="mt-0.5 text-[11px] text-gray-500 leading-snug">{item.description}</p>
                  </div>
                  {item.tags && item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.tags.slice(0, 3).map(tag => (
                        <span key={tag} className="rounded bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-gray-600">#{tag}</span>
                      ))}
                    </div>
                  )}
                  {item.install_command && (
                    <button type="button" onClick={() => copy(item.id, item.install_command ?? '')}
                      title="Copy install command"
                      className="rounded border border-white/[0.08] bg-black/30 px-2 py-1 text-start font-mono text-[10px] text-gray-400 hover:border-white/20 truncate">
                      {copied === item.id ? '✓ copied' : `$ ${item.install_command}`}
                    </button>
                  )}
                  {canEdit && (
                    <button type="button" onClick={() => toggle(item.id, !isInstalled)} disabled={isBusy} aria-busy={isBusy}
                      className={`mt-auto rounded border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                        isInstalled
                          ? 'border-red-800/50 bg-red-950/30 text-red-400 hover:bg-red-900/40'
                          : 'border-sky-800/50 bg-sky-950/30 text-sky-300 hover:bg-sky-900/40'
                      }`}>
                      {isBusy ? '…' : isInstalled ? 'Mark not installed' : 'Mark installed'}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </main>
  )
}

/* ─────────────────── HuggingFace Tab ─────────────────── */

function HuggingFaceTab() {
  const [models, setModels] = useState<HFModel[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<string>('downloads')
  const [typeFilter, setTypeFilter] = useState('all')
  const [selectedModel, setSelectedModel] = useState<string | null>(null)
  const [searchDebounced, setSearchDebounced] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search), 400)
    return () => clearTimeout(t)
  }, [search])

  const loadModels = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ endpoint: 'models', sort })
      if (searchDebounced) params.set('q', searchDebounced)
      if (typeFilter !== 'all') params.set('filter', typeFilter)
      const res = await fetch(`/api/huggingface?${params}`)
      if (!res.ok) throw new Error('fetch failed')
      const data = await res.json() as { items: HFModel[] }
      setModels(data.items ?? [])
    } catch {
      setModels([])
    }
    setLoading(false)
  }, [sort, searchDebounced, typeFilter])

  useEffect(() => { void loadModels() }, [loadModels])

  const displayModels = useMemo(() => {
    let list = models
    if (typeFilter !== 'all') {
      list = list.filter(m => m.type === typeFilter)
    }
    return list
  }, [models, typeFilter])

  return (
    <main>
      {/* Search + controls */}
      <div className="space-y-2 px-4 py-3">
        <div className="flex gap-2">
          <input
            type="search"
            placeholder="Search HuggingFace models…"
            aria-label="Search HuggingFace models"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-white/20"
          />
          <select
            value={sort}
            aria-label="Sort HuggingFace models"
            onChange={e => setSort(e.target.value)}
            className="rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-1.5 text-xs text-gray-400 outline-none focus:border-white/20 appearance-none cursor-pointer"
          >
            {HF_SORT_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          {HF_TYPE_FILTERS.map(f => (
            <button
              key={f.value}
              type="button"
              onClick={() => setTypeFilter(f.value)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition border ${
                typeFilter === f.value
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-transparent text-gray-600 hover:text-gray-400'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="text-[10px] text-gray-600">{displayModels.length} models</span>
      </div>

      <div className="px-4 pb-8 max-w-6xl mx-auto">
        {loading ? (
          <div role="status" className="flex h-40 items-center justify-center">
            <span className="sr-only">Loading…</span>
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-transparent border-t-violet-400" />
          </div>
        ) : displayModels.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-600">No models found. Try a different search.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {displayModels.map(model => (
              <HFModelCard
                key={model.id}
                model={model}
                selected={selectedModel === model.id}
                onSelect={m => setSelectedModel(prev => prev === m.id ? null : m.id)}
              />
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

/* ─────────────────── Awesome LLM Apps Tab ─────────────────── */

function AwesomeLLMTab() {
  const [apps, setApps] = useState<AwesomeApp[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')

  const loadApps = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ mode: 'catalog' })
      if (categoryFilter !== 'all') params.set('category', categoryFilter)
      if (search) params.set('q', search)
      const res = await fetch(`/api/awesome-llm-apps?${params}`)
      if (!res.ok) throw new Error('fetch failed')
      const data = await res.json() as { items: AwesomeApp[]; categories: string[] }
      setApps(data.items ?? [])
      setCategories(data.categories ?? [])
    } catch {
      setApps([])
      setCategories([])
    }
    setLoading(false)
  }, [categoryFilter, search])

  useEffect(() => { void loadApps() }, [loadApps])

  return (
    <main>
      {/* Search + categories */}
      <div className="space-y-2 px-4 py-3">
        <input
          type="search"
          placeholder="Search awesome LLM apps…"
          aria-label="Search awesome LLM apps"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-white/20"
        />
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
              categoryFilter === 'all' ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            All
          </button>
          {categories.map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(categoryFilter === cat ? 'all' : cat)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition ${
                categoryFilter === cat ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              {AWESOME_CATEGORY_ICONS[cat] ?? '📦'} {cat}
            </button>
          ))}
        </div>
        <span className="text-[10px] text-gray-600">{apps.length} apps</span>
      </div>

      <div className="px-4 pb-8 max-w-6xl mx-auto">
        {loading ? (
          <div role="status" className="flex h-40 items-center justify-center">
            <span className="sr-only">Loading…</span>
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-transparent border-t-amber-400" />
          </div>
        ) : apps.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-600">No apps found.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {apps.map(app => (
              <div
                key={app.id}
                className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-[#080d18] p-3.5 transition hover:border-white/[0.12]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-100 leading-tight">{app.name}</p>
                  <span className="shrink-0 rounded bg-amber-900/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-400 border border-amber-700/40">
                    {AWESOME_CATEGORY_ICONS[app.category] ?? '📦'} {app.category}
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 leading-snug line-clamp-3">{app.description}</p>
                <div className="mt-auto flex gap-1.5">
                  {app.url && app.url !== 'https://api.github.com/repos/Shubhamsaboo/awesome-llm-apps' ? (
                    <a
                      href={app.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 rounded border border-sky-800/50 bg-sky-950/30 px-3 py-1.5 text-center text-xs font-medium text-sky-300 transition hover:bg-sky-900/40"
                    >
                      View Project ↗
                    </a>
                  ) : (
                    <a
                      href="https://github.com/Shubhamsaboo/awesome-llm-apps"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 rounded border border-sky-800/50 bg-sky-950/30 px-3 py-1.5 text-center text-xs font-medium text-sky-300 transition hover:bg-sky-900/40"
                    >
                      Browse Repo ↗
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

/* ─────────────────── Free for Dev Tab ─────────────────── */

const FREE_DEV_PAGE = 60

// Free-tier developer services from free-for.dev, read live from
// github.com/ripienaar/free-for-dev through /api/free-for-dev.
function FreeForDevTab() {
  const [items, setItems] = useState<FreeDevItem[]>([])
  const [categories, setCategories] = useState<FreeDevCategory[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  const fetchPage = useCallback(async (offset: number): Promise<FreeDevResponse | null> => {
    const params = new URLSearchParams({ limit: String(FREE_DEV_PAGE), offset: String(offset) })
    if (category !== 'all') params.set('category', category)
    if (query) params.set('q', query)
    try {
      const res = await fetch(`/api/free-for-dev?${params}`)
      const data = await res.json() as FreeDevResponse
      if (!res.ok) {
        setError(data.error || 'Could not load the free-for.dev list.')
        return null
      }
      setError('')
      return data
    } catch {
      setError('Could not load the free-for.dev list.')
      return null
    }
  }, [category, query])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void fetchPage(0).then(data => {
      if (cancelled) return
      setItems(data?.items ?? [])
      setTotal(data?.total ?? 0)
      if (data?.categories?.length) setCategories(data.categories)
      setStale(Boolean(data?.stale))
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [fetchPage])

  const loadMore = async () => {
    setLoadingMore(true)
    const data = await fetchPage(items.length)
    if (data) setItems(prev => [...prev, ...data.items])
    setLoadingMore(false)
  }

  return (
    <main>
      <div className="space-y-2 px-4 py-3">
        <p className="text-xs text-gray-500">
          Free tiers for developers (hosting, databases, email, CI, AI APIs and more), from the community list{' '}
          <a href="https://free-for.dev" target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:underline">free-for.dev</a>.
          You can also ask G.F.A.I, for example &ldquo;any free Postgres hosting?&rdquo;
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="search"
            placeholder="What do you need? e.g. postgres, email sending, static hosting…"
            aria-label="Search free developer services"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-white/20"
          />
          <select
            aria-label="Category"
            value={category}
            onChange={e => setCategory(e.target.value)}
            className="rounded-lg border border-white/[0.08] bg-[#080d18] px-2 py-1.5 text-sm text-gray-200 outline-none focus:border-white/20"
          >
            <option value="all">All categories</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>{c.name} ({c.count})</option>
            ))}
          </select>
        </div>
        <span className="text-[10px] text-gray-600">
          {loading ? 'Loading…' : `${total} services`}
          {stale ? ' · showing a cached copy, the live list could not be reached' : ''}
        </span>
      </div>

      <div className="px-4 pb-8 max-w-6xl mx-auto">
        {loading ? (
          <div role="status" className="flex h-40 items-center justify-center">
            <span className="sr-only">Loading…</span>
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-transparent border-t-amber-400" />
          </div>
        ) : error ? (
          <p role="alert" className="py-12 text-center text-sm text-rose-400">
            {error}{' '}
            <a href="https://free-for.dev" target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:underline">Open free-for.dev ↗</a>
          </p>
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-600">No services found.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map(item => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-lg border border-white/[0.06] bg-[#080d18] p-3.5 transition hover:border-white/[0.12]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-100 leading-tight break-words">{item.name}</p>
                      {item.provider && <p className="text-[10px] text-gray-500">{item.provider}</p>}
                    </div>
                    <span className="shrink-0 max-w-[50%] truncate rounded bg-emerald-900/40 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 border border-emerald-700/40">
                      {item.categoryName}
                    </span>
                  </div>
                  {item.description && (
                    <p className="text-[11px] text-gray-500 leading-snug line-clamp-4">{item.description}</p>
                  )}
                  <div className="mt-auto flex gap-1.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 rounded border border-sky-800/50 bg-sky-950/30 px-3 py-1.5 text-center text-xs font-medium text-sky-300 transition hover:bg-sky-900/40"
                    >
                      Open ↗<span className="sr-only"> {item.name}</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>
            {items.length < total && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="rounded border border-white/[0.12] bg-white/[0.04] px-4 py-1.5 text-xs text-gray-300 transition hover:bg-white/[0.08] disabled:opacity-50"
                >
                  {loadingMore ? 'Loading…' : `Show more (${total - items.length} left)`}
                </button>
              </div>
            )}
          </>
        )}
        <p className="mt-6 text-center text-[10px] text-gray-600">
          List by the contributors of{' '}
          <a href="https://github.com/ripienaar/free-for-dev" target="_blank" rel="noopener noreferrer" className="text-gray-400 hover:underline">ripienaar/free-for-dev</a>
          , read live and not stored by GhostForge. Free tiers change, so check each provider&apos;s pricing page.
        </p>
      </div>
    </main>
  )
}
