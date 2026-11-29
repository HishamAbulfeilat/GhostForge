const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'api', 'health', 'route.ts'), 'utf8')

test('health route only exposes ok and uptime', () => {
  assert.match(src, /export function GET\(\)/)
  assert.match(src, /ok: true, uptimeSeconds:/)
  // It must never read settings, users or secrets.
  for (const forbidden of ['process.env', 'getUserByUsername', 'readFile', 'ACCESS_PIN', 'API_KEY']) {
    assert.ok(!src.includes(forbidden), `health route must not use ${forbidden}`)
  }
  assert.match(src, /no-store/)
})
