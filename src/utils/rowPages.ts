// Supabase's Data API returns at most "max rows" rows per request (1,000 by default) and
// says nothing when it cuts a list short. These helpers read a list one page at a time
// with a stable keyset order until the server returns an empty page, so no row is ever
// dropped silently, whatever the project's max-rows setting is.
//
// Keyset (rather than offset) paging means a row that arrives while a list is loading can
// neither shift a page boundary nor appear twice.

export const ROW_PAGE_SIZE = 1000
// A safety stop: 500 pages of 1,000 is 500,000 rows. Reaching it reports the list as
// incomplete instead of looping forever.
export const ROW_MAX_PAGES = 500

export type PageResponse<T> = { data: T[] | null; error: unknown }

export type AllPagesResult<T> = {
  rows: T[]
  error: unknown
  // False when the safety stop was reached or a page made no progress.
  complete: boolean
  pages: number
}

export async function loadAllPages<T, C>(
  fetchPage: (cursor: C | null) => PromiseLike<PageResponse<T>>,
  cursorOf: (row: T) => C,
  keyOf: (row: T) => string,
  maxPages = ROW_MAX_PAGES,
): Promise<AllPagesResult<T>> {
  const rows: T[] = []
  const seen = new Set<string>()
  let cursor: C | null = null
  for (let page = 1; page <= maxPages; page += 1) {
    const { data, error } = await fetchPage(cursor)
    if (error) return { rows, error, complete: false, pages: page }
    const batch = data ?? []
    if (batch.length === 0) return { rows, error: null, complete: true, pages: page }
    let added = 0
    for (const row of batch) {
      const key = keyOf(row)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push(row)
      added += 1
    }
    // A page with nothing new means the cursor did not move; stop rather than loop.
    if (added === 0) return { rows, error: null, complete: false, pages: page }
    cursor = cursorOf(batch[batch.length - 1])
  }
  return { rows, error: null, complete: false, pages: maxPages }
}

// Leads are listed newest first: created_at descending, then id descending as the
// tie-break, so rows that share a timestamp still have one fixed order.
export type LeadCursor = { created_at: string; id: string }

export function leadCursorOf(row: LeadCursor): LeadCursor {
  return { created_at: row.created_at, id: row.id }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// PostgREST `or` filter for "rows after this cursor" in that order. The timestamp is
// quoted because it contains characters PostgREST treats as syntax.
export function leadsAfterCursorFilter(cursor: LeadCursor): string {
  if (!uuidPattern.test(cursor.id)) throw new Error('Unexpected lead id in page cursor.')
  const at = `"${cursor.created_at.replace(/["\\]/g, '')}"`
  return `created_at.lt.${at},and(created_at.eq.${at},id.lt.${cursor.id})`
}
