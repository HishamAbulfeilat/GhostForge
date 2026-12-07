'use client'

import { useCallback, useEffect, useState } from 'react'
import { useVisibleInterval } from '@/lib/use-visible-interval'
import type { BoardEntity } from '@/lib/home-assistant'

interface Props {
  ringColor: string
  /** Hand a request to G.F.A.I (used for unlock/open, which need approval). */
  onAsk: (prompt: string) => void
}

type Group = { title: string; icon: string; domains: string[] }

const GROUPS: Group[] = [
  { title: 'Lights', icon: '💡', domains: ['light'] },
  { title: 'Switches & fans', icon: '🔌', domains: ['switch', 'input_boolean', 'fan'] },
  { title: 'Climate', icon: '🌡', domains: ['climate'] },
  { title: 'Security', icon: '🔒', domains: ['lock', 'cover'] },
  { title: 'Scenes', icon: '🎬', domains: ['scene', 'script'] },
  { title: 'Media', icon: '🎵', domains: ['media_player'] },
  { title: 'Sensors', icon: '📟', domains: ['sensor', 'binary_sensor'] },
]

/** Smart home board: Home Assistant devices with quick actions. Refreshes every 10 s while visible. */
/** Ask the board API to change one device; resolves to what G.F.A.I says happened. */
async function sendControl(entityId: string, action: string, value?: string): Promise<string> {
  const res = await fetch('/api/jarvis/home', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entityId, action, ...(value !== undefined ? { value } : {}) }),
  })
  if (!res.ok) {
    const failed = await res.json().catch(() => ({})) as { error?: string }
    return failed.error || 'That did not work.'
  }
  const data = await res.json().catch(() => ({})) as { message?: string }
  return data.message || ''
}

export default function SmartHomeBoard({ ringColor, onAsk }: Props) {
  const [entities, setEntities] = useState<BoardEntity[]>([])
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/jarvis/home', { cache: 'no-store' })
      if (!res.ok) {
        const failed = await res.json().catch(() => ({})) as { error?: string }
        if (res.status === 403) { setConfigured(false); setMessage(failed.error || 'Your account does not have the Smart home permission.'); return }
        setMessage(failed.error || 'Home Assistant did not answer.')
        setConfigured(c => c ?? true)
        return
      }
      const data = await res.json().catch(() => ({})) as { configured?: boolean; entities?: BoardEntity[]; message?: string }
      setConfigured(Boolean(data.configured))
      setEntities(Array.isArray(data.entities) ? data.entities : [])
      setMessage(data.message || '')
    } catch {
      setMessage('Could not reach GhostForge.')
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useVisibleInterval(() => { void load() }, 10_000, configured === true)

  const act = useCallback(async (entityId: string, action: string, value?: string) => {
    setBusy(entityId)
    setNote('')
    try {
      setNote(await sendControl(entityId, action, value))
      await load()
    } finally {
      setBusy(null)
    }
  }, [load])

  const allLightsOff = useCallback(async () => {
    const on = entities.filter(e => e.domain === 'light' && e.state === 'on')
    if (on.length === 0) { setNote('All lights are already off.'); return }
    setBusy('all-lights')
    try {
      const results = await Promise.allSettled(on.map(light => sendControl(light.entityId, 'turn_off')))
      const failed = results.filter(r => r.status === 'rejected' || !/ off\.$/.test(r.value)).length
      setNote(failed ? `${on.length - failed} of ${on.length} lights turned off.` : `All ${on.length} lights are off.`)
      await load()
    } finally {
      setBusy(null)
    }
  }, [entities, load])

  if (configured === null) {
    return <p className="font-mono text-[10px] text-blue-300/60">Loading smart home…</p>
  }
  if (!configured) {
    return (
      <div className="space-y-2 font-mono text-[10px] text-blue-200/70">
        <p>{message || 'Smart home is not set up.'}</p>
        <p className="text-blue-300/50">Works with Home Assistant: lights, switches, locks, covers, thermostats and scenes.</p>
      </div>
    )
  }

  const lightsOn = entities.filter(e => e.domain === 'light' && e.state === 'on').length

  return (
    <div className="space-y-3 font-mono">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void allLightsOff()}
          disabled={busy !== null || lightsOn === 0}
          className="rounded border px-2 py-1 text-[10px] transition disabled:opacity-40"
          style={{ borderColor: `${ringColor}55`, color: ringColor, background: `${ringColor}10` }}
        >
          💡 All lights off ({lightsOn} on)
        </button>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded border px-2 py-1 text-[10px] text-blue-300/70 transition"
          style={{ borderColor: `${ringColor}33` }}
        >
          ↻ Refresh
        </button>
      </div>
      {note && <p className="text-[10px] text-amber-200/90" aria-live="polite">{note}</p>}
      {message && <p className="text-[10px] text-red-300/80">{message}</p>}

      {GROUPS.map(group => {
        const items = entities.filter(e => group.domains.includes(e.domain))
        if (items.length === 0) return null
        return (
          <section key={group.title}>
            <h3 className="mb-1 text-[10px] tracking-widest" style={{ color: ringColor }}>{group.icon} {group.title.toUpperCase()}</h3>
            <ul className="space-y-1">
              {items.map(e => (
                <li key={e.entityId} className="flex items-center justify-between gap-2 rounded border px-2 py-1"
                  style={{ borderColor: `${ringColor}1f`, background: 'rgba(255,255,255,0.02)' }}>
                  <span className="min-w-0 truncate text-[10px] text-gray-200" title={e.entityId}>{e.name}</span>
                  <span className="flex shrink-0 items-center gap-1 text-[10px]">
                    <EntityControls entity={e} busy={busy === e.entityId} ringColor={ringColor} onAct={act} onAsk={onAsk} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function EntityControls({ entity: e, busy, ringColor, onAct, onAsk }: {
  entity: BoardEntity
  busy: boolean
  ringColor: string
  onAct: (entityId: string, action: string, value?: string) => void
  onAsk: (prompt: string) => void
}) {
  const btn = 'rounded border px-1.5 py-0.5 transition disabled:opacity-40'
  const style = { borderColor: `${ringColor}44`, color: ringColor }
  const stateLabel = <span className="text-gray-400">{e.state}{e.unit ? ` ${e.unit}` : ''}</span>

  switch (e.domain) {
    case 'light':
    case 'switch':
    case 'input_boolean':
    case 'fan':
      return (
        <>
          {e.domain === 'light' && e.state === 'on' && e.brightnessPct !== undefined && <span className="text-gray-400">{e.brightnessPct}%</span>}
          <button type="button" disabled={busy} className={btn} style={style}
            aria-pressed={e.state === 'on'}
            onClick={() => onAct(e.entityId, 'toggle')}>
            {e.state === 'on' ? 'On' : 'Off'}
          </button>
        </>
      )
    case 'climate':
      return (
        <>
          <span className="text-gray-400">{e.currentTemperature ?? '–'}° → {e.temperature ?? '–'}°</span>
          <button type="button" disabled={busy || e.temperature === undefined} className={btn} style={style} aria-label={`Lower ${e.name}`}
            onClick={() => onAct(e.entityId, 'set_temperature', String((e.temperature ?? 21) - 1))}>−</button>
          <button type="button" disabled={busy || e.temperature === undefined} className={btn} style={style} aria-label={`Raise ${e.name}`}
            onClick={() => onAct(e.entityId, 'set_temperature', String((e.temperature ?? 21) + 1))}>+</button>
        </>
      )
    case 'lock':
      return (
        <>
          {stateLabel}
          {e.state === 'locked'
            ? <button type="button" className={btn} style={style} title="Needs your approval" onClick={() => onAsk(`unlock the ${e.name}`)}>Unlock…</button>
            : <button type="button" disabled={busy} className={btn} style={style} onClick={() => onAct(e.entityId, 'lock')}>Lock</button>}
        </>
      )
    case 'cover':
      return (
        <>
          {stateLabel}
          {e.state === 'closed'
            ? <button type="button" className={btn} style={style} title="Needs your approval" onClick={() => onAsk(`open the ${e.name}`)}>Open…</button>
            : <button type="button" disabled={busy} className={btn} style={style} onClick={() => onAct(e.entityId, 'close')}>Close</button>}
        </>
      )
    case 'scene':
    case 'script':
      return <button type="button" disabled={busy} className={btn} style={style} onClick={() => onAct(e.entityId, 'activate')}>Run</button>
    default:
      return stateLabel
  }
}
