/**
 * G.F.A.I custom widgets (Jarvis Desktop parity).
 *
 * A widget is a small JSON spec: what it shows (its source), how it is framed
 * and how big it is. Specs come from the board's "add" form or from a plain
 * description that the AI turns into a spec. Either way every spec goes
 * through `validateWidgetSpec`, so nothing the model writes is trusted as-is:
 * unknown sources and frames are refused, text is trimmed and media must be
 * an https image.
 */
// No Node imports here: the widget board uses this file in the browser. The
// per-user store lives in ./jarvis-widgets-store.

export const WIDGET_FRAMES = ['panel', 'card', 'bare', 'media'] as const
export type WidgetFrame = typeof WIDGET_FRAMES[number]

export const WIDGET_SIZES = ['sm', 'md', 'lg'] as const
export type WidgetSize = typeof WIDGET_SIZES[number]

export const WIDGET_SOURCES = ['clock', 'countdown', 'text', 'system', 'weather', 'media'] as const
export type WidgetSource = typeof WIDGET_SOURCES[number]

/** Sources whose data comes from the server (the rest render in the browser). */
export const SERVER_SOURCES: readonly WidgetSource[] = ['system', 'weather']

export const MAX_WIDGETS = 24
export const MIN_REFRESH_SECONDS = 30
export const MAX_REFRESH_SECONDS = 3600
const MAX_TITLE = 40
const MAX_TEXT = 500
const MAX_CITY = 60

export interface WidgetSpec {
  title: string
  source: WidgetSource
  frame: WidgetFrame
  size: WidgetSize
  /** Seconds between refreshes for server sources. */
  refreshSeconds: number
  /** text: the note to show. */
  text?: string
  /** weather: the city. */
  city?: string
  /** clock: an IANA time zone, like Asia/Amman. */
  timeZone?: string
  /** countdown: the target date/time, ISO 8601. */
  target?: string
  /** media: an https image URL. */
  url?: string
}

export interface Widget extends WidgetSpec {
  id: string
  createdAt: number
}

export type SpecResult = { ok: true; spec: WidgetSpec } | { ok: false; error: string }

const DEFAULT_FRAME: Record<WidgetSource, WidgetFrame> = {
  clock: 'bare', countdown: 'card', text: 'card', system: 'panel', weather: 'panel', media: 'media',
}

const DEFAULT_TITLE: Record<WidgetSource, string> = {
  clock: 'Clock', countdown: 'Countdown', text: 'Note', system: 'System', weather: 'Weather', media: 'Picture',
}

function str(v: unknown, max: number): string {
  // Collapse control characters so a title can't smuggle new lines into the UI.
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : ''
}

function oneOf<T extends string>(v: unknown, list: readonly T[]): T | undefined {
  return typeof v === 'string' && (list as readonly string[]).includes(v.toLowerCase()) ? v.toLowerCase() as T : undefined
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Only plain https image addresses, with no credentials in them. */
export function isSafeImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.')
  } catch {
    return false
  }
}

export function clampRefresh(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 300
  return Math.min(MAX_REFRESH_SECONDS, Math.max(MIN_REFRESH_SECONDS, Math.round(n)))
}

/** Check and normalize a spec from the form or from the AI. */
export function validateWidgetSpec(input: unknown): SpecResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'A widget needs a spec object.' }
  const raw = input as Record<string, unknown>
  const source = oneOf(raw.source, WIDGET_SOURCES)
  if (!source) return { ok: false, error: `Unknown widget source. Use one of: ${WIDGET_SOURCES.join(', ')}.` }

  const spec: WidgetSpec = {
    title: str(raw.title, MAX_TITLE) || DEFAULT_TITLE[source],
    source,
    frame: oneOf(raw.frame, WIDGET_FRAMES) ?? DEFAULT_FRAME[source],
    size: oneOf(raw.size, WIDGET_SIZES) ?? 'md',
    refreshSeconds: clampRefresh(raw.refreshSeconds),
  }

  switch (source) {
    case 'text': {
      const text = str(raw.text, MAX_TEXT)
      if (!text) return { ok: false, error: 'A note widget needs some text.' }
      spec.text = text
      break
    }
    case 'weather': {
      const city = str(raw.city, MAX_CITY)
      if (!city) return { ok: false, error: 'A weather widget needs a city.' }
      spec.city = city
      break
    }
    case 'clock': {
      const tz = str(raw.timeZone, 64)
      if (tz) {
        if (!isValidTimeZone(tz)) return { ok: false, error: `Unknown time zone: ${tz}.` }
        spec.timeZone = tz
      }
      break
    }
    case 'countdown': {
      const target = str(raw.target, 40)
      if (!target || Number.isNaN(Date.parse(target))) return { ok: false, error: 'A countdown needs a date, like 2027-01-01.' }
      spec.target = new Date(Date.parse(target)).toISOString()
      break
    }
    case 'media': {
      const url = str(raw.url, 2000)
      if (!url || !isSafeImageUrl(url)) return { ok: false, error: 'A picture widget needs an https image address.' }
      spec.url = url
      spec.frame = 'media'
      break
    }
    case 'system':
      break
  }
  return { ok: true, spec }
}

/** Pull the first JSON object out of a model reply (it may wrap it in prose or a code fence). */
export function extractJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = fenced ? fenced[1] : text
  const start = body.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < body.length; i++) {
    const ch = body[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) {
        try {
          return JSON.parse(body.slice(start, i + 1))
        } catch {
          return null
        }
      }
    }
  }
  return null
}

export const WIDGET_BUILDER_SYSTEM = [
  'You turn a short description of a dashboard widget into ONE JSON object and nothing else.',
  'Fields: title (string, max 40), source, frame, size, refreshSeconds (30-3600), and the field the source needs.',
  `source is one of: ${WIDGET_SOURCES.join(', ')}.`,
  '- clock: optional timeZone (IANA, like "Asia/Amman").',
  '- countdown: target (ISO date, like "2027-01-01T00:00:00Z").',
  '- text: text (the note, max 500 chars).',
  '- system: CPU, memory and disk of this computer. No extra field.',
  '- weather: city.',
  '- media: url (an https image address the user gave). Never invent a URL.',
  `frame is one of: ${WIDGET_FRAMES.join(', ')}. size is one of: ${WIDGET_SIZES.join(', ')}.`,
  'If the description asks for something none of the sources can show, answer {"error":"<short reason>"}.',
].join('\n')

type Generate = (opts: { system: string; prompt: string; maxTokens: number; temperature: number }) => Promise<string>

/** Ask the model for a spec, then validate it like any other spec. */
export async function buildSpecFromDescription(description: string, generate: Generate): Promise<SpecResult> {
  const text = str(description, 400)
  if (!text) return { ok: false, error: 'Describe the widget you want.' }
  const reply = await generate({ system: WIDGET_BUILDER_SYSTEM, prompt: text, maxTokens: 300, temperature: 0 })
  const parsed = extractJsonObject(reply)
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: "I couldn't turn that into a widget. Try naming what it should show." }
  const modelError = (parsed as Record<string, unknown>).error
  if (typeof modelError === 'string' && modelError.trim()) return { ok: false, error: str(modelError, 160) }
  // A picture's address must come from the user, never from the model.
  const spec = parsed as Record<string, unknown>
  if (spec.source === 'media' && typeof spec.url === 'string' && !text.includes(spec.url)) {
    return { ok: false, error: 'Paste the https address of the picture you want to show.' }
  }
  return validateWidgetSpec(spec)
}

/** Time left until a countdown target, as d/h/m/s (all zero once it has passed). */
export function countdownParts(target: string, now = Date.now()) {
  const ms = Math.max(0, Date.parse(target) - now)
  const s = Math.floor(ms / 1000)
  return { done: ms === 0, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 }
}
