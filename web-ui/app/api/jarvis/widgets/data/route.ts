/**
 * Live data for the server-side widget sources.
 *   GET /api/jarvis/widgets/data?id=<widget id>
 * system needs `system_info`; weather needs `weather`. Other sources render in
 * the browser and have no data here.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/access'
import { listWidgets } from '@/lib/jarvis-widgets-store'

export const dynamic = 'force-dynamic'

interface WttrReply {
  current_condition?: Array<{ temp_C: string; FeelsLikeC: string; humidity: string; windspeedKmph: string; weatherDesc: Array<{ value: string }> }>
}

export async function GET(req: NextRequest) {
  const user = await requirePermission(req, 'chat')
  if (user instanceof NextResponse) return user
  const id = req.nextUrl.searchParams.get('id') || ''
  let widget
  try {
    widget = (await listWidgets(user.username)).find(w => w.id === id)
  } catch {
    return NextResponse.json({ error: 'Could not open your widgets' }, { status: 500 })
  }
  if (!widget) return NextResponse.json({ error: 'Unknown widget' }, { status: 404 })

  if (widget.source === 'system') {
    const allowed = await requirePermission(req, 'system_info')
    if (allowed instanceof NextResponse) return allowed
    const { getSystemSnapshot } = await import('@/lib/system-info')
    const s = getSystemSnapshot()
    return NextResponse.json({ data: { cpu: s.cpu, ram: s.ram.pct, disk: s.disk.pct, battery: s.battery.present ? s.battery.pct : null, uptimeSec: s.uptimeSec } })
  }

  if (widget.source === 'weather') {
    const allowed = await requirePermission(req, 'weather')
    if (allowed instanceof NextResponse) return allowed
    try {
      const res = await fetch(`https://wttr.in/${encodeURIComponent(widget.city || '')}?format=j1`, { signal: AbortSignal.timeout(6000) })
      if (!res.ok) throw new Error(String(res.status))
      const c = ((await res.json()) as WttrReply).current_condition?.[0]
      if (!c) throw new Error('empty')
      return NextResponse.json({
        data: {
          city: widget.city,
          tempC: Number(c.temp_C),
          feelsLikeC: Number(c.FeelsLikeC),
          humidity: Number(c.humidity),
          windKmh: Number(c.windspeedKmph),
          summary: c.weatherDesc?.[0]?.value || '',
        },
      })
    } catch {
      return NextResponse.json({ error: `Weather for ${widget.city} is unavailable right now` }, { status: 502 })
    }
  }

  return NextResponse.json({ data: null })
}
