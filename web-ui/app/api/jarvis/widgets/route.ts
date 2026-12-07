/**
 * G.F.A.I custom widgets.
 *   GET    /api/jarvis/widgets                 → { widgets }
 *   POST   /api/jarvis/widgets  { spec }       → { widget }   (a spec from the board's form)
 *   POST   /api/jarvis/widgets  { describe }   → { widget }   (the AI builds the spec, then it is validated)
 *   DELETE /api/jarvis/widgets?id=<id>         → { ok }
 * Widgets are per user and need the `chat` permission.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/access'
import { buildSpecFromDescription, validateWidgetSpec } from '@/lib/jarvis-widgets'
import { addWidget, listWidgets, removeWidget } from '@/lib/jarvis-widgets-store'

export const dynamic = 'force-dynamic'

function failure(err: unknown, fallback: string, status = 500) {
  const message = err instanceof Error && err.message ? err.message : fallback
  return NextResponse.json({ error: message }, { status })
}

export async function GET(req: NextRequest) {
  const user = await requirePermission(req, 'chat')
  if (user instanceof NextResponse) return user
  try {
    return NextResponse.json({ widgets: await listWidgets(user.username) })
  } catch (err) {
    return failure(err, 'Could not open your widgets')
  }
}

export async function POST(req: NextRequest) {
  const user = await requirePermission(req, 'chat')
  if (user instanceof NextResponse) return user
  const body = await req.json().catch(() => null) as { spec?: unknown; describe?: unknown } | null
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Send a spec or a description.' }, { status: 400 })

  let checked
  if (typeof body.describe === 'string') {
    try {
      const { generateWithFallback } = await import('@/lib/ai')
      checked = await buildSpecFromDescription(body.describe, async opts => (await generateWithFallback(opts)).text)
    } catch (err) {
      return failure(err, 'No AI model could build that widget', 502)
    }
  } else {
    checked = validateWidgetSpec(body.spec)
  }
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })

  try {
    return NextResponse.json({ widget: await addWidget(user.username, checked.spec) })
  } catch (err) {
    return failure(err, 'Could not save the widget', 409)
  }
}

export async function DELETE(req: NextRequest) {
  const user = await requirePermission(req, 'chat')
  if (user instanceof NextResponse) return user
  const id = req.nextUrl.searchParams.get('id') || ''
  if (!/^[a-f0-9]{6,32}$/.test(id)) return NextResponse.json({ error: 'Unknown widget' }, { status: 400 })
  try {
    const removed = await removeWidget(user.username, id)
    return removed ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Unknown widget' }, { status: 404 })
  } catch (err) {
    return failure(err, 'Could not remove the widget')
  }
}
