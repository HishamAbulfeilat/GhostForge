import { NextRequest, NextResponse } from 'next/server'
import { readFile, stat } from 'fs/promises'
import { existsSync } from 'fs'
import { getAuditFilePath } from '@/lib/audit'
import { requirePermission } from '@/lib/access'

/** GET /api/jarvis/audit — return last N audit entries (admin only: IPs, usernames, tool params) */
export async function GET(req: NextRequest) {
  const user = await requirePermission(req, 'admin_tools')
  if (user instanceof NextResponse) return user

  const auditFile = getAuditFilePath()
  if (!existsSync(auditFile)) {
    return NextResponse.json({ entries: [], size: 0 })
  }

  try {
    const limit = Math.min(1000, Math.max(1, parseInt(req.nextUrl.searchParams.get('limit') || '50') || 50))
    const content = await readFile(auditFile, 'utf8')
    const stats = await stat(auditFile)
    const lines = content.trim().split('\n').filter(Boolean)
    const entries = lines.slice(-limit).map(l => {
      try { return JSON.parse(l) } catch { return null }
    }).filter(Boolean).reverse()

    return NextResponse.json({ entries, total: lines.length, size: stats.size })
  } catch {
    return NextResponse.json({ error: 'Failed to read audit log' }, { status: 500 })
  }
}
