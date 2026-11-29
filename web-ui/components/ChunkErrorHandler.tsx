'use client'
import { useEffect, useState } from 'react'
import { clearChunkReloads, isChunkError, scheduleChunkReloadReset, tryChunkReload } from '@/lib/chunk-reload'

export function ChunkErrorHandler() {
  const [exhausted, setExhausted] = useState(false)

  useEffect(() => {
    // The app mounted fine: forget earlier reloads once it has stayed up a bit
    // (cancelled as soon as another chunk error shows up).
    const cancelReset = scheduleChunkReloadReset()

    const handleError = (event: ErrorEvent) => {
      if (isChunkError(event.message ?? '')) {
        console.warn('[GF] Chunk load error — reloading')
        event.preventDefault()
        handleChunkReload()
      }
    }

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isChunkError(String(event.reason))) {
        console.warn('[GF] Chunk load rejection — reloading')
        event.preventDefault()
        handleChunkReload()
      }
    }

    const handleChunkReload = () => {
      cancelReset()
      if (!tryChunkReload()) {
        // Give up auto-reloading — show a manual fallback instead so we
        // don't loop forever.
        console.warn('[GF] Chunk load kept failing — showing fallback screen')
        setExhausted(true)
      }
    }

    window.addEventListener('error', handleError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    return () => {
      cancelReset()
      window.removeEventListener('error', handleError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  if (!exhausted) return null

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-gray-950">
      <div className="mx-4 max-w-sm rounded-2xl border border-white/10 bg-gray-900/95 p-8 text-center shadow-2xl">
        <div className="mb-4 text-4xl">👻</div>
        <h1 className="text-lg font-semibold text-white">Something broke loading the app</h1>
        <p className="mt-2 text-sm text-gray-400">
          The app assets failed to load several times. Reload manually — if the problem
          persists, clear the browser cache or do a hard refresh.
        </p>
        <button
          type="button"
          onClick={() => {
            clearChunkReloads()
            window.location.reload()
          }}
          className="mt-6 w-full rounded-xl bg-sky-600 py-3 text-sm font-medium text-white transition-colors hover:bg-sky-500"
        >
          Reload app
        </button>
      </div>
    </div>
  )
}
