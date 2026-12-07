'use strict'
// G.F.A.I custom widgets and orbit navigation (Jarvis Desktop parity).
// Covers spec validation, building a spec from a description (the model's
// JSON is checked like any other input and can't invent a picture address),
// the per-user store, the widgets API, and the orbit ring maths.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const Module = require('node:module')
const path = require('node:path')
const ts = require('typescript')

const WEB_UI = path.resolve(__dirname, '..')
// The libs import siblings without an extension; let Node find the .ts file.
Module.registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (err) {
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return nextResolve(`${specifier}.ts`, context)
      throw err
    }
  },
})

const w = require('../lib/jarvis-widgets.ts')
const store = require('../lib/jarvis-widgets-store.ts')
const orbit = require('../lib/orbit.ts')

test('specs are checked and filled in with defaults', () => {
  const clock = w.validateWidgetSpec({ source: 'clock', timeZone: 'Asia/Amman' })
  assert.equal(clock.ok, true)
  assert.deepEqual(clock.spec, { title: 'Clock', source: 'clock', frame: 'bare', size: 'md', refreshSeconds: 300, timeZone: 'Asia/Amman' })

  const weather = w.validateWidgetSpec({ source: 'WEATHER', city: '  Amman ', frame: 'card', size: 'lg', refreshSeconds: 5, title: 'Home\nweather' })
  assert.equal(weather.ok, true)
  assert.equal(weather.spec.source, 'weather')
  assert.equal(weather.spec.city, 'Amman')
  assert.equal(weather.spec.frame, 'card')
  assert.equal(weather.spec.refreshSeconds, 30, 'refresh is clamped to at least 30s')
  assert.equal(weather.spec.title, 'Home weather', 'control characters are collapsed')
  assert.equal(w.validateWidgetSpec({ source: 'system', refreshSeconds: 999999 }).spec.refreshSeconds, 3600)

  const countdown = w.validateWidgetSpec({ source: 'countdown', target: '2027-01-01' })
  assert.equal(countdown.spec.target, '2027-01-01T00:00:00.000Z')

  // Every frame is accepted, and a picture always uses the media frame.
  for (const frame of w.WIDGET_FRAMES) assert.equal(w.validateWidgetSpec({ source: 'text', text: 'hi', frame }).spec.frame, frame)
  assert.equal(w.validateWidgetSpec({ source: 'media', url: 'https://img.example.com/a.png', frame: 'card' }).spec.frame, 'media')
})

test('bad specs are refused with a reason', () => {
  const refused = [
    [null, /spec object/],
    [[], /spec object/],
    [{ source: 'shell', command: 'rm -rf /' }, /Unknown widget source/],
    [{ source: 'text' }, /needs some text/],
    [{ source: 'weather' }, /needs a city/],
    [{ source: 'clock', timeZone: 'Mars/Olympus' }, /Unknown time zone/],
    [{ source: 'countdown', target: 'soon' }, /needs a date/],
    [{ source: 'media', url: 'http://img.example.com/a.png' }, /https image/],
    [{ source: 'media', url: 'javascript:alert(1)' }, /https image/],
    [{ source: 'media', url: 'https://user:pw@img.example.com/a.png' }, /https image/],
    [{ source: 'media', url: 'https://localhost/a.png' }, /https image/],
  ]
  for (const [spec, why] of refused) {
    const r = w.validateWidgetSpec(spec)
    assert.equal(r.ok, false, JSON.stringify(spec))
    assert.match(r.error, why)
  }
  // Long text is cut, not refused.
  assert.equal(w.validateWidgetSpec({ source: 'text', text: 'x'.repeat(900) }).spec.text.length, 500)
})

test('the JSON object is found in a model reply, fenced or not', () => {
  assert.deepEqual(w.extractJsonObject('Sure!\n```json\n{"source":"clock"}\n```'), { source: 'clock' })
  assert.deepEqual(w.extractJsonObject('here {"source":"text","text":"a } b"} done'), { source: 'text', text: 'a } b' })
  assert.equal(w.extractJsonObject('no json here'), null)
  assert.equal(w.extractJsonObject('{"broken": '), null)
})

test('a description becomes a checked spec', async () => {
  const seen = []
  const gen = reply => async opts => { seen.push(opts); return reply }

  const ok = await w.buildSpecFromDescription('weather in Amman please', gen('```json\n{"title":"Amman","source":"weather","city":"Amman","frame":"panel","size":"md","refreshSeconds":600}\n```'))
  assert.equal(ok.ok, true)
  assert.equal(ok.spec.city, 'Amman')
  assert.equal(seen[0].temperature, 0)
  assert.match(seen[0].system, /ONE JSON object/)
  assert.equal(seen[0].prompt, 'weather in Amman please')

  const nope = await w.buildSpecFromDescription('show my bank balance', gen('{"error":"No source shows bank balances."}'))
  assert.deepEqual(nope, { ok: false, error: 'No source shows bank balances.' })

  const invented = await w.buildSpecFromDescription('a picture of a cat', gen('{"source":"media","url":"https://cats.example.com/cat.jpg"}'))
  assert.equal(invented.ok, false, 'the model may not choose a picture address')
  assert.match(invented.error, /Paste the https address/)

  const given = await w.buildSpecFromDescription('show https://cats.example.com/cat.jpg', gen('{"source":"media","url":"https://cats.example.com/cat.jpg"}'))
  assert.equal(given.ok, true)

  const unsafe = await w.buildSpecFromDescription('run a command', gen('{"source":"shell","command":"id"}'))
  assert.equal(unsafe.ok, false)

  const prose = await w.buildSpecFromDescription('anything', gen('I cannot do that.'))
  assert.equal(prose.ok, false)

  const empty = await w.buildSpecFromDescription('   ', gen('{}'))
  assert.equal(empty.ok, false)
  assert.equal(seen.length, 6, 'an empty description never reaches the model')
})

test('the store adds, lists and removes widgets, and drops bad saved entries', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-widgets-'))
  const file = path.join(dir, 'widgets.json')
  try {
    assert.deepEqual(await store.listWidgets('alice', file), [])
    const a = await store.addWidget('alice', w.validateWidgetSpec({ source: 'clock' }).spec, file)
    const b = await store.addWidget('alice', w.validateWidgetSpec({ source: 'text', text: 'hello' }).spec, file)
    assert.match(a.id, /^[a-f0-9]{12}$/)
    assert.deepEqual((await store.listWidgets('alice', file)).map(x => x.id), [a.id, b.id])
    assert.equal((fs.statSync(file).mode & 0o777).toString(8), '600')

    assert.equal(await store.removeWidget('alice', a.id, file), true)
    assert.equal(await store.removeWidget('alice', a.id, file), false)
    assert.deepEqual((await store.listWidgets('alice', file)).map(x => x.id), [b.id])

    // A hand-edited file can't put an unchecked spec on the board.
    const edited = path.join(dir, 'edited.json')
    const kept = await store.listWidgets('alice', file)
    fs.writeFileSync(edited, JSON.stringify({ version: 1, widgets: [...kept, { id: 'evil', source: 'media', url: 'javascript:alert(1)' }, { source: 'clock' }] }))
    assert.deepEqual((await store.listWidgets('alice', edited)).map(x => x.id), [b.id])

    // Concurrent adds are all kept, and the cap holds.
    const spec = w.validateWidgetSpec({ source: 'system' }).spec
    const results = await Promise.allSettled(Array.from({ length: w.MAX_WIDGETS + 3 }, () => store.addWidget('alice', spec, file)))
    assert.equal(results.filter(r => r.status === 'fulfilled').length, w.MAX_WIDGETS - 1)
    assert.match(results.find(r => r.status === 'rejected').reason.message, /already have 24 widgets/)
    assert.equal((await store.listWidgets('alice', file)).length, w.MAX_WIDGETS)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  assert.throws(() => store.widgetsFile('../root'), /No per-user JARVIS store/)
})

test('countdown parts', () => {
  const now = Date.parse('2026-12-31T22:58:57Z')
  assert.deepEqual(w.countdownParts('2027-01-02T00:00:00Z', now), { done: false, days: 1, hours: 1, minutes: 1, seconds: 3 })
  assert.equal(w.countdownParts('2020-01-01T00:00:00Z', now).done, true)
})

// ── API ────────────────────────────────────────────────────────────────────

class NextResponse {
  constructor(body, init = {}) { this.status = init.status ?? 200; this._body = body }
  static json(body, init = {}) { return new NextResponse(body, init) }
}
const access = { allow: true, perms: [] }
const memory = { widgets: [] }
const ai = { reply: '{"source":"clock","timeZone":"Asia/Tokyo"}', prompts: [] }
const stubs = {
  'next/server': { NextResponse },
  '@/lib/access': {
    requirePermission: async (_req, perm) => {
      access.perms.push(perm)
      return access.allow ? { username: 'alice', role: 'user' } : NextResponse.json({ error: 'nope' }, { status: 403 })
    },
  },
  '@/lib/jarvis-widgets': w,
  '@/lib/jarvis-widgets-store': {
    listWidgets: async () => memory.widgets,
    addWidget: async (_u, spec) => { const widget = { ...spec, id: 'abc123', createdAt: 1 }; memory.widgets.push(widget); return widget },
    removeWidget: async (_u, id) => { const before = memory.widgets.length; memory.widgets = memory.widgets.filter(x => x.id !== id); return memory.widgets.length < before },
  },
  '@/lib/ai': { generateWithFallback: async opts => { ai.prompts.push(opts.prompt); return { text: ai.reply } } },
  '@/lib/system-info': { getSystemSnapshot: () => ({ cpu: 12, ram: { pct: 40 }, disk: { pct: 70 }, battery: { present: false, pct: null }, uptimeSec: 5 }) },
}
function load(rel) {
  const file = path.join(WEB_UI, rel)
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const mod = new Module(file, module)
  mod.filename = file
  mod.paths = Module._nodeModulePaths(path.dirname(file))
  mod.require = req => (Object.hasOwn(stubs, req) ? stubs[req] : require(req))
  mod._compile(out, file)
  return mod.exports
}
const api = load('app/api/jarvis/widgets/route.ts')
const dataApi = load('app/api/jarvis/widgets/data/route.ts')
const req = (body, query = '') => ({ json: async () => body, nextUrl: new URL(`http://gf.test/api/jarvis/widgets${query}`) })

test('widgets API: permission, form spec, description, refusals and delete', async () => {
  memory.widgets = []
  access.perms = []
  access.allow = false
  assert.equal((await api.GET(req())).status, 403)
  access.allow = true
  assert.deepEqual(access.perms, ['chat'])

  const form = await api.POST(req({ spec: { source: 'weather', city: 'Amman' } }))
  assert.equal(form.status, 200)
  assert.equal(form._body.widget.city, 'Amman')

  const built = await api.POST(req({ describe: 'a clock for Tokyo' }))
  assert.equal(built.status, 200)
  assert.equal(built._body.widget.timeZone, 'Asia/Tokyo')
  assert.deepEqual(ai.prompts, ['a clock for Tokyo'])

  ai.reply = '{"source":"shell","command":"id"}'
  const bad = await api.POST(req({ describe: 'run id' }))
  assert.equal(bad.status, 400)
  assert.equal(memory.widgets.length, 2, 'nothing is saved when the spec is refused')

  assert.equal((await api.POST(req({ spec: { source: 'media', url: 'http://x.example.com/a.png' } }))).status, 400)
  assert.equal((await api.POST(req(null))).status, 400)

  assert.equal((await api.GET(req()))._body.widgets.length, 2)
  assert.equal((await api.DELETE(req(null, '?id=../../etc'))).status, 400)
  assert.equal((await api.DELETE(req(null, '?id=ffffff'))).status, 404)
  assert.equal((await api.DELETE(req(null, '?id=abc123'))).status, 200)
})

test('widget data: system needs system_info, browser-only sources return nothing', async () => {
  memory.widgets = [
    { id: 'aaaaaa', source: 'system', title: 'System', frame: 'panel', size: 'md', refreshSeconds: 30 },
    { id: 'bbbbbb', source: 'clock', title: 'Clock', frame: 'bare', size: 'md', refreshSeconds: 300 },
  ]
  access.perms = []
  const sys = await dataApi.GET(req(null, '?id=aaaaaa'))
  assert.equal(sys.status, 200)
  assert.deepEqual(sys._body.data, { cpu: 12, ram: 40, disk: 70, battery: null, uptimeSec: 5 })
  assert.deepEqual(access.perms, ['chat', 'system_info'])
  assert.deepEqual((await dataApi.GET(req(null, '?id=bbbbbb')))._body, { data: null })
  assert.equal((await dataApi.GET(req(null, '?id=zzz'))).status, 404)
})

// ── orbit navigation ───────────────────────────────────────────────────────

test('orbit ring: positions start at the top, arrows wrap, pages exist', () => {
  const p = orbit.orbitPositions(4, 100)
  assert.deepEqual(p, [{ x: 0, y: -100 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: -100, y: 0 }].map(({ x, y }) => ({ x: x + 0, y: y + 0 })))
  assert.equal(orbit.nextOrbitIndex(7, 'ArrowRight', 8), 0)
  assert.equal(orbit.nextOrbitIndex(0, 'ArrowLeft', 8), 7)
  assert.equal(orbit.nextOrbitIndex(3, 'Enter', 8), 3)
  for (const page of orbit.ORBIT_PAGES) {
    assert.ok(fs.existsSync(path.join(WEB_UI, 'app', page.href.slice(1), 'page.tsx')), `${page.href} is a real page`)
  }
})

test('the Jarvis page has the widgets panel and orbit, using logical utilities', () => {
  const page = fs.readFileSync(path.join(WEB_UI, 'app/jarvis/page.tsx'), 'utf8')
  assert.match(page, /<WidgetBoard ringColor=\{mc\.ring\} \/>/)
  assert.match(page, /<OrbitNav ringColor=\{mc\.ring\} \/>/)
  for (const rel of ['components/WidgetBoard.tsx', 'components/OrbitNav.tsx']) {
    const src = fs.readFileSync(path.join(WEB_UI, rel), 'utf8')
    assert.doesNotMatch(src, /\b(?:ml|mr|pl|pr|left|right)-\d|\btext-(?:left|right)\b/, `${rel} uses only logical utilities`)
    assert.doesNotMatch(src, /dangerouslySetInnerHTML/)
  }
  // The board must not pull server-only modules into the browser bundle.
  assert.doesNotMatch(fs.readFileSync(path.join(WEB_UI, 'components/WidgetBoard.tsx'), 'utf8'), /jarvis-widgets-store|json-store/)
  assert.doesNotMatch(fs.readFileSync(path.join(WEB_UI, 'lib/jarvis-widgets.ts'), 'utf8'), /from ['"](?:fs|crypto|path|node:)/)
})
