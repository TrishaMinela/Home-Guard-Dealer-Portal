// A tiny in-memory stand-in for the PostgREST features the lead and receipt loaders use:
// eq filters, the keyset `or` cursor, `id=gt.`, `order`, `limit`, and the server's
// max-rows cap, which silently cuts every response (the behavior the loaders defend against).
type Row = Record<string, unknown> & { id: string }

const leadCursor = /^\(created_at\.lt\."([^"]+)",and\(created_at\.eq\."([^"]+)",id\.lt\.([0-9a-f-]{36})\)\)$/i

function compareValues(left: unknown, right: unknown, column: string): number {
  if (column === 'created_at') return Date.parse(String(left)) - Date.parse(String(right))
  return String(left).toLowerCase() < String(right).toLowerCase() ? -1 : String(left).toLowerCase() > String(right).toLowerCase() ? 1 : 0
}

export function applyPostgrestQuery<T extends Row>(rows: readonly T[], params: URLSearchParams, maxRows = 1000): T[] {
  let result = [...rows]
  for (const [key, value] of params) {
    if (['select', 'order', 'limit', 'offset', 'or'].includes(key)) continue
    if (value.startsWith('eq.')) result = result.filter((row) => String(row[key]) === value.slice(3))
    else if (value.startsWith('gt.')) result = result.filter((row) => compareValues(row[key], value.slice(3), key) > 0)
    else throw new Error(`unsupported filter ${key}=${value}`)
  }
  const or = params.get('or')
  if (or) {
    const match = leadCursor.exec(or)
    if (!match || match[1] !== match[2]) throw new Error(`unsupported or filter ${or}`)
    const [, at, , id] = match
    result = result.filter((row) => compareValues(row.created_at, at, 'created_at') < 0
      || (compareValues(row.created_at, at, 'created_at') === 0 && compareValues(row.id, id, 'id') < 0))
  }
  const order = (params.get('order') ?? '').split(',').filter(Boolean).map((part) => {
    const [column, direction] = part.split('.')
    return { column, sign: direction === 'desc' ? -1 : 1 }
  })
  if (order.length) {
    result.sort((left, right) => {
      for (const { column, sign } of order) {
        const difference = compareValues(left[column], right[column], column)
        if (difference) return sign * difference
      }
      return 0
    })
  }
  const limit = Number(params.get('limit') ?? Infinity)
  return result.slice(0, Math.min(limit, maxRows))
}
