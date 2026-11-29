// Shared guard for auto-reloading after a chunk load error (stale deploy).
// Both app/error.tsx and components/ChunkErrorHandler.tsx use one
// sessionStorage counter so they can't keep reloading each other in a loop.

export const CHUNK_RELOAD_KEY = 'gf_chunk_reload'
export const MAX_CHUNK_RELOADS = 2
export const CHUNK_RELOAD_WINDOW_MS = 60_000
export const CHUNK_RELOAD_RESET_MS = 10_000

export interface ChunkReloadState { count: number; first: number }

export function isChunkError(message: string, name?: string): boolean {
  return (
    name === 'ChunkLoadError' ||
    message.includes('ChunkLoadError') ||
    message.includes('Loading chunk') ||
    message.includes('Failed to fetch dynamically imported module')
  )
}

/** Pure decision: may we reload now, and what state should be stored? */
export function nextChunkReload(prev: ChunkReloadState | null, now: number): { allow: boolean; state: ChunkReloadState } {
  if (!prev || now < prev.first || now - prev.first >= CHUNK_RELOAD_WINDOW_MS) {
    return { allow: true, state: { count: 1, first: now } }
  }
  if (prev.count < MAX_CHUNK_RELOADS) {
    return { allow: true, state: { count: prev.count + 1, first: prev.first } }
  }
  return { allow: false, state: prev }
}

function readState(): ChunkReloadState | null {
  try {
    const raw = sessionStorage.getItem(CHUNK_RELOAD_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ChunkReloadState>
    if (typeof parsed.count !== 'number' || typeof parsed.first !== 'number') return null
    return { count: parsed.count, first: parsed.first }
  } catch {
    return null
  }
}

/** Reloads the page unless the reload budget is used up. Returns whether it reloaded. */
export function tryChunkReload(): boolean {
  const { allow, state } = nextChunkReload(readState(), Date.now())
  if (!allow) return false
  try { sessionStorage.setItem(CHUNK_RELOAD_KEY, JSON.stringify(state)) } catch { /* storage unavailable */ }
  window.location.reload()
  return true
}

export function clearChunkReloads(): void {
  try { sessionStorage.removeItem(CHUNK_RELOAD_KEY) } catch { /* ignore */ }
}

/** After the app has stayed mounted for a while, forget earlier reloads. */
export function scheduleChunkReloadReset(ms = CHUNK_RELOAD_RESET_MS): () => void {
  const timer = setTimeout(clearChunkReloads, ms)
  return () => clearTimeout(timer)
}
