'use strict'
// G.F.A.I smart home (Home Assistant), Jarvis Desktop parity.
// Covers config parsing, action → service mapping, name matching, the
// "verify before claiming success" loop, the approval rule for unlock/open,
// and the board API refusing those sensitive actions.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
const ts = require('typescript')

const WEB_UI = path.resolve(__dirname, '..')
// audit.ts imports siblings without an extension; let Node find the .ts file.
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
const ha = require('../lib/home-assistant.ts')

const CFG = { url: 'http://ha.test:8123', token: 'tok' }

/** A tiny fake Home Assistant: states plus the services that change them. */
function fakeHass(initial, { stuck = false, status = 200 } = {}) {
  const states = new Map(initial.map(e => [e.entity_id, structuredClone(e)]))
  const calls = []
  const json = (body, s = 200) => ({ ok: s >= 200 && s < 300, status: s, json: async () => body })
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', auth: init.headers?.Authorization, body: init.body })
    if (status !== 200) return json({}, status)
    const u = new URL(url)
    if (u.pathname === '/api/states') return json([...states.values()])
    if (u.pathname.startsWith('/api/states/')) {
      const e = states.get(u.pathname.slice('/api/states/'.length))
      return e ? json(e) : json({}, 404)
    }
    const m = u.pathname.match(/^\/api\/services\/([a-z_]+)\/([a-z_]+)$/)
    if (m) {
      const data = JSON.parse(init.body || '{}')
      const e = states.get(data.entity_id)
      if (e && !stuck) {
        const svc = m[2]
        if (svc === 'turn_on') { e.state = 'on'; if (data.brightness_pct) e.attributes.brightness = Math.round(data.brightness_pct * 2.55) }
        if (svc === 'turn_off') e.state = 'off'
        if (svc === 'toggle') e.state = e.state === 'on' ? 'off' : 'on'
        if (svc === 'lock') e.state = 'locked'
        if (svc === 'unlock') e.state = 'unlocked'
        if (svc === 'close_cover') e.state = 'closed'
        if (svc === 'set_temperature') e.attributes.temperature = data.temperature
      }
      return json([])
    }
    return json({}, 404)
  }
  return { fetchImpl, calls, states }
}

const HOME = [
  { entity_id: 'light.kitchen', state: 'off', attributes: { friendly_name: 'Kitchen' } },
  { entity_id: 'light.kitchen_ceiling', state: 'off', attributes: { friendly_name: 'Kitchen Ceiling' } },
  { entity_id: 'light.bedroom_left', state: 'on', attributes: { friendly_name: 'Bedroom Lamp Left' } },
  { entity_id: 'light.bedroom_right', state: 'on', attributes: { friendly_name: 'Bedroom Lamp Right' } },
  { entity_id: 'switch.coffee', state: 'off', attributes: { friendly_name: 'Coffee Machine' } },
  { entity_id: 'lock.front_door', state: 'locked', attributes: { friendly_name: 'Front Door' } },
  { entity_id: 'cover.garage', state: 'open', attributes: { friendly_name: 'Garage Door' } },
  { entity_id: 'climate.living', state: 'heat', attributes: { friendly_name: 'Living Room', temperature: 21, current_temperature: 20 } },
  { entity_id: 'sensor.outside', state: '14', attributes: { friendly_name: 'Outside Temperature', unit_of_measurement: '°C' } },
  { entity_id: 'scene.movie', state: 'scening', attributes: { friendly_name: 'Movie Night' } },
]

test('config: needs a URL and a token, http(s) only, no credentials in the URL', () => {
  assert.equal(ha.hassConfig({}), null)
  assert.equal(ha.hassConfig({ HASS_URL: 'http://ha:8123' }), null)
  assert.equal(ha.hassConfig({ HASS_URL: 'file:///etc/passwd', HASS_TOKEN: 't' }), null)
  assert.equal(ha.hassConfig({ HASS_URL: 'http://u:p@ha:8123', HASS_TOKEN: 't' }), null)
  assert.equal(ha.hassConfig({ HASS_URL: 'not a url', HASS_TOKEN: 't' }), null)
  assert.deepEqual(ha.hassConfig({ HASS_URL: 'http://ha.local:8123/', HASS_TOKEN: ' t ' }), { url: 'http://ha.local:8123', token: 't' })
  assert.deepEqual(ha.hassConfig({ HOME_ASSISTANT_URL: 'https://x.ui.nabu.casa', HOME_ASSISTANT_TOKEN: 't' }), { url: 'https://x.ui.nabu.casa', token: 't' })
})

test('actions map to the right Home Assistant services', () => {
  assert.deepEqual(ha.serviceFor('light.kitchen', 'turn_on'), { domain: 'light', service: 'turn_on', data: { entity_id: 'light.kitchen' } })
  assert.deepEqual(ha.serviceFor('light.kitchen', 'set_brightness', '40%').data, { entity_id: 'light.kitchen', brightness_pct: 40 })
  assert.equal(ha.serviceFor('light.kitchen', 'set_brightness', '0').service, 'turn_off')
  assert.equal(ha.serviceFor('lock.front_door', 'unlock').service, 'unlock')
  assert.equal(ha.serviceFor('cover.garage', 'close').service, 'close_cover')
  assert.equal(ha.serviceFor('scene.movie', 'activate').service, 'turn_on')
  assert.deepEqual(ha.serviceFor('climate.living', 'set_temperature', '22°C').data, { entity_id: 'climate.living', temperature: 22 })
  assert.ok('error' in ha.serviceFor('climate.living', 'set_temperature', '90'))
  assert.ok('error' in ha.serviceFor('sensor.outside', 'turn_on'), 'sensors are read-only')
  assert.ok('error' in ha.serviceFor('switch.coffee', 'unlock'))
  assert.ok('error' in ha.serviceFor('lock.front_door', 'toggle'))
  assert.ok('error' in ha.serviceFor('light.kitchen', 'self_destruct'))
  assert.ok('error' in ha.serviceFor('../../etc', 'turn_on'))
})

test('unlocking and opening are sensitive; ordinary switching is not', () => {
  assert.equal(ha.isSensitiveHomeAction('unlock', 'front door'), true)
  assert.equal(ha.isSensitiveHomeAction('open', 'garage'), true)
  assert.equal(ha.isSensitiveHomeAction('turn_off', 'lock.front_door'), true)
  assert.equal(ha.isSensitiveHomeAction('toggle', 'cover.garage'), true)
  assert.equal(ha.isSensitiveHomeAction('turn_off', 'kitchen light'), false)
  assert.equal(ha.isSensitiveHomeAction('lock', 'lock.front_door'), false)
  assert.equal(ha.isSensitiveHomeAction('close', 'cover.garage'), false)
})

test('G.F.A.I holds home_control unlock/open for approval', () => {
  const { assessRisk } = require('../lib/audit.ts')
  assert.equal(assessRisk('home_control', { target: 'front door', action: 'unlock' }).requires_confirmation, true)
  assert.equal(assessRisk('home_control', { target: 'garage door', action: 'open' }).requires_confirmation, true)
  assert.equal(assessRisk('home_control', { target: 'kitchen', action: 'turn_on' }).requires_confirmation, false)
  assert.equal(assessRisk('home_status', {}).requires_confirmation, false)
})

test('names: exact id or name wins, closest match first', () => {
  assert.equal(ha.findEntities(HOME, 'light.kitchen')[0].entity_id, 'light.kitchen')
  assert.equal(ha.findEntities(HOME, 'Kitchen')[0].entity_id, 'light.kitchen')
  assert.equal(ha.findEntities(HOME, 'the kitchen ceiling light')[0].entity_id, 'light.kitchen_ceiling')
  assert.equal(ha.findEntities(HOME, 'coffee')[0].entity_id, 'switch.coffee')
  assert.deepEqual(ha.findEntities(HOME, 'toaster'), [])
  assert.deepEqual(ha.findEntities(HOME, 'outside', ['light']), [])
})

test('control: switches the device, reads it back and says it is verified', async () => {
  const hass = fakeHass(HOME)
  const r = await ha.controlDevice(CFG, 'kitchen ceiling', 'turn_on', undefined, { fetchImpl: hass.fetchImpl, pollMs: 1 })
  assert.equal(r.ok, true)
  assert.equal(r.verified, true)
  assert.equal(r.entityId, 'light.kitchen_ceiling')
  assert.match(r.message, /Kitchen Ceiling is now on/)
  assert.ok(hass.calls.every(c => c.auth === 'Bearer tok'), 'token sent on every call')
  assert.ok(hass.calls.some(c => c.method === 'POST' && c.url.endsWith('/api/services/light/turn_on')))
  assert.ok(hass.calls.filter(c => c.url.endsWith('/api/states/light.kitchen_ceiling')).length >= 1, 'state read back')
})

test('control: a device that does not change is reported as not verified', async () => {
  const hass = fakeHass(HOME, { stuck: true })
  const r = await ha.controlDevice(CFG, 'coffee machine', 'turn_on', undefined, { fetchImpl: hass.fetchImpl, pollMs: 5, verifyTimeoutMs: 30 })
  assert.equal(r.verified, false)
  assert.match(r.message, /still shows off/)
})

test('control: thermostat is verified by its target temperature', async () => {
  const hass = fakeHass(HOME)
  const r = await ha.controlDevice(CFG, 'living room', 'set_temperature', '23', { fetchImpl: hass.fetchImpl, pollMs: 1 })
  assert.equal(r.verified, true)
  assert.match(r.message, /set to 23°/)
})

test('control: two equal matches are asked about, unknown names and bad tokens are explained', async () => {
  const hass = fakeHass(HOME)
  const both = await ha.controlDevice(CFG, 'bedroom lamp', 'turn_off', undefined, { fetchImpl: hass.fetchImpl })
  assert.equal(both.ok, false)
  assert.match(both.message, /Which one: Bedroom Lamp Left, Bedroom Lamp Right/)
  assert.ok(!hass.calls.some(c => c.method === 'POST'), 'nothing switched while ambiguous')

  const none = await ha.controlDevice(CFG, 'toaster', 'turn_on', undefined, { fetchImpl: hass.fetchImpl })
  assert.match(none.message, /couldn't find a device called "toaster"/)

  const denied = fakeHass(HOME, { status: 401 })
  await assert.rejects(ha.controlDevice(CFG, 'kitchen', 'turn_on', undefined, { fetchImpl: denied.fetchImpl }), /refused the token/)
})

test('board view keeps board domains, trims attributes and sorts', () => {
  const board = ha.toBoardEntities([...HOME, { entity_id: 'camera.porch', state: 'idle', attributes: { access_token: 'secret' } }])
  assert.ok(!board.some(e => e.entityId === 'camera.porch'), 'cameras are not on the board')
  const climate = board.find(e => e.entityId === 'climate.living')
  assert.deepEqual(climate, { entityId: 'climate.living', domain: 'climate', name: 'Living Room', state: 'heat', temperature: 21, currentTemperature: 20 })
  assert.ok(!JSON.stringify(board).includes('secret'))
  assert.equal(board[0].domain, 'climate')
})

// ── Board API (/api/jarvis/home) ────────────────────────────────────────────

class NextResponse {
  constructor(body, init = {}) { this.status = init.status ?? 200; this._body = body }
  static json(body, init = {}) { return new NextResponse(body, init) }
}
const access = { allow: true }
const stubs = {
  'next/server': { NextResponse },
  '@/lib/access': {
    requirePermission: async (_req, perm) => {
      assert.equal(perm, 'smart_home')
      return access.allow ? { username: 'alice', role: 'admin' } : NextResponse.json({ error: 'nope' }, { status: 403 })
    },
  },
  '@/lib/audit': { auditLog: async () => {} },
}
function loadRoute() {
  const file = path.join(WEB_UI, 'app/api/jarvis/home/route.ts')
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const mod = new Module(file, module)
  mod.filename = file
  mod.paths = Module._nodeModulePaths(path.dirname(file))
  mod.require = req => {
    if (Object.hasOwn(stubs, req)) return stubs[req]
    if (req === '@/lib/home-assistant') return ha
    return require(req)
  }
  mod._compile(out, file)
  return mod.exports
}
const route = loadRoute()
const post = body => route.POST({ json: async () => body })

test('board API: not set up, permission, and unlock/open refused', async () => {
  const saved = { url: process.env.HASS_URL, token: process.env.HASS_TOKEN }
  delete process.env.HASS_URL; delete process.env.HASS_TOKEN
  try {
    const off = await route.GET({})
    assert.equal(off._body.configured, false)
    assert.match(off._body.message, /HASS_URL and HASS_TOKEN/)

    access.allow = false
    assert.equal((await route.GET({})).status, 403)
    access.allow = true

    process.env.HASS_URL = 'http://ha.test:8123'
    process.env.HASS_TOKEN = 'tok'
    const unlock = await post({ entityId: 'lock.front_door', action: 'unlock' })
    assert.equal(unlock.status, 403)
    assert.match(unlock._body.error, /approval/)
    assert.equal((await post({ entityId: 'cover.garage', action: 'open' })).status, 403)
    assert.equal((await post({ entityId: '../../x', action: 'turn_on' })).status, 400)
    assert.equal((await post({ entityId: 'light.kitchen', action: 'explode' })).status, 400)
  } finally {
    if (saved.url === undefined) delete process.env.HASS_URL; else process.env.HASS_URL = saved.url
    if (saved.token === undefined) delete process.env.HASS_TOKEN; else process.env.HASS_TOKEN = saved.token
  }
})

test('the Jarvis page has the smart home board, and its controls use logical utilities', () => {
  const page = fs.readFileSync(path.join(WEB_UI, 'app/jarvis/page.tsx'), 'utf8')
  assert.match(page, /<SmartHomeBoard/)
  const board = fs.readFileSync(path.join(WEB_UI, 'components/SmartHomeBoard.tsx'), 'utf8')
  assert.doesNotMatch(board, /\b(ml|mr|pl|pr)-\d|text-(left|right)\b/)
  assert.match(board, /onAsk\(`unlock the/, 'unlock goes through G.F.A.I approval')
})

// ── Approval is decided on the device a name resolves to ────────────────────

test('a resolved unlock or open counts as sensitive, whatever words asked for it', () => {
  assert.equal(ha.isSensitiveCall(ha.serviceFor('lock.front_door', 'turn_off')), true, 'turn_off on a lock unlocks it')
  assert.equal(ha.isSensitiveCall(ha.serviceFor('cover.garage', 'turn_on')), true, 'turn_on on a cover opens it')
  assert.equal(ha.isSensitiveCall(ha.serviceFor('cover.garage', 'toggle')), true, 'toggle may open a cover')
  assert.equal(ha.isSensitiveCall(ha.serviceFor('lock.front_door', 'lock')), false)
  assert.equal(ha.isSensitiveCall(ha.serviceFor('cover.garage', 'close')), false)
  assert.equal(ha.isSensitiveCall(ha.serviceFor('light.kitchen', 'turn_off')), false)
})

test('control: "turn off the front door" does not unlock it without approval', async () => {
  const hass = fakeHass(HOME)
  const r = await ha.controlDevice(CFG, 'front door', 'turn_off', undefined, { fetchImpl: hass.fetchImpl, pollMs: 1 })
  assert.equal(r.ok, false)
  assert.equal(r.needsApproval, true)
  assert.match(r.message, /approval/)
  assert.ok(!hass.calls.some(c => c.method === 'POST'), 'no service was called')
  assert.equal(hass.states.get('lock.front_door').state, 'locked')
})

test('control: "turn on the garage" does not open it without approval', async () => {
  const hass = fakeHass(HOME.map(e => e.entity_id === 'cover.garage' ? { ...e, state: 'closed' } : e))
  const r = await ha.controlDevice(CFG, 'garage', 'turn_on', undefined, { fetchImpl: hass.fetchImpl, pollMs: 1 })
  assert.equal(r.needsApproval, true)
  assert.ok(!hass.calls.some(c => c.method === 'POST'))
})

test('control: an approved unlock runs and is verified', async () => {
  const hass = fakeHass(HOME)
  const r = await ha.controlDevice(CFG, 'lock.front_door', 'unlock', undefined, { fetchImpl: hass.fetchImpl, pollMs: 1, allowSensitive: true })
  assert.equal(r.ok, true)
  assert.equal(r.verified, true)
  assert.equal(hass.states.get('lock.front_door').state, 'unlocked')
})

test('control: exact mode matches entity ids only, never names', async () => {
  const hass = fakeHass(HOME)
  const fuzzy = await ha.controlDevice(CFG, 'l.front', 'turn_off', undefined, { fetchImpl: hass.fetchImpl, exact: true })
  assert.equal(fuzzy.ok, false)
  assert.match(fuzzy.message, /couldn't find/)
  const exact = await ha.controlDevice(CFG, 'light.kitchen', 'turn_on', undefined, { fetchImpl: hass.fetchImpl, pollMs: 1, exact: true })
  assert.equal(exact.verified, true)
})

test('sensitiveTarget names the lock or cover a call would unlock or open', async () => {
  const hass = fakeHass(HOME)
  const opts = { fetchImpl: hass.fetchImpl }
  assert.equal(await ha.sensitiveTarget(CFG, 'front door', 'turn_off', undefined, opts), 'lock.front_door')
  assert.equal(await ha.sensitiveTarget(CFG, 'garage', 'turn_on', undefined, opts), 'cover.garage')
  assert.equal(await ha.sensitiveTarget(CFG, 'front door', 'lock', undefined, opts), null)
  assert.equal(await ha.sensitiveTarget(CFG, 'kitchen ceiling', 'turn_off', undefined, opts), null)
  assert.equal(await ha.sensitiveTarget(CFG, 'toaster', 'turn_off', undefined, opts), null)
})

test('board API: a look-alike id can not reach a lock through name matching', async () => {
  const hass = fakeHass(HOME)
  const file = path.join(WEB_UI, 'app/api/jarvis/home/route.ts')
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const mod = new Module(file, module)
  mod.filename = file
  mod.paths = Module._nodeModulePaths(path.dirname(file))
  const fakeHa = {
    ...ha,
    controlDevice: (cfg, target, action, value, opts = {}) => ha.controlDevice(cfg, target, action, value, { ...opts, fetchImpl: hass.fetchImpl, pollMs: 1 }),
  }
  mod.require = req => {
    if (Object.hasOwn(stubs, req)) return stubs[req]
    if (req === '@/lib/home-assistant') return fakeHa
    return require(req)
  }
  mod._compile(out, file)
  const saved = { url: process.env.HASS_URL, token: process.env.HASS_TOKEN }
  process.env.HASS_URL = 'http://ha.test:8123'
  process.env.HASS_TOKEN = 'tok'
  try {
    const sneaky = await mod.exports.POST({ json: async () => ({ entityId: 'l.front', action: 'turn_off' }) })
    assert.notEqual(sneaky.status, 200)
    const direct = await mod.exports.POST({ json: async () => ({ entityId: 'lock.front_door', action: 'turn_off' }) })
    assert.equal(direct.status, 403)
    assert.equal(hass.states.get('lock.front_door').state, 'locked')
    assert.ok(!hass.calls.some(c => c.method === 'POST'))
  } finally {
    if (saved.url === undefined) delete process.env.HASS_URL; else process.env.HASS_URL = saved.url
    if (saved.token === undefined) delete process.env.HASS_TOKEN; else process.env.HASS_TOKEN = saved.token
  }
})

test('G.F.A.I runs a held unlock only for the approved stored call', () => {
  const src = fs.readFileSync(path.join(WEB_UI, 'app/api/jarvis/route.ts'), 'utf8')
  assert.match(src, /controlDevice\(cfg, target, action, params\.value, \{ allowSensitive: approved \}\)/)
  assert.match(src, /executeTool\(pending\.tool, pending\.toolParams, currentUser, true\)/)
  assert.match(src, /aiResp\.tool === 'home_control'[\s\S]{0,200}homeControlNeedingApproval/)
  // Every other executeTool call keeps the default (not approved).
  const calls = src.match(/executeTool\([^)]*\)/g) || []
  assert.equal(calls.filter(c => /,\s*true\)$/.test(c)).length, 1)
})
