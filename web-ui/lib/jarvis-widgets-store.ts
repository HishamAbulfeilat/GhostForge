/**
 * Per-user store for G.F.A.I widgets (server only).
 *
 *   ~/.ghostforge/users/<username>/jarvis/widgets.json
 *
 * Every saved widget is checked again on read, so a hand-edited file can't
 * put an unchecked spec on the board.
 */
import { randomBytes } from 'crypto'
import { join } from 'path'
import { jarvisUserDir } from './jarvis-store'
import { readJsonFile, withFileLock, writeJsonAtomic } from './json-store'
import { MAX_WIDGETS, validateWidgetSpec, type Widget, type WidgetSpec } from './jarvis-widgets'

interface WidgetStore { widgets: Widget[]; version: number }

export function widgetsFile(username: string): string {
  return join(jarvisUserDir(username), 'widgets.json')
}

function emptyStore(): WidgetStore {
  return { widgets: [], version: 1 }
}

function cleanStore(data: unknown): WidgetStore {
  const list = data && typeof data === 'object' && Array.isArray((data as WidgetStore).widgets) ? (data as WidgetStore).widgets : []
  const widgets: Widget[] = []
  for (const w of list) {
    const checked = validateWidgetSpec(w)
    if (!checked.ok || typeof w.id !== 'string') continue
    widgets.push({ ...checked.spec, id: w.id, createdAt: Number(w.createdAt) || 0 })
  }
  return { widgets: widgets.slice(0, MAX_WIDGETS), version: 1 }
}

export async function listWidgets(username: string, file = widgetsFile(username)): Promise<Widget[]> {
  return cleanStore(await readJsonFile<unknown>(file, emptyStore)).widgets
}

export async function addWidget(username: string, spec: WidgetSpec, file = widgetsFile(username)): Promise<Widget> {
  return withFileLock(file, async () => {
    const store = cleanStore(await readJsonFile<unknown>(file, emptyStore))
    if (store.widgets.length >= MAX_WIDGETS) throw new Error(`You already have ${MAX_WIDGETS} widgets. Remove one first.`)
    const widget: Widget = { ...spec, id: randomBytes(6).toString('hex'), createdAt: Date.now() }
    store.widgets.push(widget)
    await writeJsonAtomic(file, store)
    return widget
  })
}

export async function removeWidget(username: string, id: string, file = widgetsFile(username)): Promise<boolean> {
  return withFileLock(file, async () => {
    const store = cleanStore(await readJsonFile<unknown>(file, emptyStore))
    const next = store.widgets.filter(w => w.id !== id)
    if (next.length === store.widgets.length) return false
    await writeJsonAtomic(file, { ...store, widgets: next })
    return true
  })
}
