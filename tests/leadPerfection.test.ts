import test from 'node:test'
import assert from 'node:assert/strict'
import { EUROTECH, lpSettings } from '../api/_lib/leadPerfection.ts'

const actor = async () => ({ authorized: true as const, userId: 'synthetic' })
function fixture(missing = '') {
  const writes: object[] = []
  const admin = { from(table: string) {
    const query = {
      eq() { return query }, select() { return query }, order() { return query },
      range() { return { data: Array.from({ length: 26 }, () => ({ status: 'missing' })) } },
      maybeSingle() { return { data: table === missing ? null : {} } },
      single() { return { data: {} } },
      upsert(value: object) { writes.push(value); return {} },
      update(value: object) { writes.push(value); return query },
    }
    return query
  } } as unknown as Parameters<typeof lpSettings>[0]
  return { admin, writes }
}
test('LP requires HGI and access-manager memberships, correct dealer and active record', async () => {
  const { admin } = fixture()
  assert.equal((await lpSettings(admin, undefined, EUROTECH, { action: 'read' })).status, 401)
  assert.equal((await lpSettings(admin, 'mock', 'psw', { action: 'read' }, actor)).status, 403)
  for (const missing of ['billing_access_managers', 'dealers']) {
    const db = fixture(missing)
    assert.equal((await lpSettings(db.admin, 'mock', EUROTECH, { action: 'disable' }, actor)).status, 403)
    assert.equal(db.writes.length, 0)
  }
})
test('LP settings fail closed and enabling is separate', async () => {
  const { admin, writes } = fixture()
  const run = (body: Parameters<typeof lpSettings>[3]) => lpSettings(admin, 'mock', EUROTECH, body, actor)
  const save = { action: 'save', utm_content: 'mock', utm_term: 'fixture' }
  assert.equal((await run(save)).status, 400)
  assert.equal((await run({ ...save, srs_id: 1, utm_term: '' })).status, 400)
  assert.equal((await run({ action: 'enable' })).status, 400)
  assert.equal(writes.length, 0)
  assert.equal((await run({ ...save, srs_id: 1 })).status, 200)
  assert.equal((writes[0] as { enabled: boolean }).enabled, false)
  assert.equal((await run({ action: 'enable', revision: 'mock', confirm: 'ENABLE EUROTECH LP' })).status, 200)
  assert.equal((writes[1] as { enabled: boolean }).enabled, true)
  assert.equal((await run({ action: 'disable' })).status, 200)
  assert.equal((writes[2] as { enabled: boolean }).enabled, false)
})
test('Super Admin without a billing admin row can read history, other roles cannot', async () => {
  const history = { action: 'history', page: 0, filter: 'missing' }
  const db = fixture('billing_internal_admins')
  const result = await lpSettings(db.admin, 'mock', EUROTECH, history, actor)
  assert.equal(result.status, 200)
  assert.equal(result.rows?.length, 25)
  assert.equal(result.more, true)
  assert.equal(db.writes.length, 0)
  assert.equal((await lpSettings(db.admin, 'mock', EUROTECH, { action: 'read' }, actor)).status, 200)
  assert.equal((await lpSettings(fixture('billing_access_managers').admin, 'mock', EUROTECH, history, actor)).status, 403)
  assert.equal((await lpSettings(db.admin, 'mock', EUROTECH, { ...history, page: -1 }, actor)).status, 400)
})
