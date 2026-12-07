/**
 * Client helpers for the G.F.A.I approval card.
 *
 * Risky actions wait for an explicit Approve. The server keeps the action for
 * a short window (lib/jarvis-confirmations.ts, 30 seconds by default) and the
 * card counts down the same window. No answer by zero counts as a deny.
 */

export interface PendingApproval {
  /** What the user asked for, shown for context. */
  message: string
  tool: string
  confirmationId?: string
  toolParams: Record<string, unknown>
  reason: string
  /** Epoch ms when the server stops accepting an approval. */
  expiresAt: number
}

/** Fallback when an older server sends no expiry. */
export const DEFAULT_APPROVAL_MS = 30_000

const APPROVE_WORDS = /^(confirm|yes|approve|approved|proceed|do it|go ahead|تأكيد|نعم|موافق)[.!]?$/i
const DENY_WORDS = /^(cancel|no|deny|denied|stop|abort|don'?t|never mind|إلغاء|لا)[.!]?$/i

export function isApproveWord(text: string): boolean {
  return APPROVE_WORDS.test(text.trim())
}

export function isDenyWord(text: string): boolean {
  return DENY_WORDS.test(text.trim())
}

/** Whole seconds left before the window closes (never negative). */
export function approvalSecondsLeft(expiresAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000))
}

/** Expiry to show: the server's, or the default window from `now` if it sent none or a bad one. */
export function approvalExpiry(serverExpiresAt: unknown, now = Date.now()): number {
  return typeof serverExpiresAt === 'number' && Number.isFinite(serverExpiresAt) && serverExpiresAt > now
    ? serverExpiresAt
    : now + DEFAULT_APPROVAL_MS
}

/**
 * Short, readable lines for the card: up to `max` params, each value on one
 * line and cut to `maxLen` characters, so a long script can't push the
 * buttons off screen.
 */
export function summarizeParams(params: Record<string, unknown>, max = 4, maxLen = 120): string[] {
  const lines: string[] = []
  for (const [key, value] of Object.entries(params || {})) {
    if (lines.length >= max) break
    if (value === undefined || value === null || value === '') continue
    const raw = typeof value === 'string' ? value : JSON.stringify(value)
    const flat = raw.replace(/\s+/g, ' ').trim()
    lines.push(`${key}: ${flat.length > maxLen ? `${flat.slice(0, maxLen - 1)}…` : flat}`)
  }
  const extra = Object.keys(params || {}).length - lines.length
  if (extra > 0 && lines.length >= max) lines.push(`+${extra} more`)
  return lines
}
