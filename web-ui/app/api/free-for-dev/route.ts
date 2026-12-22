import { NextRequest, NextResponse } from 'next/server'
import { isAuthorizedRequest } from '@/lib/auth'
import { ATTRIBUTION, SOURCE_REPO, SOURCE_SITE, loadFreeForDev, searchFreeForDev } from '@/lib/free-for-dev.mjs'

export const dynamic = 'force-dynamic'

const MAX_LIMIT = 200

// Browse and search the free-for.dev list of free-tier developer services.
// The list is read live from github.com/ripienaar/free-for-dev and cached in
// memory (see lib/free-for-dev.mjs); nothing from it is stored in this repo.
export async function GET(req: NextRequest) {
  if (!isAuthorizedRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const query = (searchParams.get('q') ?? '').slice(0, 200)
  const category = (searchParams.get('category') ?? '').slice(0, 100)
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 60, 1), MAX_LIMIT)
  const offset = Math.max(Number(searchParams.get('offset')) || 0, 0)
  const refresh = searchParams.get('refresh') === '1'

  try {
    const catalog = await loadFreeForDev({ force: refresh })
    const result = searchFreeForDev(catalog, { query, category, limit, offset })
    return NextResponse.json({
      type: 'free-for-dev',
      source: SOURCE_REPO,
      site: SOURCE_SITE,
      attribution: ATTRIBUTION,
      fetchedAt: catalog.fetchedAt,
      stale: catalog.stale,
      categories: catalog.categories,
      category: result.category?.id ?? 'all',
      total: result.total,
      offset,
      count: result.items.length,
      items: result.items,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not load the free-for.dev list'
    return NextResponse.json({ error: message, source: SOURCE_REPO, site: SOURCE_SITE }, { status: 502 })
  }
}
