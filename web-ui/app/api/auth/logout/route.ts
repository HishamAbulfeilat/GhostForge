import { NextRequest } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { endAllSessions } from '@/lib/users'
import { clearSession } from '@/lib/login'
import { getClientIP } from '@/lib/ratelimit'
import { auditLog } from '@/lib/audit'

export const dynamic = 'force-dynamic'

/**
 * Sign out. Always expires this browser's session cookie, so it works even
 * when the session is already gone. With ?all=1 and a valid session it also
 * ends every other session of the account (phone, laptop, ...) by bumping its
 * sessionVersion.
 */
export async function POST(req: NextRequest) {
  if (req.nextUrl.searchParams.get('all') === '1') {
    const user = await getCurrentUser(req)
    if (user && (await endAllSessions(user.id))) {
      void auditLog({
        level: 'security',
        event: 'sessions_ended',
        ip: getClientIP(req),
        userAgent: req.headers.get('user-agent') || undefined,
        params: { username: user.username },
      })
    }
  }
  return clearSession(req)
}
