'use strict'
// Server-side hardening: client IP behind a proxy, bounded login tracking,
// body size caps, audit log caps, AI timeouts, async subprocesses, locked JSON
// stores, admin-only logs and MCP stdout buffering.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

const WEB_UI = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(WEB_UI, file), 'utf8')

// Modules that build paths from os.homedir() at load time must see the fake home.
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-hardening-'))
const savedHome = process.env.HOME
process.env.HOME = fakeHome

// lib/*.ts use extensionless relative imports; resolve them to the .ts file.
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

const { getClientIP, SHARED_CLIENT_KEY } = require('../lib/ratelimit.ts')
const intrusion = require('../lib/intrusion.ts')
const audit = require('../lib/audit.ts')
const jsonStore = require('../lib/json-store.ts')
const inbox = require('../lib/inbox.ts')
const { spawnCapture } = require('../lib/run-spawn.ts')
const providers = require('../lib/providers.ts')

test.after(() => {
  hooks.deregister()
  if (savedHome) process.env.HOME = savedHome
  else delete process.env.HOME
  fs.rmSync(fakeHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

const req = (map, extra = {}) => ({ headers: { get: k => map[k] ?? null }, ...extra })

// ── client IP ────────────────────────────────────────────────────────────────

test('TRUSTED_PROXY=1 uses only the rightmost X-Forwarded-For entry', () => {
  const env = { TRUSTED_PROXY: '1' }
  // Caddy appends the real peer; anything to its left was sent by the client.
  assert.equal(getClientIP(req({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }), env), '203.0.113.9')
  assert.equal(getClientIP(req({ 'x-forwarded-for': ' 2001:db8::5 ' }), env), '2001:db8::5')
  assert.equal(getClientIP(req({ 'x-forwarded-for': '::ffff:10.0.0.4' }), env), '10.0.0.4')
  // A junk rightmost value is not used as a key
  assert.equal(getClientIP(req({ 'x-forwarded-for': '1.1.1.1, <script>' }), env), SHARED_CLIENT_KEY)
})

test('spoofable X-Real-IP / CF-Connecting-IP are ignored unless TRUSTED_PROXY_HEADER names one', () => {
  const env = { TRUSTED_PROXY: '1' }
  const h = { 'x-real-ip': '1.1.1.1', 'cf-connecting-ip': '5.5.5.5', 'x-forwarded-for': '203.0.113.9' }
  assert.equal(getClientIP(req(h), env), '203.0.113.9')
  assert.equal(getClientIP(req(h), { ...env, TRUSTED_PROXY_HEADER: 'CF-Connecting-IP' }), '5.5.5.5')
  // Rotating X-Real-IP without XFF never yields a fresh key
  assert.equal(getClientIP(req({ 'x-real-ip': '1.1.1.1' }), env), SHARED_CLIENT_KEY)
  assert.equal(getClientIP(req({ 'x-real-ip': '9.9.9.9' }), env), SHARED_CLIENT_KEY)
})

test("without a trusted proxy or server.js every client is 'local', with one production warning", () => {
  assert.equal(getClientIP(req({ 'x-forwarded-for': '203.0.113.9' }), {}), SHARED_CLIENT_KEY)
  const warnings = []
  const original = console.warn
  console.warn = (...args) => warnings.push(args.join(' '))
  try {
    getClientIP(req({}), { NODE_ENV: 'production' })
    getClientIP(req({}), { NODE_ENV: 'production' })
  } finally {
    console.warn = original
  }
  assert.equal(warnings.length, 1, 'warned once per process')
  assert.match(warnings[0], /TRUSTED_PROXY=1/)
})

// ── failed-login tracking stays bounded ──────────────────────────────────────

test('failed-login Map prunes expired keys once it is large', () => {
  intrusion._resetIntrusionState()
  const t0 = 1_000_000
  for (let i = 0; i < 10_001; i++) intrusion.recordFailedLogin(`user-${i}`, t0)
  assert.equal(intrusion._failedLoginKeyCount(), 10_001)
  // 11 minutes later every earlier entry is outside the 10-minute window
  intrusion.recordFailedLogin('fresh', t0 + 11 * 60_000)
  assert.equal(intrusion._failedLoginKeyCount(), 1)
  assert.equal(intrusion.isLoginBlocked('fresh', t0 + 11 * 60_000), false)
  intrusion._resetIntrusionState()
})

// ── audit log caps ───────────────────────────────────────────────────────────

test('audit entries truncate username and user-agent, and the log rotates past 20 MB', async () => {
  const file = audit.getAuditFilePath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '')
  fs.truncateSync(file, audit.MAX_AUDIT_LOG_BYTES + 1) // sparse: cheap to create
  await audit.auditLog({ level: 'security', event: 'login_failed', userAgent: 'u'.repeat(5000), params: { username: 'n'.repeat(5000) } })
  assert.ok(fs.existsSync(file + '.1'), 'old log moved to audit.log.1')
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n')
  assert.equal(lines.length, 1)
  const entry = JSON.parse(lines[0])
  assert.equal(entry.userAgent.length, 256)
  assert.equal(entry.params.username.length, 64)
})

// ── JSON stores ──────────────────────────────────────────────────────────────

test('readJsonFile defaults only for a missing file and throws on unreadable JSON', async () => {
  const dir = fs.mkdtempSync(path.join(fakeHome, 'store-'))
  assert.deepEqual(await jsonStore.readJsonFile(path.join(dir, 'missing.json'), () => []), [])
  fs.writeFileSync(path.join(dir, 'bad.json'), '{not json')
  await assert.rejects(jsonStore.readJsonFile(path.join(dir, 'bad.json'), () => []), jsonStore.JsonStoreError)
})

test('concurrent inbox deliveries are all kept, and a corrupt inbox is never overwritten', async () => {
  await Promise.all(Array.from({ length: 25 }, (_, i) => inbox.deliverMessage('alice', 'bob', `hi ${i}`)))
  const messages = await inbox.getInbox('alice', true)
  assert.equal(messages.length, 25)

  const file = path.join(fakeHome, '.ghostforge', 'users', 'carol', 'inbox.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '[{"truncated":')
  await assert.rejects(inbox.deliverMessage('carol', 'bob', 'hello'))
  assert.equal(fs.readFileSync(file, 'utf8'), '[{"truncated":', 'left as it was')
})

test('stores and the memory route use the locked, atomic JSON helpers', () => {
  for (const file of ['lib/semantic-memory.ts', 'lib/devices.ts', 'lib/push.ts', 'lib/inbox.ts', 'app/api/jarvis/memory/route.ts']) {
    const src = read(file)
    assert.match(src, /withFileLock\(/, `${file} locks read-modify-write`)
    assert.match(src, /writeJsonAtomic\(/, `${file} writes atomically`)
    assert.doesNotMatch(src, /\bwriteFile\(/, `${file} has no direct writeFile`)
  }
})

// ── memory route ─────────────────────────────────────────────────────────────

test('memory route clones its defaults, guards facts and rejects bad JSON with 400', () => {
  const src = read('app/api/jarvis/memory/route.ts')
  assert.match(src, /structuredClone\(DEFAULT_MEMORY\)/)
  assert.doesNotMatch(src, /\{ \.\.\.DEFAULT_MEMORY \}/)
  assert.match(src, /Array\.isArray\(current\.facts\)/)
  const patch = src.slice(src.indexOf('export async function PATCH'))
  assert.match(patch, /try \{\s*fact = /)
  assert.match(patch, /status: 400/)
})

// ── async subprocesses ───────────────────────────────────────────────────────

test('spawnCapture reports output, exit status and timeouts like spawnSync', async () => {
  const ok = await spawnCapture(process.execPath, ['-e', 'process.stdout.write("hi"); process.exit(3)'])
  assert.equal(ok.stdout, 'hi')
  assert.equal(ok.status, 3)
  assert.equal(ok.error, undefined)

  const slow = await spawnCapture(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeout: 200 })
  assert.equal(slow.status, null)
  assert.match(slow.error.message, /ETIMEDOUT/)

  const missing = await spawnCapture('/definitely/not/a/binary', [])
  assert.ok(missing.error)
})

test('request handlers no longer call spawnSync', () => {
  for (const file of ['app/api/jarvis/route.ts', 'lib/agent-team-api.ts', 'app/api/worlds/agent-office/route.ts', 'app/api/worlds/ai-town/route.ts']) {
    const src = read(file)
    assert.doesNotMatch(src, /\bspawnSync\s*\(|\{[^}]*\bspawnSync\b[^}]*\}\s*=|import \{[^}]*\bspawnSync\b/, `${file} uses async subprocesses`)
  }
})

// ── body size limits ─────────────────────────────────────────────────────────

test('webhook and sign-in bodies are capped with 413 before parsing', () => {
  const webhook = read('app/api/webhook/route.ts')
  assert.match(webhook, /MAX_WEBHOOK_BODY_BYTES = 25 \* 1024 \* 1024/)
  assert.match(webhook, /content-length[\s\S]*status: 413/)
  assert.ok(webhook.indexOf('MAX_WEBHOOK_BODY_BYTES) {') < webhook.indexOf('await req.text()'), 'content-length checked before reading')

  const login = read('lib/login.ts')
  assert.match(login, /MAX_LOGIN_BODY_BYTES = 16 \* 1024/)
  assert.match(login, /status: 413/)
  assert.match(login, /Buffer\.byteLength\(text, 'utf8'\) > MAX_LOGIN_BODY_BYTES/)
  for (const route of ['app/api/auth/route.ts', 'app/api/auth/pin/route.ts']) {
    assert.match(read(route), /if \(!body\) return bodyTooLargeResponse\(\)/)
  }
})

test('webhook answers 202 and runs JARVIS in the background', () => {
  const webhook = read('app/api/webhook/route.ts')
  assert.doesNotMatch(webhook, /await fanOutToJarvis/)
  assert.match(webhook, /void fanOutToJarvis\([^)]*\)[\s\S]*\.catch\(/)
  assert.match(webhook, /status: 202/)
})

// ── admin-only logs ──────────────────────────────────────────────────────────

test('audit and webhook delivery logs require admin_tools', () => {
  assert.match(read('app/api/jarvis/audit/route.ts'), /requirePermission\(req, 'admin_tools'\)/)
  const webhook = read('app/api/webhook/route.ts')
  const logBranch = webhook.slice(webhook.indexOf("get('log') === '1'"))
  assert.match(logBranch.slice(0, 300), /requirePermission\(req, 'admin_tools'\)/)
})

// ── AI calls ─────────────────────────────────────────────────────────────────

test('AI SDK and Anthropic calls have timeouts; the free queue refuses long waits', () => {
  const ai = read('lib/ai.ts')
  assert.match(ai, /AbortSignal\.timeout\(SDK_CALL_TIMEOUT_MS\)/)
  assert.match(ai, /SDK_CALL_TIMEOUT_MS = 60_000/)
  assert.match(ai, /AbortSignal\.any\(\[callerSignal, timeout\]\)/)
  assert.match(ai, /abortSignal: sdkAbortSignal\(opts\.abortSignal\)/)
  assert.match(ai, /new Anthropic\(\{ apiKey, maxRetries: 0, timeout: 90_000 \}\)/)
  assert.match(ai, /MAX_ANONYMOUS_WAIT_MS = 20_000/)
  assert.match(ai, /add an AI key in Settings/i)
})

test('saving a key, selection or custom model notifies the model-chain cache', () => {
  const calls = []
  providers.onProviderSettingsChange(() => calls.push('changed'))
  providers.saveProviderKey('groq', 'test-key-1')
  assert.equal(providers.getProviderKey('groq'), 'test-key-1')
  assert.equal(providers.keySource('groq'), 'settings')
  providers.saveProviderKey('groq', '')
  assert.notEqual(providers.getProviderKey('groq'), 'test-key-1', 'cache invalidated on save')
  providers.saveSelection({ provider: 'groq', model: 'x' })
  providers.saveCustomModel({ name: 'Mine', baseURL: 'https://example.test/v1', model: 'm' })
  assert.equal(calls.length, 4)
  assert.match(read('lib/ai.ts'), /onProviderSettingsChange\(clearModelChainCache\)/)
})

test('JARVIS prompt cache validates lang and is capped', () => {
  const src = read('app/api/jarvis/route.ts')
  assert.match(src, /LANG_TAG = \/\^\[a-z\]\{2\}\(-\[A-Z\]\{2\}\)\?\$\//)
  assert.match(src, /MAX_PROMPT_CACHE = 200/)
  assert.match(src, /_promptCache\.size >= MAX_PROMPT_CACHE/)
})

// ── MCP stdout ───────────────────────────────────────────────────────────────

test('MCP client buffers partial stdout lines and handles child errors', () => {
  const src = read('lib/mcp.ts')
  assert.match(src, /buf \+= chunk\.toString\(\)/)
  assert.match(src, /buf = lines\.pop\(\) \?\? ''/)
  assert.match(src, /child\.on\('error'/)
})
