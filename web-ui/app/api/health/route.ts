import { NextResponse } from 'next/server'

const STARTED_AT = Date.now()

/**
 * Liveness check for Docker, Caddy and uptime monitors. Public on purpose:
 * it reports only that the server answers and how long it has been up,
 * never configuration, users or keys.
 */
export function GET() {
  return NextResponse.json(
    { ok: true, uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
