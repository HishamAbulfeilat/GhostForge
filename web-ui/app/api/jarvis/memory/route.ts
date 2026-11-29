import { NextRequest, NextResponse } from 'next/server'
import { join } from 'path'
import { homedir } from 'os'
import { getCurrentUser } from '@/lib/auth'
import { JsonStoreError, readJsonFile, withFileLock, writeJsonAtomic } from '@/lib/json-store'

interface Memory {
  userName: string
  preferences: { city: string; music: string; language: string }
  facts: string[]
  conversationCount: number
  firstSeen: string
  lastSeen?: string
}

const DEFAULT_MEMORY: Memory = {
  userName: '',
  preferences: { city: 'Riyadh', music: 'spotify', language: 'en' },
  facts: [],
  conversationCount: 0,
  firstSeen: new Date().toISOString(),
}

function memoryPathFor(username: string): string {
  return join(homedir(), '.ghostforge', 'users', username.toLowerCase(), 'memory.json')
}

/** Missing file → a fresh copy of the defaults (never the shared object); unreadable → throws. */
async function readMemory(username: string): Promise<Memory> {
  const data = await readJsonFile<Memory | null>(memoryPathFor(username), () => structuredClone(DEFAULT_MEMORY))
  const memory = data && typeof data === 'object' && !Array.isArray(data) ? data : structuredClone(DEFAULT_MEMORY)
  if (!Array.isArray(memory.facts)) memory.facts = []
  return memory
}

/** Locked read-modify-write with an atomic save. */
function updateMemory(username: string, fn: (current: Memory) => Memory): Promise<Memory> {
  const path = memoryPathFor(username)
  return withFileLock(path, async () => {
    const updated = fn(await readMemory(username))
    await writeJsonAtomic(path, updated)
    return updated
  })
}

function storeError(error: unknown) {
  if (error instanceof JsonStoreError) return NextResponse.json({ error: error.message }, { status: 500 })
  throw error
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await readMemory(user.username))
  } catch (error) {
    return storeError(error)
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  let patch: Partial<Memory>
  try {
    patch = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  try {
    const updated = await updateMemory(user.username, current => ({ ...current, ...patch, lastSeen: new Date().toISOString() }))
    return NextResponse.json(updated)
  } catch (error) {
    return storeError(error)
  }
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  let fact: unknown
  try {
    fact = ((await req.json()) as { fact?: unknown } | null)?.fact
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (!fact || typeof fact !== 'string') return NextResponse.json({ error: 'No fact' }, { status: 400 })
  try {
    const updated = await updateMemory(user.username, current => {
      const facts = Array.isArray(current.facts) ? current.facts : []
      if (!facts.includes(fact)) facts.push(fact)
      return {
        ...current,
        facts,
        conversationCount: (current.conversationCount || 0) + 1,
        lastSeen: new Date().toISOString(),
      }
    })
    return NextResponse.json(updated)
  } catch (error) {
    return storeError(error)
  }
}
