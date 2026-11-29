import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { AUTH_COOKIE_NAME } from '@/lib/auth'
import { getClientIP } from '@/lib/ratelimit'
import { MAX_AUDIT_USERNAME, MAX_AUDIT_USER_AGENT, auditLog } from '@/lib/audit'
import { MAX_FAILED_LOGINS, recordFailedLogin, reportUnauthorizedAccess } from '@/lib/intrusion'

// Shared by the two sign-in routes: /api/auth (username and password) and
// /api/auth/pin (the legacy admin PIN). Each route checks one kind of secret,
// so nothing in a request picks which check runs.

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

export const TOO_MANY_ATTEMPTS = 'Too many failed attempts. Try again later.'

/**
 * Log a failed login. After MAX_FAILED_LOGINS in the window from one client it
 * is logged as unauthorized access. The caller is anonymous, so this never
 * locks the PC (that would let anyone lock it by guessing badly).
 */
export async function failLogin(req: NextRequest, rawUsername: string, error: string) {
  const ip = getClientIP(req)
  const count = recordFailedLogin(ip)
  // Attacker-controlled strings: keep audit entries small.
  const username = rawUsername.slice(0, MAX_AUDIT_USERNAME)
  const userAgent = (req.headers.get('user-agent') || '').slice(0, MAX_AUDIT_USER_AGENT) || undefined
  void auditLog({ level: 'security', event: 'login_failed', ip, userAgent, params: { username }, risk: 50 })
  if (count === MAX_FAILED_LOGINS) {
    void reportUnauthorizedAccess({ reason: `${count} failed logins`, username, ip, userAgent, authenticated: false })
  }
  if (count >= MAX_FAILED_LOGINS) {
    return NextResponse.json({ error: TOO_MANY_ATTEMPTS }, { status: 429 })
  }
  return NextResponse.json({ error }, { status: 401 })
}

/** Session cookie attributes, shared by sign-in and sign-out so they always match. */
export function sessionCookieOptions(req: NextRequest, maxAge: number) {
  const forwardedProto = req.headers.get('x-forwarded-proto')
  const isSecure = forwardedProto ? forwardedProto === 'https' : req.nextUrl.protocol === 'https:'
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'strict' as const,
    maxAge,
    path: '/',
  }
}

export function setSession(token: string, req: NextRequest) {
  const response = NextResponse.json({ ok: true })
  response.cookies.set(AUTH_COOKIE_NAME, token, sessionCookieOptions(req, 30 * 24 * 60 * 60))
  return response
}

/** Expire the session cookie (sign-out). */
export function clearSession(req: NextRequest) {
  const response = NextResponse.json({ ok: true })
  response.cookies.set(AUTH_COOKIE_NAME, '', sessionCookieOptions(req, 0))
  return response
}

/** Sign-in bodies are tiny; anything larger is refused before parsing. */
export const MAX_LOGIN_BODY_BYTES = 16 * 1024
export const BODY_TOO_LARGE = 'Request body too large'

export function bodyTooLargeResponse() {
  return NextResponse.json({ error: BODY_TOO_LARGE }, { status: 413 })
}

/**
 * Read a JSON body, treating anything unreadable as empty. Returns null when
 * the body is over MAX_LOGIN_BODY_BYTES (by Content-Length, or by actual size
 * for chunked bodies) so the caller can answer 413 without parsing it.
 */
export async function readJsonBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  const declared = Number(req.headers.get('content-length') || 0)
  if (declared > MAX_LOGIN_BODY_BYTES) return null
  let text: string
  try {
    text = await req.text()
  } catch {
    return {}
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_LOGIN_BODY_BYTES) return null
  try {
    const body = JSON.parse(text)
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
