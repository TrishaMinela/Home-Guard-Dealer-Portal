import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { CONTACT_CONSENT_WORDING, readQuoteContactConsent } from '../src/utils/quoteContactConsent.ts'

const WORDING = CONTACT_CONSENT_WORDING
const RECORDED_AT = '2026-12-16T20:40:00.000Z'
const EUROTECH = 'f465dcd5-018b-4f48-a814-aa6072893144'

function stored(accepted: boolean) {
  return {
    schemaVersion: 1,
    configuration: { finish: { id: 'paint-white', finishType: 'paint' } },
    contactConsent: { accepted, wording: WORDING, recordedAt: RECORDED_AT },
  }
}

test('Door Builder contactConsent shape reads back as checked, unchecked, or not captured', () => {
  const checked = readQuoteContactConsent(stored(true))
  assert.equal(checked.status, 'Checked')
  assert.equal(checked.wording, WORDING)
  assert.equal(checked.recordedAt, RECORDED_AT)
  const unchecked = readQuoteContactConsent(stored(false))
  assert.equal(unchecked.status, 'Unchecked')
  assert.equal(unchecked.wording, WORDING)
  assert.equal(readQuoteContactConsent({ schemaVersion: 1, configuration: { doorStyle: 'Oak' } }).status, 'Not captured')
  assert.equal(readQuoteContactConsent({ doorStyle: 'Oak', finish: { name: 'White' } }).status, 'Not captured')
  assert.equal(readQuoteContactConsent({ schemaVersion: 1, configuration: { doorStyle: 'Oak' }, contactConsent: null }).status, 'Not captured')
  assert.equal(readQuoteContactConsent(null).status, 'Not captured')
  assert.equal(readQuoteContactConsent(undefined).status, 'Not captured')
  for (const malformed of [
    { contactConsent: null },
    { contactConsent: 'yes' },
    { contactConsent: { accepted: 'yes', wording: WORDING, recordedAt: RECORDED_AT } },
    { contactConsent: { accepted: true, wording: WORDING } },
    { contactConsent: { accepted: true, wording: '', recordedAt: RECORDED_AT } },
    { contactConsent: { accepted: false, wording: WORDING, recordedAt: 'not-a-date' } },
    { contactConsent: [] },
  ]) {
    const result = readQuoteContactConsent(malformed)
    assert.equal(result.status, 'Not captured')
    assert.equal(result.wording, null)
    assert.equal(result.recordedAt, null)
  }
})

test('a disposable database round-trips the Door Builder JSON and the Portal reads it back', () => {
  const psql = (database: string, sql: string) => execFileSync('sudo', ['-u', 'postgres', 'psql', '-d', database, '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql], { encoding: 'utf8' })
  const name = 'quote_consent_roundtrip'
  psql('postgres', `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}' and pid <> pg_backend_pid()`)
  psql('postgres', `drop database if exists ${name}`)
  execFileSync('sudo', ['-u', 'postgres', 'createdb', name])
  try {
    const checked = JSON.stringify(stored(true)).replaceAll("'", "''")
    const unchecked = JSON.stringify(stored(false)).replaceAll("'", "''")
    const older = JSON.stringify({ schemaVersion: 1, configuration: { doorStyle: 'Oak' } }).replaceAll("'", "''")
    const unwrapped = JSON.stringify({ doorStyle: 'Oak', finish: { name: 'White' } }).replaceAll("'", "''")
    const malformed = JSON.stringify({ contactConsent: { accepted: 1, wording: WORDING, recordedAt: RECORDED_AT } }).replaceAll("'", "''")
    psql(name, `
      create table public.leads (id text primary key, dealer_id uuid, door_configuration jsonb);
      insert into public.leads values
        ('checked', '${EUROTECH}', '${checked}'::jsonb),
        ('unchecked', '${EUROTECH}', '${unchecked}'::jsonb),
        ('older', '${EUROTECH}', '${older}'::jsonb),
        ('unwrapped', '${EUROTECH}', '${unwrapped}'::jsonb),
        ('empty', '${EUROTECH}', null),
        ('malformed', '${EUROTECH}', '${malformed}'::jsonb);
    `)
    const rows = psql(name, `select id || '|' || coalesce(door_configuration::text, 'null') from public.leads order by id`).trim().split('\n')
    const byId = Object.fromEntries(rows.map(line => {
      const splitAt = line.indexOf('|')
      const id = line.slice(0, splitAt)
      const json = line.slice(splitAt + 1)
      return [id, json === 'null' ? null : JSON.parse(json)]
    }))
    assert.equal(readQuoteContactConsent(byId.checked).status, 'Checked')
    assert.equal(readQuoteContactConsent(byId.checked).wording, WORDING)
    assert.equal(readQuoteContactConsent(byId.checked).recordedAt, RECORDED_AT)
    assert.equal(readQuoteContactConsent(byId.unchecked).status, 'Unchecked')
    assert.equal(readQuoteContactConsent(byId.older).status, 'Not captured')
    assert.equal(readQuoteContactConsent(byId.unwrapped).status, 'Not captured')
    assert.equal(Object.hasOwn(byId.older, 'contactConsent'), false)
    assert.equal(Object.hasOwn(byId.unwrapped, 'contactConsent'), false)
    assert.equal(readQuoteContactConsent(byId.empty).status, 'Not captured')
    assert.equal(readQuoteContactConsent(byId.malformed).status, 'Not captured')
    assert.equal(readQuoteContactConsent(byId.malformed).wording, null)
  } finally {
    psql('postgres', `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}' and pid <> pg_backend_pid()`)
    psql('postgres', `drop database if exists ${name}`)
  }
})
