'use strict'
// Server mode (NEXT_PUBLIC_GF_SERVER_MODE=1): a `next start` install on a
// server has no desktop bridge, so the bridge-only pages are hidden from the
// nav and show a notice instead.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

delete process.env.NEXT_PUBLIC_GF_SERVER_MODE
const { SERVER_MODE, BRIDGE_ONLY_ROUTES, visibleNavItems } = require('../lib/server-mode.ts')

const WEB_UI = path.resolve(__dirname, '..')
const read = rel => fs.readFileSync(path.join(WEB_UI, rel), 'utf8')

const ITEMS = [
  { href: '/chat', label: 'Chat' },
  { href: '/terminal', label: 'Terminal' },
  { href: '/mac-control', label: 'Mac Control' },
  { href: '/remote', label: 'Remote' },
  { href: '/settings', label: 'Settings' },
  { href: '/remote-files', label: 'Not a bridge page' },
]

test('bridge-only routes are the terminal, Mac control and remote pages', () => {
  assert.deepEqual([...BRIDGE_ONLY_ROUTES].sort(), ['/mac-control', '/remote', '/terminal'])
})

test('server mode drops the bridge-only items and keeps the rest in order', () => {
  assert.deepEqual(visibleNavItems(ITEMS, true).map(i => i.href), ['/chat', '/settings', '/remote-files'])
})

test('desktop mode keeps every item and returns a copy', () => {
  const out = visibleNavItems(ITEMS, false)
  assert.deepEqual(out, ITEMS)
  assert.notEqual(out, ITEMS, 'callers can mutate the result without touching the input')
})

test('items keep their other fields', () => {
  const [chat] = visibleNavItems([{ href: '/chat', icon: 'c', label: 'Chat' }], true)
  assert.deepEqual(chat, { href: '/chat', icon: 'c', label: 'Chat' })
})

test('SERVER_MODE is off unless NEXT_PUBLIC_GF_SERVER_MODE is exactly 1', () => {
  assert.equal(SERVER_MODE, false)
  assert.match(read('lib/server-mode.ts'), /process\.env\.NEXT_PUBLIC_GF_SERVER_MODE === '1'/)
})

test('the Navbar filters its items through visibleNavItems', () => {
  const navbar = read('components/Navbar.tsx')
  assert.match(navbar, /visibleNavItems\(\w+, SERVER_MODE\)/)
  assert.match(navbar, /href: '\/terminal'/, 'the terminal link exists, so the filter matters')
})

test('the notice renders only in server mode and is on every bridge-only page', () => {
  const notice = read('components/ServerModeNotice.tsx')
  assert.match(notice, /if \(!SERVER_MODE\) return null/)
  assert.match(notice, /needs the Ghost Forge desktop bridge/)
  for (const page of ['app/terminal/page.tsx', 'app/mac-control/page.tsx', 'app/remote/page.tsx']) {
    const src = read(page)
    assert.match(src, /import \{ ServerModeNotice \} from '@\/components\/ServerModeNotice'/, page)
    assert.match(src, /<ServerModeNotice\b/, page)
  }
})
