'use strict'
// Site-wide security headers in next.config.mjs.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const config = fs.readFileSync(path.join(__dirname, '..', 'next.config.mjs'), 'utf8')
const policy = (/key: 'Permissions-Policy', value: '([^']*)'/.exec(config) || [])[1] || ''

test('the site itself may use the microphone and camera (G.F.A.I voice, voice sign-in, camera)', () => {
  // An empty allowlist, microphone=(), blocks getUserMedia on our own pages too.
  assert.match(policy, /(^|, )microphone=\(self\)/)
  assert.match(policy, /(^|, )camera=\(self\)/)
  assert.match(policy, /(^|, )geolocation=\(\)/, 'nothing here needs location')
})

test('framing stays denied and HTTPS is remembered', () => {
  assert.match(config, /key: 'X-Frame-Options', value: 'DENY'/)
  assert.match(config, /key: 'X-Content-Type-Options', value: 'nosniff'/)
  assert.match(config, /key: 'Strict-Transport-Security', value: 'max-age=\d{7,}'/)
})
