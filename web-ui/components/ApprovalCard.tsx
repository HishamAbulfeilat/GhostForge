'use client'

import { useEffect, useRef, useState } from 'react'
import { approvalSecondsLeft, summarizeParams, type PendingApproval } from '@/lib/approval'

interface Props {
  approval: PendingApproval
  ringColor: string
  busy?: boolean
  onApprove: () => void
  onDeny: (reason: 'user' | 'timeout') => void
}

/**
 * Approve / Deny card for a risky G.F.A.I action, with a countdown.
 * No answer by zero denies it, so nothing risky runs unattended.
 */
export default function ApprovalCard({ approval, ringColor, busy, onApprove, onDeny }: Props) {
  const [left, setLeft] = useState(() => approvalSecondsLeft(approval.expiresAt))
  const settled = useRef(false)
  const total = useRef(Math.max(1, approvalSecondsLeft(approval.expiresAt)))
  // Latest callbacks, so a parent re-render doesn't restart the countdown.
  const onDenyRef = useRef(onDeny)
  const onApproveRef = useRef(onApprove)
  onDenyRef.current = onDeny
  onApproveRef.current = onApprove

  useEffect(() => {
    settled.current = false
    total.current = Math.max(1, approvalSecondsLeft(approval.expiresAt))
    setLeft(approvalSecondsLeft(approval.expiresAt))
    const id = window.setInterval(() => {
      const next = approvalSecondsLeft(approval.expiresAt)
      setLeft(next)
      if (next <= 0 && !settled.current) {
        settled.current = true
        window.clearInterval(id)
        onDenyRef.current('timeout')
      }
    }, 250)
    return () => window.clearInterval(id)
  }, [approval.expiresAt, approval.confirmationId])

  const decide = (approve: boolean) => {
    if (settled.current) return
    settled.current = true
    if (approve) onApproveRef.current()
    else onDenyRef.current('user')
  }

  const pct = Math.min(100, (left / total.current) * 100)
  const lines = summarizeParams(approval.toolParams)

  return (
    <div
      role="alertdialog"
      aria-labelledby="gfai-approval-title"
      aria-describedby="gfai-approval-reason"
      className="gfai-fade w-full max-w-2xl rounded-lg border px-4 py-3 font-mono"
      style={{ borderColor: '#f59e0b88', background: 'rgba(40,20,0,0.85)' }}
    >
      <div className="flex items-center justify-between gap-3">
        <span id="gfai-approval-title" className="text-[11px] tracking-widest text-amber-300">
          ⚠ APPROVAL NEEDED · {approval.tool}
        </span>
        <span className="text-[11px] text-amber-200" aria-live="polite">
          {left}s
        </span>
      </div>
      <p id="gfai-approval-reason" className="mt-1 text-[11px] text-amber-100/80">{approval.reason}</p>
      {lines.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[10px] text-gray-300/80">
          {lines.map(line => <li key={line} className="break-all">{line}</li>)}
        </ul>
      )}
      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        <div className="h-full rounded-full bg-amber-400 transition-all duration-200" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[9px] text-gray-400">No answer counts as deny.</span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => decide(false)}
            className="rounded border border-red-700/60 px-3 py-1 text-[11px] text-red-300 transition hover:bg-red-950/40 disabled:opacity-40"
          >
            Deny
          </button>
          <button
            type="button"
            disabled={busy || left <= 0}
            onClick={() => decide(true)}
            className="rounded border px-3 py-1 text-[11px] transition disabled:opacity-40"
            style={{ borderColor: `${ringColor}aa`, color: ringColor, background: `${ringColor}18` }}
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  )
}
