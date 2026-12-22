#!/usr/bin/env node

// List and search free-for.dev (github.com/ripienaar/free-for-dev): free-tier
// services for developers. Shares its parser with the web UI and JARVIS
// (web-ui/lib/free-for-dev.mjs); the list is read live, never bundled.

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  SOURCE_SITE,
  formatFreeForDev,
  loadFreeForDev,
  parseFreeForDev,
  searchFreeForDev,
} from '../web-ui/lib/free-for-dev.mjs'

export function usage() {
  return `free-for.dev catalog: free tiers for developers

Usage:
  npm run free-for-dev
  node scripts/free-for-dev.mjs [list | categories | search <need>] [options]
  ghostforge free-for-dev search "postgres database"

With no command, lists the categories.

Commands:
  list | categories    List categories and how many services each has
  search <need>        Best matches for a need, e.g. "email sending"

Options:
  --category <name>    Limit to one category (id or name, e.g. dns, "Web Hosting")
  --limit <n>          How many results to show (default 10)
  --json               Print results as JSON
  --source-url <url>   Read the README from another URL (a mirror)
  --fixture <path>     Read a local README instead of fetching
  -h, --help           Show this help

The list is read live from ${SOURCE_SITE} (github.com/ripienaar/free-for-dev).
Free tiers change; check each provider's pricing page before relying on one.`
}

export function parseArgs(argv) {
  const options = { command: 'list', query: '', category: '', limit: 10, json: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} requires a value`)
      index += 1
      return next
    }
    if (arg === '-h' || arg === '--help') return { ...options, help: true }
    if (arg === 'list' || arg === 'categories') { options.command = 'list'; continue }
    if (arg === 'search') { options.command = 'search'; continue }
    if (arg === '--json') { options.json = true; continue }
    if (arg === '--category') { options.category = value(); continue }
    if (arg === '--search') { options.command = 'search'; options.query = value(); continue }
    if (arg === '--limit') {
      const n = Number(value())
      if (!Number.isInteger(n) || n < 1) throw new Error('--limit must be a positive whole number')
      options.limit = Math.min(n, 500)
      continue
    }
    if (arg === '--source-url' || arg === '--api-url') { options.sourceUrl = value(); continue }
    if (arg === '--fixture') { options.fixture = value(); continue }
    if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`)
    if (options.command === 'search') {
      options.query = options.query ? `${options.query} ${arg}` : arg
      continue
    }
    throw new Error(`Unknown command: ${arg}`)
  }
  if (options.command === 'search' && !options.query && !options.category) {
    throw new Error('search requires what you need, e.g. search "postgres database"')
  }
  return options
}

async function readCatalog(options) {
  if (options.fixture) {
    const text = fs.readFileSync(path.resolve(process.cwd(), options.fixture), 'utf8')
    return { ...parseFreeForDev(text), stale: false }
  }
  return loadFreeForDev({ url: options.sourceUrl })
}

export async function run(argv) {
  const options = parseArgs(argv)
  if (options.help) return usage()
  const catalog = await readCatalog(options)
  const wantsList = options.command === 'list' && !options.category

  if (options.json) {
    if (wantsList) return JSON.stringify({ categories: catalog.categories, total: catalog.items.length }, null, 2)
    const result = searchFreeForDev(catalog, options)
    return JSON.stringify({ category: result.category, total: result.total, items: result.items }, null, 2)
  }
  if (wantsList) return formatFreeForDev(catalog, {})
  return formatFreeForDev(catalog, options)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await run(process.argv.slice(2)))
  } catch (error) {
    console.error(`Error: ${error.message}`)
    process.exitCode = 1
  }
}
