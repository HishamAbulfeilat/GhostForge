// Types for lib/free-for-dev.mjs (plain JS so the CLI can share it).

export interface FreeForDevCategory {
  id: string
  name: string
  count: number
}

export interface FreeForDevItem {
  id: string
  name: string
  url: string
  description: string
  category: string
  categoryName: string
  /** Parent entry for nested items, e.g. "Amazon Web Services" for "Lambda". */
  provider?: string
}

export interface FreeForDevCatalog {
  categories: FreeForDevCategory[]
  items: FreeForDevItem[]
}

export interface LoadedFreeForDevCatalog extends FreeForDevCatalog {
  fetchedAt: string
  /** true when the live list could not be reached and a cached copy is served */
  stale: boolean
  source: string
}

export interface FreeForDevQuery {
  query?: string
  category?: string
  limit?: number
  offset?: number
}

export const SOURCE_REPO: string
export const SOURCE_SITE: string
export const DEFAULT_README_URL: string
export const ATTRIBUTION: string

export function slugify(text: string): string
export function plainText(markdown: string): string
export function safeUrl(url: string): string
export function parseFreeForDev(readme: string): FreeForDevCatalog
export function queryTerms(query: string): Array<{ word: string; aliases: string[] }>
export function findCategory(categories: FreeForDevCategory[], wanted: string): FreeForDevCategory | null
export function searchFreeForDev(
  catalog: FreeForDevCatalog,
  query?: FreeForDevQuery,
): { category: FreeForDevCategory | null; total: number; items: FreeForDevItem[] }
export function loadFreeForDev(options?: {
  url?: string
  force?: boolean
  fetchImpl?: typeof fetch
}): Promise<LoadedFreeForDevCatalog>
export function clearFreeForDevCache(): void
export function formatFreeForDev(
  catalog: FreeForDevCatalog & { stale?: boolean },
  query?: FreeForDevQuery,
): string
