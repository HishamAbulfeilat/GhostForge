/**
 * Home Assistant bridge for G.F.A.I (smart home, Jarvis Desktop parity).
 *
 * Talks to a Home Assistant instance over its REST API with a long-lived
 * access token:
 *   HASS_URL   e.g. http://homeassistant.local:8123   (or HOME_ASSISTANT_URL)
 *   HASS_TOKEN long-lived access token from your HA profile (or HOME_ASSISTANT_TOKEN)
 *
 * Every control call reads the device back afterwards and reports "verified"
 * only when Home Assistant shows the new state, so G.F.A.I never claims an
 * action worked without checking.
 *
 * Unlocking a lock and opening a cover (garage door, gate) are sensitive:
 * lib/audit.assessRisk holds them for approval, and the board can't do them.
 */

export interface HassConfig {
  url: string
  token: string
}

export interface HassEntity {
  entity_id: string
  state: string
  attributes: Record<string, unknown> & { friendly_name?: string }
  last_changed?: string
}

export type HomeAction =
  | 'turn_on' | 'turn_off' | 'toggle'
  | 'lock' | 'unlock'
  | 'open' | 'close'
  | 'activate'
  | 'set_brightness' | 'set_temperature'

export const HOME_ACTIONS: readonly HomeAction[] = [
  'turn_on', 'turn_off', 'toggle', 'lock', 'unlock', 'open', 'close', 'activate', 'set_brightness', 'set_temperature',
]

/** Domains G.F.A.I may control. Everything else is read-only (sensors, cameras, alarms...). */
export const CONTROLLABLE_DOMAINS = [
  'light', 'switch', 'fan', 'lock', 'cover', 'scene', 'script', 'input_boolean', 'climate', 'media_player',
] as const

/** Domains shown on the board (controllable ones plus useful read-only ones). */
export const BOARD_DOMAINS = [...CONTROLLABLE_DOMAINS, 'sensor', 'binary_sensor'] as const
const BOARD_DOMAIN_SET: ReadonlySet<string> = new Set(BOARD_DOMAINS)
export const CONTROLLABLE_DOMAIN_SET: ReadonlySet<string> = new Set(CONTROLLABLE_DOMAINS)

const ENTITY_ID = /^[a-z_]+\.[a-z0-9_]+$/

export function isEntityId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && ENTITY_ID.test(value)
}

export function entityDomain(entityId: string): string {
  return entityId.split('.')[0] || ''
}

export function friendlyName(entity: HassEntity): string {
  const name = entity.attributes?.friendly_name
  return typeof name === 'string' && name.trim() ? name.trim() : entity.entity_id
}

/** Config from the environment, or null when Home Assistant isn't set up. */
export function hassConfig(env: Record<string, string | undefined> = process.env): HassConfig | null {
  const rawUrl = (env.HASS_URL || env.HOME_ASSISTANT_URL || '').trim()
  const token = (env.HASS_TOKEN || env.HOME_ASSISTANT_TOKEN || '').trim()
  if (!rawUrl || !token) return null
  let parsed: URL
  try { parsed = new URL(rawUrl) } catch { return null }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  return { url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`, token }
}

export const NOT_CONFIGURED =
  'Smart home is not set up. Add HASS_URL and HASS_TOKEN (a Home Assistant long-lived access token) to the GhostForge .env.'

/** Unlocking and opening (doors, garage, gates) need the user's approval. */
export function isSensitiveHomeAction(action: string, target = ''): boolean {
  if (action === 'unlock' || action === 'open') return true
  // "turn off" / "toggle" a lock or cover is ambiguous; treat it as sensitive too.
  const domain = isEntityId(target) ? entityDomain(target) : ''
  return (domain === 'lock' || domain === 'cover') && (action === 'toggle' || action === 'turn_off' || action === 'turn_on')
}

export interface ServiceCall {
  domain: string
  service: string
  data: Record<string, unknown>
}

/**
 * True when a resolved service call unlocks a lock or opens a cover (a door,
 * gate or garage). This is the check that counts: it looks at the device the
 * name resolved to, so "turn off the front door" or "turn on the garage" can't
 * slip past the approval rule that `isSensitiveHomeAction` applies to raw text.
 */
export function isSensitiveCall(call: ServiceCall): boolean {
  if (call.domain === 'lock') return call.service === 'unlock'
  if (call.domain === 'cover') return call.service === 'open_cover' || call.service === 'toggle'
  return false
}

/** Map a G.F.A.I action on an entity to a Home Assistant service call. */
export function serviceFor(entityId: string, action: string, value?: string): ServiceCall | { error: string } {
  if (!isEntityId(entityId)) return { error: 'Unknown device.' }
  const domain = entityDomain(entityId)
  if (!CONTROLLABLE_DOMAIN_SET.has(domain)) {
    return { error: `${entityId} is read-only.` }
  }
  const base = { entity_id: entityId }
  const on = (d: string) => ({ domain: d, service: 'turn_on', data: base })
  const off = (d: string) => ({ domain: d, service: 'turn_off', data: base })

  switch (action) {
    case 'turn_on':
    case 'turn_off':
    case 'toggle':
      if (domain === 'lock') {
        if (action === 'turn_on') return { domain, service: 'lock', data: base }
        if (action === 'turn_off') return { domain, service: 'unlock', data: base }
        return { error: 'Say lock or unlock for a lock.' }
      }
      if (domain === 'cover') {
        if (action === 'turn_on') return { domain, service: 'open_cover', data: base }
        if (action === 'turn_off') return { domain, service: 'close_cover', data: base }
        return { domain, service: 'toggle', data: base }
      }
      if (domain === 'scene' || domain === 'script') {
        return action === 'turn_off' && domain === 'script' ? off(domain) : on(domain)
      }
      return { domain, service: action, data: base }
    case 'lock':
    case 'unlock':
      if (domain !== 'lock') return { error: `${entityId} is not a lock.` }
      return { domain, service: action, data: base }
    case 'open':
    case 'close':
      if (domain !== 'cover') return { error: `${entityId} can't be opened or closed.` }
      return { domain, service: `${action}_cover`, data: base }
    case 'activate':
      if (domain === 'lock' || domain === 'cover') return { error: `Say lock, unlock, open or close for ${entityId}.` }
      return on(domain)
    case 'set_brightness': {
      if (domain !== 'light') return { error: 'Only lights have brightness.' }
      const pct = Number(String(value ?? '').replace('%', ''))
      if (!Number.isFinite(pct)) return { error: 'Brightness needs a number from 0 to 100.' }
      const clamped = Math.min(100, Math.max(0, Math.round(pct)))
      return clamped === 0 ? off(domain) : { domain, service: 'turn_on', data: { ...base, brightness_pct: clamped } }
    }
    case 'set_temperature': {
      if (domain !== 'climate') return { error: 'Only thermostats take a temperature.' }
      const t = Number(String(value ?? '').replace(/°?[cf]?$/i, ''))
      if (!Number.isFinite(t) || t < 5 || t > 35) return { error: 'Temperature needs a number from 5 to 35.' }
      return { domain, service: 'set_temperature', data: { ...base, temperature: t } }
    }
    default:
      return { error: `Unknown action "${action}".` }
  }
}

/**
 * The state Home Assistant should report once the call has worked, or null
 * when there is nothing to check (scenes, scripts, media players).
 */
export function expectedState(entityId: string, call: ServiceCall, before?: string): string[] | null {
  const domain = entityDomain(entityId)
  const s = call.service
  if (domain === 'scene' || domain === 'script' || domain === 'media_player') return null
  if (domain === 'lock') return s === 'lock' ? ['locked'] : s === 'unlock' ? ['unlocked'] : null
  if (domain === 'cover') {
    if (s === 'open_cover') return ['open', 'opening']
    if (s === 'close_cover') return ['closed', 'closing']
    if (s === 'toggle') return before === 'open' ? ['closed', 'closing'] : before === 'closed' ? ['open', 'opening'] : null
    return null
  }
  if (domain === 'climate') return null // verified by attribute below
  if (s === 'turn_on') return ['on']
  if (s === 'turn_off') return ['off']
  if (s === 'toggle') return before === 'on' ? ['off'] : before === 'off' ? ['on'] : null
  return null
}

const WORD = /[a-z0-9]+/g

/**
 * Entities matching what the user said: an exact entity id, or every word of
 * the query found in the friendly name or id. Best (fewest extra words) first.
 */
export function findEntities(entities: HassEntity[], query: string, domains?: readonly string[]): HassEntity[] {
  return rankEntities(entities, query, domains).map(s => s.entity)
}

/** Same as findEntities, with each match's score (lower = closer). */
export function rankEntities(entities: HassEntity[], query: string, domains?: readonly string[]): Array<{ entity: HassEntity; score: number }> {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const allowed = domains ? new Set(domains) : null
  const pool = allowed ? entities.filter(e => allowed.has(entityDomain(e.entity_id))) : entities
  const exact = pool.find(e => e.entity_id === q || friendlyName(e).toLowerCase() === q)
  if (exact) return [{ entity: exact, score: -100 }]
  const stop = new Set(['the', 'a', 'an', 'my', 'in', 'on', 'of', 'all', 'please', 'light', 'lights', 'lamp'])
  const words = (q.match(WORD) || []).filter(w => !stop.has(w))
  const wantsLight = /\b(light|lights|lamp)\b/.test(q)
  const scored: Array<{ e: HassEntity; extra: number }> = []
  for (const e of pool) {
    const hay = `${friendlyName(e)} ${e.entity_id.replace(/[._]/g, ' ')}`.toLowerCase()
    const hayWords = hay.match(WORD) || []
    if (words.length === 0 && !wantsLight) continue
    if (!words.every(w => hayWords.some(h => h === w || h.startsWith(w)))) continue
    if (wantsLight && words.length === 0 && entityDomain(e.entity_id) !== 'light') continue
    scored.push({ e, extra: hayWords.length - words.length + (wantsLight && entityDomain(e.entity_id) === 'light' ? -1 : 0) })
  }
  scored.sort((a, b) => a.extra - b.extra || a.e.entity_id.localeCompare(b.e.entity_id))
  return scored.map(s => ({ entity: s.e, score: s.extra }))
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

async function hassFetch(cfg: HassConfig, path: string, init: RequestInit = {}, fetchImpl: FetchLike = fetch): Promise<unknown> {
  const res = await fetchImpl(`${cfg.url}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  })
  if (res.status === 401 || res.status === 403) throw new Error('Home Assistant refused the token. Check HASS_TOKEN.')
  if (res.status === 404) throw new Error('Home Assistant does not know that device.')
  if (!res.ok) throw new Error(`Home Assistant answered ${res.status}.`)
  return res.json()
}

export async function listStates(cfg: HassConfig, fetchImpl?: FetchLike): Promise<HassEntity[]> {
  const data = await hassFetch(cfg, '/api/states', {}, fetchImpl)
  if (!Array.isArray(data)) throw new Error('Unexpected answer from Home Assistant.')
  return data.filter((e): e is HassEntity => Boolean(e) && isEntityId((e as HassEntity).entity_id))
}

export async function getState(cfg: HassConfig, entityId: string, fetchImpl?: FetchLike): Promise<HassEntity> {
  if (!isEntityId(entityId)) throw new Error('Unknown device.')
  return await hassFetch(cfg, `/api/states/${entityId}`, {}, fetchImpl) as HassEntity
}

export async function callService(cfg: HassConfig, call: ServiceCall, fetchImpl?: FetchLike): Promise<void> {
  if (!/^[a-z_]+$/.test(call.domain) || !/^[a-z_]+$/.test(call.service)) throw new Error('Bad service.')
  await hassFetch(cfg, `/api/services/${call.domain}/${call.service}`, { method: 'POST', body: JSON.stringify(call.data) }, fetchImpl)
}

export interface ControlResult {
  ok: boolean
  verified: boolean
  entityId?: string
  name?: string
  state?: string
  /** The call would unlock or open, and the caller did not have approval. */
  needsApproval?: boolean
  message: string
}

/**
 * Resolve `target` (entity id or spoken name), run `action`, then poll the
 * device until Home Assistant shows the expected state (or time runs out).
 */
export async function controlDevice(
  cfg: HassConfig,
  target: string,
  action: string,
  value?: string,
  opts: {
    fetchImpl?: FetchLike
    verifyTimeoutMs?: number
    pollMs?: number
    entities?: HassEntity[]
    /** Only an exact entity id may match (the board sends ids, never names). */
    exact?: boolean
    /**
     * Unlocking or opening runs only when the user approved this exact call.
     * Off by default, so every caller that did not ask for approval is refused.
     */
    allowSensitive?: boolean
  } = {},
): Promise<ControlResult> {
  const { fetchImpl, verifyTimeoutMs = 4000, pollMs = 400 } = opts
  if (!HOME_ACTIONS.includes(action as HomeAction)) return { ok: false, verified: false, message: `Unknown action "${action}".` }
  const entities = opts.entities ?? await listStates(cfg, fetchImpl)
  const ranked = opts.exact
    ? entities.filter(e => e.entity_id === target && CONTROLLABLE_DOMAIN_SET.has(entityDomain(e.entity_id))).map(entity => ({ entity, score: -100 }))
    : rankEntities(entities, target, CONTROLLABLE_DOMAINS)
  if (ranked.length === 0) return { ok: false, verified: false, message: `I couldn't find a device called "${target}".` }
  const top = ranked[0].entity
  // Two equally good matches: ask instead of guessing which one to switch.
  if (ranked.length > 1 && ranked[1].score === ranked[0].score) {
    const names = ranked.filter(r => r.score === ranked[0].score).slice(0, 4).map(r => friendlyName(r.entity)).join(', ')
    return { ok: false, verified: false, message: `Which one: ${names}?` }
  }
  const call = serviceFor(top.entity_id, action, value)
  if ('error' in call) return { ok: false, verified: false, entityId: top.entity_id, name: friendlyName(top), message: call.error }
  if (isSensitiveCall(call) && !opts.allowSensitive) {
    return {
      ok: false,
      verified: false,
      needsApproval: true,
      entityId: top.entity_id,
      name: friendlyName(top),
      message: `Unlocking or opening ${friendlyName(top)} needs your approval.`,
    }
  }

  await callService(cfg, call, fetchImpl)

  const name = friendlyName(top)
  const expected = expectedState(top.entity_id, call, top.state)
  const expectedSet = expected ? new Set(expected) : null
  const wantTemp = call.service === 'set_temperature' ? Number(call.data.temperature) : null
  const wantBrightness = typeof call.data.brightness_pct === 'number' ? call.data.brightness_pct : null
  if (!expected && wantTemp === null) {
    return { ok: true, verified: false, entityId: top.entity_id, name, message: `Sent ${action.replace('_', ' ')} to ${name}.` }
  }
  const deadline = Date.now() + verifyTimeoutMs
  let last: HassEntity | null = null
  do {
    try {
      last = await getState(cfg, top.entity_id, fetchImpl)
      const tempOk = wantTemp === null || Number(last.attributes?.temperature) === wantTemp
      const stateOk = !expectedSet || expectedSet.has(last.state)
      const brightOk = wantBrightness === null || last.state === 'on'
      if (tempOk && stateOk && brightOk) {
        const detail = wantTemp !== null ? `set to ${wantTemp}°` : wantBrightness !== null ? `at ${wantBrightness}%` : `now ${last.state}`
        return { ok: true, verified: true, entityId: top.entity_id, name, state: last.state, message: `${name} is ${detail}.` }
      }
    } catch { /* keep polling until the deadline */ }
    if (Date.now() >= deadline) break
    await new Promise(r => setTimeout(r, pollMs))
  } while (Date.now() < deadline)
  return {
    ok: true,
    verified: false,
    entityId: top.entity_id,
    name,
    state: last?.state,
    message: `I sent it, but ${name} still shows ${last?.state ?? 'no state'}. It may need a moment, or it didn't respond.`,
  }
}

/**
 * The entity id a home_control call would unlock or open, or null when it
 * wouldn't (or when it is ambiguous or unknown, which controlDevice refuses
 * anyway). G.F.A.I uses this to hold the call for approval before running it.
 */
export async function sensitiveTarget(
  cfg: HassConfig,
  target: string,
  action: string,
  value?: string,
  opts: { fetchImpl?: FetchLike; entities?: HassEntity[] } = {},
): Promise<string | null> {
  if (!HOME_ACTIONS.includes(action as HomeAction)) return null
  const entities = opts.entities ?? await listStates(cfg, opts.fetchImpl)
  const ranked = rankEntities(entities, target, CONTROLLABLE_DOMAINS)
  if (ranked.length === 0) return null
  if (ranked.length > 1 && ranked[1].score === ranked[0].score) return null
  const call = serviceFor(ranked[0].entity.entity_id, action, value)
  return 'error' in call || !isSensitiveCall(call) ? null : ranked[0].entity.entity_id
}

/** Short spoken/text summary of matching devices for home_status. */
export function describeEntities(entities: HassEntity[], limit = 12): string {
  if (entities.length === 0) return 'No matching devices.'
  const lines = entities.slice(0, limit).map(e => {
    const unit = typeof e.attributes?.unit_of_measurement === 'string' ? ` ${e.attributes.unit_of_measurement}` : ''
    return `${friendlyName(e)}: ${e.state}${unit}`
  })
  const more = entities.length > limit ? `\n…and ${entities.length - limit} more` : ''
  return lines.join('\n') + more
}

/** Board-friendly view: only board domains, sorted by domain then name, attributes trimmed. */
export interface BoardEntity {
  entityId: string
  domain: string
  name: string
  state: string
  unit?: string
  brightnessPct?: number
  temperature?: number
  currentTemperature?: number
}

export function toBoardEntities(entities: HassEntity[]): BoardEntity[] {
  return entities
    .filter(e => BOARD_DOMAIN_SET.has(entityDomain(e.entity_id)))
    .map(e => {
      const a = e.attributes || {}
      const out: BoardEntity = { entityId: e.entity_id, domain: entityDomain(e.entity_id), name: friendlyName(e), state: String(e.state) }
      if (typeof a.unit_of_measurement === 'string') out.unit = a.unit_of_measurement
      if (typeof a.brightness === 'number') out.brightnessPct = Math.round((a.brightness / 255) * 100)
      if (typeof a.temperature === 'number') out.temperature = a.temperature
      if (typeof a.current_temperature === 'number') out.currentTemperature = a.current_temperature
      return out
    })
    .sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name))
}
