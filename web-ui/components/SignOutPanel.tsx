'use client'

import { useState } from 'react'
import { signOut } from '@/lib/sign-out'

/** Settings card: sign out here, or on every device signed in to this account. */
export default function SignOutPanel() {
  const [busy, setBusy] = useState<'one' | 'all' | null>(null)
  const [error, setError] = useState('')

  const run = async (everywhere: boolean) => {
    if (everywhere && !window.confirm('Sign out on all devices? Every phone and computer signed in to this account will need to sign in again.')) return
    setBusy(everywhere ? 'all' : 'one')
    setError('')
    const ok = await signOut(everywhere)
    if (!ok) {
      setError('Could not sign out. Check your connection and try again.')
      setBusy(null)
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-white/[0.06] bg-[#080d18] p-4" aria-labelledby="sign-out-heading">
      <div>
        <h2 id="sign-out-heading" className="text-[10px] font-semibold uppercase tracking-widest text-gray-500">Session</h2>
        <p className="mt-0.5 text-[11px] text-gray-600">Sign out here, or end every session on all your devices.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void run(false)}
          disabled={busy !== null}
          className="rounded border border-white/[0.12] px-4 py-1.5 text-xs text-gray-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'one' ? 'Signing out…' : 'Sign out'}
        </button>
        <button
          type="button"
          onClick={() => void run(true)}
          disabled={busy !== null}
          className="rounded border border-red-800/60 bg-red-950/30 px-4 py-1.5 text-xs text-red-300 transition hover:bg-red-900/40 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'all' ? 'Signing out…' : 'Sign out on all devices'}
        </button>
      </div>
      {error ? <p role="alert" className="text-[11px] text-red-400">{error}</p> : null}
    </section>
  )
}
