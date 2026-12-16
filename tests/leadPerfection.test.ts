import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EUROTECH, EUROTECH_SRS_ID, eurotechLpAttribution, lpSettings } from '../api/_lib/leadPerfection.ts'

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
  assert.equal((await run({ action: 'save', srs_id: 1 })).status, 400)
  assert.equal((await run({ action: 'save', srs_id: EUROTECH_SRS_ID, utm_content: 'x'.repeat(1001) })).status, 400)
  assert.equal((await run({ action: 'enable' })).status, 400)
  assert.equal(writes.length, 0)
  assert.equal((await run({ action: 'save', srs_id: EUROTECH_SRS_ID })).status, 200)
  assert.equal((writes[0] as { enabled: boolean; srs_id: number }).enabled, false)
  assert.equal((writes[0] as { srs_id: number }).srs_id, 710)
  assert.equal((await run({ action: 'enable', revision: 'mock', confirm: 'ENABLE EUROTECH LP' })).status, 200)
  assert.equal((writes[1] as { enabled: boolean }).enabled, true)
  assert.equal((await run({ action: 'disable' })).status, 200)
  assert.equal((writes[2] as { enabled: boolean }).enabled, false)
})
test('Euro-Tech source id is 710 and UTM values are stored only when supplied', async () => {
  const cases: { body: Parameters<typeof lpSettings>[3]; content: string | null; term: string | null }[] = [
    { body: { action: 'save' }, content: null, term: null },
    { body: { action: 'save', utm_source: 'ignored' } as Parameters<typeof lpSettings>[3], content: null, term: null },
    { body: { action: 'save', utm_content: '  spring-ad  ', utm_term: '   ' }, content: 'spring-ad', term: null },
    { body: { action: 'save', utm_content: 'ad-a', utm_term: 'storm door' }, content: 'ad-a', term: 'storm door' },
  ]
  for (const item of cases) {
    const db = fixture()
    const result = await lpSettings(db.admin, 'mock', EUROTECH, item.body, actor)
    assert.equal(result.status, 200)
    const saved = db.writes[0] as { srs_id: number; utm_content: string | null; utm_term: string | null; enabled: boolean }
    assert.equal(saved.srs_id, 710)
    assert.equal(saved.enabled, false)
    assert.equal(saved.utm_content, item.content)
    assert.equal(saved.utm_term, item.term)
  }
  const other = fixture()
  assert.equal((await lpSettings(other.admin, 'mock', 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', { action: 'save', srs_id: 710, utm_content: 'ad-a', utm_term: 'storm door' }, actor)).status, 403)
  assert.equal(other.writes.length, 0)
})
test('LP attribution keeps real tracking, omits the rest, and ignores other dealers', () => {
  assert.equal(EUROTECH_SRS_ID, 710)
  const none = eurotechLpAttribution(EUROTECH, {})
  assert.deepEqual(none, { srs_id: 710 })
  assert.equal(JSON.stringify(none).includes('utm_'), false)
  assert.equal(JSON.stringify(none).includes('Consent'), false)
  assert.equal(JSON.stringify(none).includes('OptIn'), false)

  const some = eurotechLpAttribution(EUROTECH, { utm_source: ' google ', utm_medium: '', utm_campaign: null, utm_term: '   ' })
  assert.deepEqual(some, { srs_id: 710, utm_source: 'google' })

  const all = eurotechLpAttribution(EUROTECH, {
    utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring', utm_content: 'ad-a', utm_term: 'storm door',
  })
  assert.deepEqual(all, {
    srs_id: 710, utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring', utm_content: 'ad-a', utm_term: 'storm door',
  })

  const declined = eurotechLpAttribution(EUROTECH, { utm_source: 'newsletter' }, {
    hasConsent: false, emailOptIn: false, callOptIn: false, textOptIn: false, emailOptInDate: '2026-12-16',
  })
  assert.deepEqual(declined, { srs_id: 710, utm_source: 'newsletter' })

  const explicit = eurotechLpAttribution(EUROTECH, { utm_content: 'ad-a' }, {
    emailOptIn: true, emailOptInDate: ' 2026-12-16 ', callOptIn: false,
  })
  assert.deepEqual(explicit, { srs_id: 710, utm_content: 'ad-a', EmailOptIn: true, EmailOptInDate: '2026-12-16' })
  assert.equal('HasConsent' in (explicit ?? {}), false)
  assert.equal('CallOptIn' in (explicit ?? {}), false)
  assert.throws(() => eurotechLpAttribution(EUROTECH, { utm_campaign: 'x'.repeat(1001) }))

  const prairie = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
  assert.equal(eurotechLpAttribution(prairie, { utm_source: 'google', utm_content: 'ad-a' }, { hasConsent: true, emailOptIn: true }), null)
})
test('proposed Euro-Tech SQL pins source 710, allows empty tracking, and keeps one claim per submission', () => {
  const sql = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_eurotech_lp.sql', import.meta.url), 'utf8')
  const harness = readFileSync(new URL('./sql/eurotechLpHarness.sql', import.meta.url), 'utf8')
  const screen = readFileSync(new URL('../src/components/LeadPerfection.tsx', import.meta.url), 'utf8')
  assert.match(sql, /srs_id integer not null default 710 check \(srs_id = 710\)/)
  assert.match(sql, /utm_content text check \(utm_content is null or/)
  assert.match(sql, /utm_term text check \(utm_term is null or/)
  assert.match(sql, /submission_id uuid primary key/)
  assert.doesNotMatch(sql, /insert into public\.lp_settings/i)
  assert.match(harness, /unique_violation/)
  assert.match(harness, /srs_id = 710/)
  assert.match(screen, /const EUROTECH_SRS_ID = 710/)
  assert.doesNotMatch(screen, /name="utm_content"|name="utm_term"/)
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
