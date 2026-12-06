// Production builds must not depend on Google Fonts answering: a bad
// response from it made next/font fail the whole build on CI (Nov 29).
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const layout = fs.readFileSync(path.join(root, 'app/layout.tsx'), 'utf8')

test('the root layout loads its fonts locally, not from Google Fonts', () => {
  assert.doesNotMatch(layout, /next\/font\/google/)
  assert.match(layout, /from 'next\/font\/local'/)
})

test('every local font file the layout names exists and is a woff2 file', () => {
  const files = [...layout.matchAll(/src: '\.\/(_fonts\/[^']+\.woff2)'/g)].map(m => m[1])
  assert.equal(files.length, 3)
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(root, 'app', rel))
    assert.equal(buf.subarray(0, 4).toString('latin1'), 'wOF2', `${rel} is not woff2`)
  }
})

test('no other file imports next/font/google', () => {
  const hits = []
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(tsx?|jsx?|mjs)$/.test(e.name) && fs.readFileSync(p, 'utf8').includes('next/font/google')) hits.push(p)
    }
  }
  for (const d of ['app', 'components', 'lib']) walk(path.join(root, d))
  assert.deepEqual(hits, [])
})
