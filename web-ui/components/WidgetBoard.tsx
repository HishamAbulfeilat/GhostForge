'use client'
/**
 * G.F.A.I widget board: your own widgets in four frames (panel, card, bare,
 * media). Add one by describing it ("a clock for Tokyo", "weather in Amman",
 * "countdown to New Year") or by picking a source in the form.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useVisibleInterval } from '@/lib/use-visible-interval'
import { countdownParts, SERVER_SOURCES, WIDGET_SOURCES, type Widget, type WidgetSource } from '@/lib/jarvis-widgets'

interface Props { ringColor: string }

const SIZE_CLASS: Record<Widget['size'], string> = { sm: 'col-span-1', md: 'col-span-1 sm:col-span-2', lg: 'col-span-1 sm:col-span-2 lg:col-span-3' }

function frameStyle(frame: Widget['frame'], ring: string): React.CSSProperties {
  switch (frame) {
    case 'panel': return { border: `1px solid ${ring}55`, background: 'rgba(0,10,30,0.85)', boxShadow: `inset 0 0 18px ${ring}18` }
    case 'card': return { border: `1px solid ${ring}22`, background: 'rgba(255,255,255,0.04)', borderRadius: 12 }
    case 'media': return { border: `1px solid ${ring}22`, background: '#000', overflow: 'hidden' }
    default: return { background: 'transparent' }
  }
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useVisibleInterval(() => setNow(Date.now()), ms)
  return now
}

function ClockBody({ widget }: { widget: Widget }) {
  const now = useNow()
  // Built once per time zone, not on every tick.
  const { fmt, day } = useMemo(() => ({
    fmt: new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: widget.timeZone }),
    day: new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short', timeZone: widget.timeZone }),
  }), [widget.timeZone])
  return (
    <div className="text-center">
      <div className="font-mono text-3xl tabular-nums text-blue-100">{fmt.format(now)}</div>
      <div className="text-[11px] text-blue-300/60">{day.format(now)}{widget.timeZone ? ` · ${widget.timeZone}` : ''}</div>
    </div>
  )
}

function CountdownBody({ widget }: { widget: Widget }) {
  const now = useNow()
  const p = countdownParts(widget.target || '', now)
  if (p.done) return <div className="text-center text-lg text-emerald-300">It&apos;s here</div>
  return (
    <div className="flex justify-center gap-3 font-mono tabular-nums text-blue-100">
      {([['d', p.days], ['h', p.hours], ['m', p.minutes], ['s', p.seconds]] as const).map(([unit, n]) => (
        <div key={unit} className="text-center"><div className="text-2xl">{n}</div><div className="text-[10px] text-blue-300/60">{unit}</div></div>
      ))}
    </div>
  )
}

interface SystemData { cpu: number; ram: number; disk: number; battery: number | null }
interface WeatherData { city: string; tempC: number; feelsLikeC: number; humidity: number; windKmh: number; summary: string }

function Meter({ label, pct, ring }: { label: string; pct: number; ring: string }) {
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="w-10 text-blue-300/70">{label}</span>
      <div className="h-1.5 flex-1 rounded bg-white/10" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="h-1.5 rounded" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: pct > 85 ? '#ff4444' : ring }} />
      </div>
      <span className="w-9 text-end font-mono tabular-nums text-blue-100">{Math.round(pct)}%</span>
    </div>
  )
}

function ServerBody({ widget, ring }: { widget: Widget; ring: string }) {
  const [data, setData] = useState<SystemData | WeatherData | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/jarvis/widgets/data?id=${encodeURIComponent(widget.id)}`, { cache: 'no-store' })
      if (!res.ok) {
        const failed = await res.json().catch(() => ({})) as { error?: string }
        setError(failed.error || 'Unavailable')
        return
      }
      const body = await res.json() as { data: SystemData | WeatherData | null }
      setError('')
      setData(body.data)
    } catch {
      setError('Unavailable')
    }
  }, [widget.id])
  useEffect(() => { void load() }, [load])
  useVisibleInterval(() => { void load() }, widget.refreshSeconds * 1000)

  if (error) return <div className="text-[11px] text-amber-300/80">{error}</div>
  if (!data) return <div className="text-[11px] text-blue-300/50">Loading…</div>
  if (widget.source === 'system') {
    const d = data as SystemData
    return (
      <div className="space-y-1.5">
        <Meter label="CPU" pct={d.cpu} ring={ring} />
        <Meter label="RAM" pct={d.ram} ring={ring} />
        <Meter label="Disk" pct={d.disk} ring={ring} />
        {d.battery !== null && <Meter label="Batt" pct={d.battery} ring={ring} />}
      </div>
    )
  }
  const w = data as WeatherData
  return (
    <div>
      <div className="font-mono text-3xl tabular-nums text-blue-100">{Math.round(w.tempC)}°</div>
      <div className="text-[11px] text-blue-200/80">{w.summary}</div>
      <div className="text-[10px] text-blue-300/60">Feels {Math.round(w.feelsLikeC)}° · {w.humidity}% · {w.windKmh} km/h</div>
    </div>
  )
}

function WidgetBody({ widget, ring }: { widget: Widget; ring: string }) {
  if (SERVER_SOURCES.includes(widget.source)) return <ServerBody widget={widget} ring={ring} />
  switch (widget.source) {
    case 'clock': return <ClockBody widget={widget} />
    case 'countdown': return <CountdownBody widget={widget} />
    // eslint-disable-next-line @next/next/no-img-element -- user-chosen https image; next/image needs a fixed host list
    case 'media': return <img src={widget.url} alt={widget.title} referrerPolicy="no-referrer" className="h-36 w-full object-cover" />
    default: return <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-blue-100">{widget.text}</p>
  }
}

const SOURCE_FIELD: Partial<Record<WidgetSource, { key: 'text' | 'city' | 'timeZone' | 'target' | 'url'; placeholder: string }>> = {
  text: { key: 'text', placeholder: 'Your note' },
  weather: { key: 'city', placeholder: 'City, like Amman' },
  clock: { key: 'timeZone', placeholder: 'Time zone (optional), like Asia/Tokyo' },
  countdown: { key: 'target', placeholder: 'Date, like 2027-01-01' },
  media: { key: 'url', placeholder: 'https image address' },
}

export default function WidgetBoard({ ringColor }: Props) {
  const [widgets, setWidgets] = useState<Widget[]>([])
  const [describe, setDescribe] = useState('')
  const [source, setSource] = useState<WidgetSource>('clock')
  const [field, setField] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/jarvis/widgets', { cache: 'no-store' }).catch(() => null)
    if (res?.ok) {
      const body = await res.json().catch(() => ({})) as { widgets?: Widget[] }
      setWidgets(body.widgets || [])
      return
    }
    const failed = res ? await res.json().catch(() => ({})) as { error?: string } : {}
    setMessage(failed.error || 'Could not load your widgets')
  }, [])
  useEffect(() => { void load() }, [load])

  const create = async (payload: Record<string, unknown>) => {
    setBusy(true)
    setMessage('')
    try {
      const res = await fetch('/api/jarvis/widgets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!res.ok) {
        const failed = await res.json().catch(() => ({})) as { error?: string }
        setMessage(failed.error || 'Could not add that widget')
        return false
      }
      const body = await res.json() as { widget: Widget }
      setWidgets(list => [...list, body.widget])
      setMessage(`Added ${body.widget.title}.`)
      return true
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    const res = await fetch(`/api/jarvis/widgets?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null)
    if (res?.ok) setWidgets(list => list.filter(w => w.id !== id))
    else setMessage('Could not remove that widget')
  }

  const fieldSpec = SOURCE_FIELD[source]

  const buildFromDescription = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!describe.trim()) return
    if (await create({ describe })) setDescribe('')
  }

  const addFromForm = async (e: React.FormEvent) => {
    e.preventDefault()
    const spec: Record<string, unknown> = { source }
    if (fieldSpec) spec[fieldSpec.key] = field
    if (await create({ spec })) setField('')
  }

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={e => { void buildFromDescription(e) }}>
        <input value={describe} onChange={e => setDescribe(e.target.value)} disabled={busy}
          aria-label="Describe a widget" placeholder="Describe a widget: weather in Amman, a Tokyo clock…"
          className="min-w-0 flex-1 rounded border bg-transparent px-2 py-1.5 text-[12px] text-blue-100 outline-none"
          style={{ borderColor: `${ringColor}44` }} />
        <button type="submit" disabled={busy || !describe.trim()}
          className="rounded border px-3 py-1.5 font-mono text-[10px] disabled:opacity-40"
          style={{ borderColor: ringColor, color: ringColor }}>{busy ? 'BUILDING…' : 'BUILD'}</button>
      </form>

      <form className="flex flex-wrap gap-2" onSubmit={e => { void addFromForm(e) }}>
        <select value={source} onChange={e => { setSource(e.target.value as WidgetSource); setField('') }} aria-label="Widget source"
          className="rounded border bg-black/60 px-2 py-1 text-[11px] text-blue-100" style={{ borderColor: `${ringColor}33` }}>
          {WIDGET_SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        {fieldSpec && (
          <input value={field} onChange={e => setField(e.target.value)} aria-label={fieldSpec.placeholder} placeholder={fieldSpec.placeholder}
            className="min-w-0 flex-1 rounded border bg-transparent px-2 py-1 text-[11px] text-blue-100 outline-none" style={{ borderColor: `${ringColor}33` }} />
        )}
        <button type="submit" disabled={busy} className="rounded border px-2 py-1 font-mono text-[10px] disabled:opacity-40"
          style={{ borderColor: `${ringColor}66`, color: `${ringColor}cc` }}>ADD</button>
      </form>

      {message && <p role="status" className="text-[11px] text-blue-200/80">{message}</p>}

      {widgets.length === 0 ? (
        <p className="text-[11px] text-blue-300/50">No widgets yet. Describe one above.</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {widgets.map(w => (
            <section key={w.id} aria-label={w.title} className={`relative p-3 ${SIZE_CLASS[w.size]}`} style={frameStyle(w.frame, ringColor)}>
              <div className={`mb-2 flex items-center justify-between ${w.frame === 'media' ? 'absolute inset-x-2 top-1 z-10' : ''}`}>
                <span className="font-mono text-[10px] tracking-widest" style={{ color: ringColor }}>{w.title.toUpperCase()}</span>
                <button type="button" aria-label={`Remove ${w.title}`} onClick={() => void remove(w.id)}
                  className="text-[10px] text-blue-400/50 hover:text-red-300">✕</button>
              </div>
              <WidgetBody widget={w} ring={ringColor} />
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
