import { SERVER_MODE } from '@/lib/server-mode'

/** Banner for bridge-only pages (terminal, Mac control, remote) on a server install. */
export function ServerModeNotice({ className = '' }: { className?: string }) {
  if (!SERVER_MODE) return null
  return (
    <div
      role="status"
      className={`border border-amber-500/30 bg-amber-950/40 px-4 py-2 text-xs text-amber-200 ${className}`}
    >
      This page needs the Ghost Forge desktop bridge, which isn&apos;t part of the server install. Open it from your computer&apos;s Ghost Forge app.
    </div>
  )
}
