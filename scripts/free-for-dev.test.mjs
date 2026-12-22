import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseArgs, run, usage } from './free-for-dev.mjs'
import {
  clearFreeForDevCache,
  findCategory,
  formatFreeForDev,
  loadFreeForDev,
  parseFreeForDev,
  plainText,
  safeUrl,
  searchFreeForDev,
} from '../web-ui/lib/free-for-dev.mjs'

const cliPath = fileURLToPath(new URL('./free-for-dev.mjs', import.meta.url))

// A small hand-written README in the upstream layout (no upstream text copied).
const README = [
  '# free-for.dev',
  '',
  'Intro text with a [link](https://example.com/intro) - not a service.',
  '',
  '# Table of Contents',
  '',
  '  - [Major Cloud Providers](#major-cloud-providers)',
  '  - [Managed Data Services](#managed-data-services)',
  '',
  '## Major Cloud Providers',
  '',
  '  * [Example Cloud](https://cloud.example.com)',
  '    * [Functions](https://cloud.example.com/functions) - 1 million calls per month',
  '    * [Object Store](https://cloud.example.com/store) - 5 GB of `storage`',
  '    * Full, detailed list - https://cloud.example.com/free',
  '',
  '## Managed Data Services',
  '',
  '  * [PgHost](https://pghost.example.com/) - Serverless **Postgres** with 0.5 GB free',
  '  * [DocDB](https://docdb.example.com) - Document database, 512 MB free, see [limits](https://docdb.example.com/limits)',
  '  * [Evil](javascript:alert(1)) - must never become a link',
  '  * [PgHost](https://pghost.example.com/) - Serverless **Postgres** with 0.5 GB free',
  '',
  '## CI and CD',
  '',
  '  * [BuildBot Cloud](https://ci.example.com) - 300 build minutes per month for public repositories',
  '  * [Specific Tools](https://tools.example.com) – A specific city-wide service',
  '',
  '## Empty Section',
  '',
  '**[⬆️ Back to Top](#table-of-contents)**',
].join('\n')

test('parser reads sections, nested provider items and plain-text descriptions', () => {
  const catalog = parseFreeForDev(README)
  assert.deepEqual(catalog.categories.map(c => [c.id, c.count]), [
    ['major-cloud-providers', 3],
    ['managed-data-services', 2],
    ['ci-and-cd', 2],
  ])
  const functions = catalog.items.find(i => i.name === 'Functions')
  assert.equal(functions.provider, 'Example Cloud')
  assert.equal(functions.categoryName, 'Major Cloud Providers')
  const store = catalog.items.find(i => i.name === 'Object Store')
  assert.equal(store.description, '5 GB of storage')
  const docdb = catalog.items.find(i => i.name === 'DocDB')
  assert.equal(docdb.description, 'Document database, 512 MB free, see limits')
  assert.equal(catalog.items.find(i => i.name === 'PgHost').description, 'Serverless Postgres with 0.5 GB free')
  assert.ok(catalog.items.every(i => i.url.startsWith('https://')), 'only web links are kept')
})

test('parser skips the table of contents, unsafe links and duplicates', () => {
  const catalog = parseFreeForDev(README)
  const names = catalog.items.map(i => i.name)
  assert.ok(!names.includes('Major Cloud Providers'), 'table of contents is not a service')
  assert.ok(!names.includes('link'), 'text before the first section is not a service')
  assert.ok(!names.includes('Evil'))
  assert.equal(names.filter(n => n === 'PgHost').length, 1)
  assert.equal(new Set(catalog.items.map(i => i.id)).size, catalog.items.length, 'ids are unique')
  assert.equal(safeUrl('javascript:alert(1)'), '')
  assert.equal(safeUrl('ftp://example.com'), '')
})

test('search maps everyday words to sections and ranks direct matches first', () => {
  const catalog = parseFreeForDev(README)
  const db = searchFreeForDev(catalog, { query: 'free postgres database' })
  assert.deepEqual(db.items.slice(0, 2).map(i => i.name).sort(), ['DocDB', 'PgHost'],
    'both data services outrank the rest, though only their descriptions say "postgres" or "database"')
  assert.equal(searchFreeForDev(catalog, { query: 'postgres' }).items[0].name, 'PgHost')

  const ci = searchFreeForDev(catalog, { query: 'ci' })
  assert.deepEqual(ci.items.map(i => i.name).sort(), ['BuildBot Cloud', 'Specific Tools'],
    'short words match whole words only, so "city" and "specific" in descriptions do not count')

  const scoped = searchFreeForDev(catalog, { category: 'Managed Data', limit: 1 })
  assert.equal(scoped.category.id, 'managed-data-services')
  assert.equal(scoped.total, 2)
  assert.equal(scoped.items.length, 1)

  assert.equal(searchFreeForDev(catalog, { query: 'quantum teleporter' }).total, 0)
  assert.equal(findCategory(catalog.categories, 'all'), null)
})

test('formatter lists categories, results with links, and attribution', () => {
  const catalog = parseFreeForDev(README)
  const overview = formatFreeForDev(catalog)
  assert.match(overview, /7 services in 3 categories/)
  assert.match(overview, /CI and CD \(2\)/)
  assert.match(overview, /free-for\.dev/)

  const answer = formatFreeForDev(catalog, { query: 'postgres' })
  assert.match(answer, /• PgHost \[Managed Data Services\]/)
  assert.ok(answer.includes('\n  https://pghost.example.com/\n'), 'each result carries its link on its own line')
  assert.match(answer, /pricing page/)

  assert.match(formatFreeForDev(catalog, { query: 'quantum teleporter' }), /No match/)
})

test('loader caches the list and serves the last good copy when a refresh fails', async () => {
  clearFreeForDevCache()
  let calls = 0
  const ok = async () => { calls += 1; return new Response(README, { status: 200 }) }
  const down = async () => { calls += 1; throw new Error('network down') }
  const url = 'https://mirror.example.com/README.md'

  const first = await loadFreeForDev({ url, fetchImpl: ok })
  assert.equal(first.items.length, 7)
  assert.equal(first.stale, false)
  await loadFreeForDev({ url, fetchImpl: ok })
  assert.equal(calls, 1, 'second read comes from the cache')

  const fallback = await loadFreeForDev({ url, fetchImpl: down, force: true })
  assert.equal(fallback.stale, true)
  assert.equal(fallback.items.length, 7)

  clearFreeForDevCache()
  await assert.rejects(loadFreeForDev({ url, fetchImpl: down }), /Could not load the free-for\.dev list/)
  await assert.rejects(
    loadFreeForDev({ url, fetchImpl: async () => new Response('nope', { status: 404 }) }),
    /HTTP 404/,
  )
  clearFreeForDevCache()
})

test('CLI parses commands and options', () => {
  assert.deepEqual(parseArgs(['search', 'postgres', 'database', '--limit', '3']), {
    command: 'search', query: 'postgres database', category: '', limit: 3, json: false, help: false,
  })
  assert.equal(parseArgs([]).command, 'list')
  assert.throws(() => parseArgs(['search']), /requires what you need/)
  assert.throws(() => parseArgs(['--limit', '0']), /positive/)
  assert.throws(() => parseArgs(['--nope']), /Unknown option/)
  assert.match(usage(), /Usage:/)
})

test('CLI reads a fixture without network access', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'free-for-dev-'))
  const fixture = path.join(dir, 'README.md')
  fs.writeFileSync(fixture, README, 'utf8')
  try {
    const text = await run(['search', 'postgres', '--fixture', fixture])
    assert.match(text, /PgHost/)
    const json = JSON.parse(await run(['--category', 'ci', '--json', '--fixture', fixture]))
    assert.equal(json.category.id, 'ci-and-cd')
    assert.equal(json.total, 2)

    const result = spawnSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /free-for\.dev/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('plain text never keeps markup, even from nested or broken tags', () => {
  assert.equal(plainText('a <scr<script>ipt>alert(1)</script> b'), 'a iptalert(1) b')
  assert.ok(!/[<>]/.test(plainText('<<b>>x<i')))
})
