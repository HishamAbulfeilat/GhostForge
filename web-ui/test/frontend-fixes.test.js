const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

// Source-level checks for the web-ui front-end fixes (leaked mic stream,
// 60Hz re-renders, hidden-tab polling, sticky headers under the Navbar,
// mobile viewport, terminal connect races, chunk reload loops).

const root = join(__dirname, '..')
const read = rel => readFileSync(join(root, rel), 'utf8')

const { startVisibleInterval } = require('../lib/use-visible-interval.ts')
const { nextChunkReload, isChunkError, MAX_CHUNK_RELOADS, CHUNK_RELOAD_WINDOW_MS } = require('../lib/chunk-reload.ts')

const jarvis = read('app/jarvis/page.tsx')

/** Source between startMarker and the next endMarker after it. */
function block(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `missing ${startMarker}`)
  const end = src.indexOf(endMarker, start)
  assert.ok(end > start, `missing ${endMarker} after ${startMarker}`)
  return src.slice(start, end)
}

test('audio analyser reuses the mic stream, stops its own tracks and is stopped on unmount', () => {
  assert.match(jarvis, /startAudioAnalyser = useCallback\(async \(existingStream\?: MediaStream \| null\)/)
  assert.match(jarvis, /void startAudioAnalyser\(micStream\)/)
  const stop = block(jarvis, 'const stopAudioAnalyser = useCallback(', '}, [])')
  assert.match(stop, /audioStreamOwnedRef\.current/)
  assert.match(stop, /getTracks\(\)\.forEach\(t => t\.stop\(\)\)/)
  // Unmount cleanup of the init effect
  const cleanup = block(jarvis, 'window.speechSynthesis?.removeEventListener(\'voiceschanged\', loadVoices)', '}, [])')
  assert.match(cleanup, /stopAudioAnalyser\(\)/)
})

test('orb audio level updates are throttled', () => {
  assert.match(jarvis, /AUDIO_LEVEL_MIN_INTERVAL_MS = 100/)
  assert.match(jarvis, /AUDIO_LEVEL_MIN_DELTA = 0\.03/)
  const start = block(jarvis, 'const startAudioAnalyser = useCallback(', '}, [stopAudioAnalyser])')
  assert.match(start, /now - lastUpdate >= AUDIO_LEVEL_MIN_INTERVAL_MS/)
  // setAudioLevel is only called inside the throttle guard
  assert.equal((start.match(/setAudioLevel\(/g) || []).length, 1)
})

test('hardware metrics poll /api/dashboard every 30s, only while visible', () => {
  const hw = block(jarvis, 'function HardwareMetrics(', 'if (isMobile) return null')
  assert.doesNotMatch(hw, /setInterval\(/)
  assert.match(hw, /startVisibleInterval\([^)]*\)[^\n]*30_000/)
})

test('clipboard watching is opt-in and never runs while hidden', () => {
  assert.match(jarvis, /const \[clipboardWatchEnabled, setClipboardWatchEnabled\] = useState\(false\)/)
  const effect = block(jarvis, 'const pollClipboard = async', '}, [platform.isMobile, clipboardWatchEnabled])')
  assert.match(effect, /if \(document\.hidden\) return/)
  const fullEffectStart = jarvis.lastIndexOf('useEffect(() => {', jarvis.indexOf('const pollClipboard = async'))
  assert.match(jarvis.slice(fullEffectStart, jarvis.indexOf('const pollClipboard = async')), /if \(!clipboardWatchEnabled\) return/)
  // Toggle persists via guarded localStorage
  assert.match(jarvis, /try \{ localStorage\.setItem\(CLIPBOARD_WATCH_KEY, String\(next\)\) \} catch/)
  assert.match(jarvis, /aria-label="Toggle clipboard intelligence"/)
})

test('mic hints branch on secure context, not hostname', () => {
  assert.doesNotMatch(jarvis, /use localhost:3001/)
  assert.match(jarvis, /window\.isSecureContext/)
  assert.ok((jarvis.match(/micUnsupportedHint\(\)/g) || []).length >= 2)
})

test('jarvis inbox polling pauses in hidden tabs', () => {
  const inbox = block(jarvis, 'const checkInbox = async', 'messagesEndRef.current?.scrollIntoView')
  assert.doesNotMatch(inbox, /setInterval\(checkInbox/)
  assert.match(inbox, /startVisibleInterval\(/)
})

test('page sticky headers sit below the global Navbar', () => {
  assert.match(read('app/globals.css'), /--nav-h:\s*45px/)
  for (const page of ['dashboard', 'settings', 'marketplace', 'features', 'models', 'mac-control']) {
    const src = read(`app/${page}/page.tsx`)
    assert.match(src, /sticky top-\[var\(--nav-h\)\]/, `${page} header should use --nav-h`)
    assert.doesNotMatch(src, /sticky top-0 z-/, `${page} still has a sticky top-0 header`)
  }
})

test('ChatInterface uses dynamic viewport height, safe-area padding and visible-only polling', () => {
  const chat = read('components/ChatInterface.tsx')
  assert.match(chat, /\bh-dvh\b/)
  assert.doesNotMatch(chat, /\bh-screen\b/)
  assert.match(chat, /env\(safe-area-inset-bottom\)/)
  assert.doesNotMatch(chat, /setInterval\(checkBridge/)
  assert.match(chat, /startVisibleInterval\(checkBridge, 15000\)/)
})

test('BridgeControl polls only while visible', () => {
  const src = read('components/BridgeControl.tsx')
  assert.doesNotMatch(src, /setInterval\(/)
  assert.match(src, /useVisibleInterval\(/)
})

test('XTermWrapper guards overlapping connects and explains a missing bridge', () => {
  const src = read('components/XTermWrapper.tsx')
  assert.match(src, /connectingRef\.current\) return/)
  const connect = block(src, 'const connect = useCallback(', 'const ws = new WebSocket(')
  assert.ok((connect.match(/isStale\(\)/g) || []).length >= 2, 'recheck disposal after each await')
  const s503 = block(connect, 'res.status === 503', 'if (!res.ok)')
  assert.match(s503, /needs the desktop bridge, which isn\\'t running on this server/)
  assert.doesNotMatch(s503, /bridge\.sh/)
})

test('dashboard route probes the configured PORT', () => {
  const src = read('app/api/dashboard/route.ts')
  assert.match(src, /process\.env\.PORT/)
  assert.doesNotMatch(src, /checkUrl\('http:\/\/localhost:3001'/)
})

test('error.tsx and ChunkErrorHandler share one loop-guarded reload counter', () => {
  const err = read('app/error.tsx')
  const handler = read('components/ChunkErrorHandler.tsx')
  assert.doesNotMatch(err, /window\.location\.reload\(\)\n\s*\}\n\s*\}, \[error\]\)/)
  assert.match(err, /tryChunkReload\(\)/)
  assert.match(handler, /tryChunkReload\(\)/)
  assert.match(handler, /scheduleChunkReloadReset\(\)/)
})

test('nextChunkReload allows at most 2 reloads within 60s', () => {
  assert.equal(MAX_CHUNK_RELOADS, 2)
  const t0 = 1_000_000
  let r = nextChunkReload(null, t0)
  assert.equal(r.allow, true)
  r = nextChunkReload(r.state, t0 + 1000)
  assert.equal(r.allow, true)
  r = nextChunkReload(r.state, t0 + 2000)
  assert.equal(r.allow, false, 'third reload inside the window is refused')
  r = nextChunkReload(r.state, t0 + CHUNK_RELOAD_WINDOW_MS + 1)
  assert.equal(r.allow, true, 'window expired, budget resets')
  assert.equal(r.state.count, 1)
  assert.ok(isChunkError('', 'ChunkLoadError'))
  assert.ok(isChunkError('Loading chunk 12 failed'))
  assert.ok(!isChunkError('TypeError: x is undefined'))
})

test('startVisibleInterval skips hidden ticks, refreshes on becoming visible, cleans up', () => {
  const listeners = new Map()
  const doc = {
    hidden: false,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type) },
  }
  let tick = null
  let cleared = false
  const timers = {
    setInterval: (fn, ms) => { assert.equal(ms, 5000); tick = fn; return 42 },
    clearInterval: id => { assert.equal(id, 42); cleared = true },
  }
  let calls = 0
  const stop = startVisibleInterval(() => { calls++ }, 5000, doc, timers)

  tick()
  assert.equal(calls, 1)
  doc.hidden = true
  tick(); tick()
  assert.equal(calls, 1, 'no calls while hidden')
  listeners.get('visibilitychange')()
  assert.equal(calls, 1, 'hiding does not trigger a call')
  doc.hidden = false
  listeners.get('visibilitychange')()
  assert.equal(calls, 2, 'one call on becoming visible')

  stop()
  assert.ok(cleared)
  assert.equal(listeners.has('visibilitychange'), false)
})

test('useVisibleInterval hook exists and checks document.hidden', () => {
  const src = read('lib/use-visible-interval.ts')
  assert.match(src, /export function useVisibleInterval\(fn: \(\) => void, ms: number, enabled = true\)/)
  assert.match(src, /doc\.hidden/)
  assert.match(src, /visibilitychange/)
})
