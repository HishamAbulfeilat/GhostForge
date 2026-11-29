'use strict'
// Sign out (POST /api/auth/logout) and sign out everywhere (?all=1).
// - The route always expires the session cookie, with the same attributes the
//   sign-in routes set it with, even when the session is already gone.
// - ?all=1 with a valid session calls endAllSessions, which bumps the account's
//   sessionVersion so every token issued before it stops working on every guard.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
const { tmpdir } = require('node:os')
const ts = require('typescript')

const WEB_UI = path.resolve(__dirname, '..')
const fakeHome = fs.mkdtempSync(path.join(tmpdir(), 'gf-logout-'))
process.env.HOME = fakeHome
process.env.USERPROFILE = fakeHome
process.env.ADMIN_USERNAME = 'owner'
process.env.ADMIN_PASSWORD = 'owner-password-123'
process.env.AUTH_SECRET = 'logout-route-test-secret-0123456789abcdef'
process.env.NODE_ENV = 'test'

const hooks = Module.registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (err) {
      if (specifier.startsWith('.')) return nextResolve(specifier + '.ts', context)
      throw err
    }
  },
})

const users = require('../lib/users.ts')
const auth = require('../lib/auth.ts')

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
test.after(async () => {
  await sleep(100)
  hooks.deregister()
  fs.rmSync(fakeHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

// ── endAllSessions against the real user store ──────────────────────────────

test('endAllSessions ends every session issued before it, on every guard', async () => {
  await users.ensureUserStore()
  const sara = await users.createUser({ name: 'Sara', username: 'sara', password: 'sara-password-1', permissions: ['chat'] })
  const phone = auth.createSessionToken(sara)
  const laptop = auth.createSessionToken(sara)
  assert.equal(auth.isValidAuthToken(phone), true)
  assert.equal(auth.isValidAuthToken(laptop), true)
  const before = users.sessionVersionOf(await users.getUserById(sara.id))

  assert.equal(await users.endAllSessions(sara.id), true)

  const after = await users.getUserById(sara.id)
  assert.equal(users.sessionVersionOf(after), before + 1, 'sessionVersion is bumped')
  assert.equal(auth.sessionMatchesUser(auth.verifySessionToken(phone), after), false, 'old token no longer matches the account')
  assert.equal(auth.isValidAuthToken(phone), false, 'phone session ended')
  assert.equal(auth.isValidAuthToken(laptop), false, 'laptop session ended')
  assert.equal(after.active, true, 'the account itself stays active')
  assert.equal(users.verifyPassword('sara-password-1', after.passwordHash), true, 'the password is unchanged')
  assert.equal(auth.isValidAuthToken(auth.createSessionToken(after)), true, 'signing in again works')
})

test('endAllSessions on an unknown id changes nothing', async () => {
  assert.equal(await users.endAllSessions('no-such-user'), false)
})

// ── The route, with its dependencies stubbed ────────────────────────────────

const state = { currentUser: null, ended: [] }

class NextResponse {
  constructor(body, init = {}) {
    this.status = init.status ?? 200
    this.body = body
    this.cookieJar = {}
    this.cookies = { set: (name, value, options) => { this.cookieJar[name] = { value, options } } }
  }
  static json(body, init = {}) { return new NextResponse(body, init) }
}

const stubs = {
  'next/server': { NextResponse },
  '@/lib/auth': {
    AUTH_COOKIE_NAME: 'gf_token',
    getCurrentUser: async () => state.currentUser,
  },
  '@/lib/users': {
    endAllSessions: async id => { state.ended.push(id); return true },
  },
  '@/lib/ratelimit': { getClientIP: () => 'local' },
  '@/lib/audit': { auditLog: async () => {} },
  '@/lib/intrusion': {
    MAX_FAILED_LOGINS: 5,
    recordFailedLogin: () => 1,
    reportUnauthorizedAccess: async () => ({ locked: false }),
  },
}

// Route modules get a require that serves the stubs above, so this works
// alongside the registerHooks resolver used for the real user store.
function stubbedRequire(request) {
  if (Object.hasOwn(stubs, request)) return stubs[request]
  if (request.startsWith('@/')) return loadTs(path.join(WEB_UI, request.slice(2)) + '.ts')
  return require(request)
}

const cache = new Map()
function loadTs(file) {
  if (cache.has(file)) return cache.get(file).exports
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} }
  cache.set(file, mod)
  new Function('exports', 'require', 'module', '__filename', '__dirname', compiled)(
    mod.exports, stubbedRequire, mod, file, path.dirname(file),
  )
  return mod.exports
}

const logoutRoute = loadTs(path.join(WEB_UI, 'app/api/auth/logout/route.ts'))
const login = loadTs(path.join(WEB_UI, 'lib/login.ts'))

function post(query = '', proto = 'https') {
  const url = `http://localhost/api/auth/logout${query}`
  return logoutRoute.POST({
    url,
    nextUrl: new URL(url),
    headers: new Map(Object.entries({ 'user-agent': 'node-test', 'x-forwarded-proto': proto })),
    cookies: { get: () => undefined },
  })
}

test.beforeEach(() => {
  state.currentUser = null
  state.ended = []
})

test('signed out: logout still expires the cookie and returns ok', async () => {
  const res = await post()
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true })
  const cookie = res.cookieJar.gf_token
  assert.ok(cookie, 'sets the session cookie')
  assert.equal(cookie.value, '')
  assert.equal(cookie.options.maxAge, 0)
  assert.deepEqual(state.ended, [])
})

test('the cleared cookie has the same attributes as the one sign-in sets', async () => {
  const req = { headers: new Map([['x-forwarded-proto', 'https']]), nextUrl: new URL('http://localhost/') }
  const signIn = login.setSession('tok', req).cookieJar.gf_token.options
  const res = await post()
  const signOut = res.cookieJar.gf_token.options
  assert.deepEqual({ ...signOut, maxAge: signIn.maxAge }, signIn, 'httpOnly, secure, sameSite and path match')
  assert.equal(signOut.secure, true)
  assert.equal(signOut.httpOnly, true)
  assert.equal(signOut.path, '/')
})

test('?all=1 without a valid session clears the cookie and ends nothing', async () => {
  const res = await post('?all=1')
  assert.equal(res.status, 200)
  assert.equal(res.cookieJar.gf_token.options.maxAge, 0)
  assert.deepEqual(state.ended, [])
})

test('?all=1 with a valid session ends every session of that account', async () => {
  state.currentUser = { id: 'u-sara', username: 'sara' }
  const res = await post('?all=1')
  assert.equal(res.status, 200)
  assert.equal(res.cookieJar.gf_token.options.maxAge, 0)
  assert.deepEqual(state.ended, ['u-sara'])
})

test('plain logout with a valid session only signs out this browser', async () => {
  state.currentUser = { id: 'u-sara', username: 'sara' }
  await post()
  await post('?all=0')
  assert.deepEqual(state.ended, [])
})

test('source: the route expires the cookie with maxAge 0 via the shared cookie options', () => {
  const route = fs.readFileSync(path.join(WEB_UI, 'app/api/auth/logout/route.ts'), 'utf8')
  const loginSrc = fs.readFileSync(path.join(WEB_UI, 'lib/login.ts'), 'utf8')
  assert.match(route, /clearSession\(req\)/)
  assert.match(loginSrc, /export function clearSession[\s\S]*?sessionCookieOptions\(req, 0\)/)
  assert.match(loginSrc, /export function setSession[\s\S]*?sessionCookieOptions\(req, /)
})
