'use strict'
// Phone-friendly sign-in: the login page remembers PIN vs password, and the PIN
// field is set up so phones don't autocapitalize, autocorrect or spellcheck it
// (PINs may contain letters, so no numeric keypad).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const src = fs.readFileSync(path.resolve(__dirname, '../app/login/page.tsx'), 'utf8')

test('the last used sign-in mode is remembered with the safe storage helpers', () => {
  assert.match(src, /import \{ safeGet, safeSet \} from '@\/lib\/storage'/)
  assert.match(src, /const LOGIN_MODE_KEY = 'gf_login_mode'/)
  assert.match(src, /safeGet\(LOGIN_MODE_KEY\)/)
  assert.match(src, /saved === 'pin' \|\| saved === 'password'/, 'only a known mode is restored')
  // Saved on a successful sign-in, not on a failed one.
  assert.match(src, /if \(res\.ok\) \{\s*safeSet\(LOGIN_MODE_KEY, mode\)/)
  assert.doesNotMatch(src, /localStorage\./, 'no direct localStorage access')
})

test('the saved mode is read after mount, so server and client render the same first', () => {
  assert.match(src, /useState<'password' \| 'pin'>\('password'\)/)
  assert.match(src, /useEffect\(\(\) => \{\s*const saved = safeGet\(LOGIN_MODE_KEY\)/)
})

test('the PIN field is phone-friendly without forcing a numeric keypad', () => {
  const pinInput = src.match(/<input(?:(?!<input)[\s\S])*?aria-label="PIN"[\s\S]*?\/>/)?.[0]
  assert.ok(pinInput, 'PIN input found')
  assert.match(pinInput, /type="password"/)
  assert.match(pinInput, /autoComplete="current-password"/)
  assert.match(pinInput, /autoCapitalize="off"/)
  assert.match(pinInput, /autoCorrect="off"/)
  assert.match(pinInput, /spellCheck=\{false\}/)
  assert.doesNotMatch(pinInput, /inputMode=/)
})
