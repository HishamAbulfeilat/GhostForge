/**
 * Small JSON-file store helpers (same approach as lib/jarvis-store.ts).
 *
 * - withFileLock: read-modify-write runs one at a time per file, so two
 *   concurrent requests can't each read the old file and drop the other's
 *   change.
 * - writeJsonAtomic: temp file (mode 0600) then rename, so a crash mid-write
 *   never leaves a truncated file.
 * - readJsonFile: only a missing file (ENOENT) yields the default. A file that
 *   exists but can't be parsed throws, instead of returning [] and having the
 *   next save wipe the user's data.
 */
import { randomBytes } from 'crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'fs/promises'
import { dirname } from 'path'

export class JsonStoreError extends Error {}

const queues = new Map<string, Promise<unknown>>()

/** Drop line breaks and other control characters so a path or error text can't forge log lines. */
function forLog(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 300)
}

export function withFileLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(file) ?? Promise.resolve()
  const run = prev.then(fn, fn)
  const tail = run.catch(() => {})
  queues.set(file, tail)
  void tail.then(() => { if (queues.get(file) === tail) queues.delete(file) })
  return run
}

/** Parsed file contents, or `fallback()` when the file does not exist. Throws on unreadable JSON. */
export async function readJsonFile<T>(file: string, fallback: () => T): Promise<T> {
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fallback()
    throw err
  }
  try {
    return JSON.parse(raw) as T
  } catch (err) {
    console.error('[json-store] %s is unreadable (%s); not overwriting it', forLog(file), forLog((err as Error).message))
    throw new JsonStoreError('The saved file is unreadable; it was left as it is')
  }
}

export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, file)
  } catch (err) {
    await unlink(tmp).catch(() => {})
    throw err
  }
}
