'use client'

/**
 * Sign out of this browser, or with `everywhere` end every session of the
 * account (phone, laptop, ...). Resolves false when the request failed; on
 * success the page moves to /login.
 */
export async function signOut(everywhere = false): Promise<boolean> {
  try {
    const res = await fetch(everywhere ? '/api/auth/logout?all=1' : '/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    })
    if (!res.ok) return false
  } catch {
    return false
  }
  window.location.href = '/login'
  return true
}
