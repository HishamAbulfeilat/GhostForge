import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/access'
import { auditLog } from '@/lib/audit'
import {
  HOME_ACTIONS, NOT_CONFIGURED, controlDevice, hassConfig, isEntityId, isSensitiveHomeAction, listStates, toBoardEntities,
} from '@/lib/home-assistant'

export const dynamic = 'force-dynamic'

/** GET /api/jarvis/home — devices for the smart home board (needs "smart_home"). */
export async function GET(req: NextRequest) {
  const user = await requirePermission(req, 'smart_home')
  if (user instanceof NextResponse) return user
  const cfg = hassConfig()
  if (!cfg) return NextResponse.json({ configured: false, message: NOT_CONFIGURED, entities: [] })
  try {
    const entities = toBoardEntities(await listStates(cfg))
    return NextResponse.json({ configured: true, entities }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json(
      { configured: true, entities: [], error: e instanceof Error ? e.message : 'Home Assistant unavailable' },
      { status: 502 },
    )
  }
}

/**
 * POST /api/jarvis/home — a quick action from the board: { entityId, action, value? }.
 * Unlocking and opening are refused here; they go through G.F.A.I, which asks for approval.
 */
export async function POST(req: NextRequest) {
  const user = await requirePermission(req, 'smart_home')
  if (user instanceof NextResponse) return user
  const cfg = hassConfig()
  if (!cfg) return NextResponse.json({ error: NOT_CONFIGURED }, { status: 400 })

  const body = await req.json().catch(() => ({})) as { entityId?: unknown; action?: unknown; value?: unknown }
  const entityId = typeof body.entityId === 'string' ? body.entityId.trim() : ''
  const action = typeof body.action === 'string' ? body.action.trim() : ''
  const value = typeof body.value === 'string' || typeof body.value === 'number' ? String(body.value).slice(0, 16) : undefined
  if (!isEntityId(entityId)) return NextResponse.json({ error: 'Unknown device' }, { status: 400 })
  if (!(HOME_ACTIONS as readonly string[]).includes(action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  if (isSensitiveHomeAction(action, entityId)) {
    return NextResponse.json(
      { error: 'Unlocking or opening needs your approval. Ask G.F.A.I to do it.' },
      { status: 403 },
    )
  }

  try {
    // Exact ids only, and never unlock/open: the check above sees the id the
    // board sent, this one sees the device it resolves to.
    const result = await controlDevice(cfg, entityId, action, value, { exact: true })
    if (result.needsApproval) {
      return NextResponse.json({ error: 'Unlocking or opening needs your approval. Ask G.F.A.I to do it.' }, { status: 403 })
    }
    void auditLog({
      level: 'info',
      event: 'home_control',
      tool: 'home_control',
      params: { entityId, action, ...(value ? { value } : {}), username: user.username },
      result: result.message.slice(0, 120),
      risk: 10,
    })
    return NextResponse.json(result, { status: result.ok ? 200 : 400 })
  } catch (e) {
    return NextResponse.json({ ok: false, verified: false, message: e instanceof Error ? e.message : 'Home Assistant unavailable' }, { status: 502 })
  }
}
