// Proves the lead and receipt loaders never drop rows at the Data API's per-request cap.
// Synthetic TEST ONLY data; the "server" is the in-memory PostgREST stand-in.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { groupLeadsByContact, leadContactMetrics } from '../src/utils/leadContacts.ts'
import { NOTIFICATION_PAGE_SIZE, orderNotifications, unreadNotificationCount } from '../src/utils/notificationList.ts'
import {
  leadCursorOf,
  leadsAfterCursorFilter,
  loadAllPages,
  ROW_PAGE_SIZE,
  type LeadCursor,
} from '../src/utils/rowPages.ts'
import type { Lead } from '../src/types/lead.ts'
import { applyPostgrestQuery } from './fixtures/postgrestPages.ts'
import { bulkSyntheticLeads, dealerA, syntheticLeads } from './fixtures/syntheticLeadContacts.ts'

// The same request shape the hooks send: order created_at.desc,id.desc, limit, keyset `or`.
function leadPageRequest(cursor: LeadCursor | null, dealerId?: string) {
  const params = new URLSearchParams({ select: '*' })
  if (dealerId) params.set('dealer_id', `eq.${dealerId}`)
  if (cursor) params.set('or', `(${leadsAfterCursorFilter(cursor)})`)
  params.set('order', 'created_at.desc,id.desc')
  params.set('limit', String(ROW_PAGE_SIZE))
  return params
}

function server(rows: () => Lead[], maxRows: number, requests: URLSearchParams[] = []) {
  return (cursor: LeadCursor | null) => {
    const params = leadPageRequest(cursor)
    requests.push(params)
    return Promise.resolve({ data: applyPostgrestQuery(rows(), params, maxRows), error: null })
  }
}

const newestFirst = (left: Lead, right: Lead) => Date.parse(right.created_at) - Date.parse(left.created_at) || (right.id > left.id ? 1 : right.id < left.id ? -1 : 0)
const bulk = bulkSyntheticLeads(2537, dealerA)

test('more than 1,000 leads all load, once each, newest first, past a 1,000-row server cap', async () => {
  const requests: URLSearchParams[] = []
  const result = await loadAllPages(server(() => bulk, 1000, requests), leadCursorOf, (lead) => lead.id)
  assert.equal(result.error, null)
  assert.equal(result.complete, true)
  assert.equal(result.rows.length, 2537)
  assert.equal(new Set(result.rows.map((lead) => lead.id)).size, 2537)
  assert.deepEqual(result.rows.map((lead) => lead.id), [...bulk].sort(newestFirst).map((lead) => lead.id))
  // 1,000 + 1,000 + 537, then an empty page ends the list.
  assert.equal(requests.length, 4)
  assert.ok(requests.every((params) => params.get('limit') === '1000' && params.get('order') === 'created_at.desc,id.desc'))
})

test('a server cap smaller than the page size still loads everything', async () => {
  const result = await loadAllPages(server(() => bulk, 300), leadCursorOf, (lead) => lead.id)
  assert.equal(result.complete, true)
  assert.equal(result.rows.length, 2537)
})

test('without paging the same server would silently return only 1,000 and the totals would be wrong', async () => {
  const truncated = applyPostgrestQuery(bulk, new URLSearchParams({ order: 'created_at.desc,id.desc' }), 1000)
  assert.equal(truncated.length, 1000)
  const now = new Date('2026-11-28T20:00:00.000Z')
  const full = leadContactMetrics(groupLeadsByContact(bulk), now)
  const cut = leadContactMetrics(groupLeadsByContact(truncated), now)
  assert.equal(full.totalSubmissions, 2537)
  assert.equal(full.totalContacts, Math.ceil(2537 / 3))
  assert.notEqual(cut.totalContacts, full.totalContacts)
  const loaded = await loadAllPages(server(() => bulk, 1000), leadCursorOf, (lead) => lead.id)
  assert.deepEqual(leadContactMetrics(groupLeadsByContact(loaded.rows), now), full)
})

test('leads that arrive while the list is loading cause no duplicates and no gaps', async () => {
  const rows = [...bulk]
  let calls = 0
  const result = await loadAllPages((cursor: LeadCursor | null) => {
    calls += 1
    // Two new submissions land between page 1 and page 2.
    if (calls === 2) rows.push(...bulkSyntheticLeads(2, dealerA, 'cccccccc', '2026-11-30T12:00:00.000Z'))
    return Promise.resolve({ data: applyPostgrestQuery(rows, leadPageRequest(cursor), 1000), error: null })
  }, leadCursorOf, (lead) => lead.id)
  assert.equal(result.complete, true)
  assert.equal(result.rows.length, 2537, 'every row that existed when loading started')
  assert.equal(new Set(result.rows.map((lead) => lead.id)).size, result.rows.length)
})

test('a failed page is reported as an error, never as a shorter list', async () => {
  let calls = 0
  const result = await loadAllPages((cursor: LeadCursor | null) => {
    calls += 1
    if (calls === 2) return Promise.resolve({ data: null, error: { message: 'timeout' } })
    return Promise.resolve({ data: applyPostgrestQuery(bulk, leadPageRequest(cursor), 1000), error: null })
  }, leadCursorOf, (lead) => lead.id)
  assert.deepEqual(result.error, { message: 'timeout' })
  assert.equal(result.complete, false)
})

test('a server that ignores the cursor, or the safety stop, ends as incomplete instead of looping', async () => {
  const ignoring = await loadAllPages(() => Promise.resolve({ data: bulk.slice(0, 1000), error: null }), leadCursorOf, (lead) => lead.id)
  assert.equal(ignoring.complete, false)
  assert.equal(ignoring.rows.length, 1000)
  assert.equal(ignoring.pages, 2)
  const stopped = await loadAllPages(server(() => bulk, 1000), leadCursorOf, (lead) => lead.id, 2)
  assert.equal(stopped.complete, false)
  assert.equal(stopped.rows.length, 2000)
})

test('the page cursor is quoted and only accepts a real lead id', () => {
  assert.equal(
    leadsAfterCursorFilter({ created_at: '2026-12-01T18:33:37.459567+00:00', id: 'bbbbbbbb-0000-4000-8000-000000000001' }),
    'created_at.lt."2026-12-01T18:33:37.459567+00:00",and(created_at.eq."2026-12-01T18:33:37.459567+00:00",id.lt.bbbbbbbb-0000-4000-8000-000000000001)',
  )
  assert.throws(() => leadsAfterCursorFilter({ created_at: '2026-12-01', id: 'x),id.gt.(0' }))
})

test('read receipts past 1,000 all load by id, so read notifications stay read', async () => {
  const receipts = Array.from({ length: 2345 }, (_, index) => ({
    id: `dddddddd-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    notification_type: 'lead',
    source_id: `eeeeeeee-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    source_version: '',
  }))
  const result = await loadAllPages((afterId: string | null) => {
    const params = new URLSearchParams({ order: 'id.asc', limit: String(ROW_PAGE_SIZE) })
    if (afterId) params.set('id', `gt.${afterId}`)
    return Promise.resolve({ data: applyPostgrestQuery(receipts, params, 1000), error: null })
  }, (row) => row.id, (row) => row.id)
  assert.equal(result.complete, true)
  assert.equal(result.rows.length, 2345)
})

test('notifications: unread first and newest first, read ones kept as history, shown a page at a time', () => {
  const list = [
    { id: 'a', isRead: true, occurredAt: '2026-11-30T10:00:00Z' },
    { id: 'b', isRead: false, occurredAt: '2026-11-01T10:00:00Z' },
    { id: 'c', occurredAt: '2026-11-29T10:00:00Z' },
    { id: 'd', isRead: true, occurredAt: '2026-11-02T10:00:00Z' },
    { id: 'e', isRead: false },
  ]
  assert.deepEqual(orderNotifications(list).map((item) => item.id), ['e', 'c', 'b', 'a', 'd'])
  assert.equal(unreadNotificationCount(list), 3)
  assert.equal(orderNotifications(list).length, list.length, 'read notifications are not removed')
  assert.ok(NOTIFICATION_PAGE_SIZE >= 20 && NOTIFICATION_PAGE_SIZE <= 50)
})

test('lead hooks page through every row in a stable order; notifications never write to leads', () => {
  for (const path of ['src/hooks/useLeads.ts', 'src/hooks/useAdminData.ts']) {
    const source = readFileSync(path, 'utf8')
    assert.match(source, /loadAllPages<(Lead|AdminLead), LeadCursor>/, path)
    assert.match(source, /\.order\('created_at', \{ ascending: false \}\)\s*\.order\('id', \{ ascending: false \}\)\s*\.limit\(ROW_PAGE_SIZE\)/, path)
    assert.doesNotMatch(source, /\.(insert|update|upsert|delete|rpc)\(/, path)
  }
  assert.match(readFileSync('src/hooks/useLeads.ts', 'utf8'), /\.eq\('dealer_id', dealerId\)/)
  const notifications = readFileSync('src/hooks/useAdminNotifications.ts', 'utf8')
  assert.doesNotMatch(notifications, /from\('leads'\)/)
  assert.match(notifications, /from\('notification_reads'\)[\s\S]*\.gt\('id', afterId\)[\s\S]*\.order\('id', \{ ascending: true \}\)\.limit\(ROW_PAGE_SIZE\)/)
  assert.ok(syntheticLeads.length > 0)
})
