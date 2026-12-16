import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261216000000_media_library.sql', import.meta.url), 'utf8')
const rollback = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261216000000_media_library_rollback.sql', import.meta.url), 'utf8')
const begin = migration.indexOf('-- MEDIA_LIBRARY_GUARD_BEGIN')
const end = migration.indexOf('-- MEDIA_LIBRARY_GUARD_END')
const guard = migration.slice(begin, end)

const dealer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const file = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const path = `${dealer}/library/${file}.png`
const url = `https://example.supabase.co/storage/v1/object/public/dealer-logos/${path}?v=4`

test('the proposed migration guards library deletes in the database and the rollback removes that guard', () => {
  assert.ok(begin > 0 && end > begin)
  assert.match(guard, /as restrictive/)
  assert.match(guard, /pg_advisory_xact_lock/)
  assert.match(guard, /cannot be deleted or replaced/)
  assert.match(guard, /cannot be moved or renamed/)
  assert.match(guard, /logo_secondary_generated_black_url/)
  assert.match(guard, /library_image_url/)
  assert.match(rollback, /drop trigger if exists media_library_guard_storage on storage.objects/)
  assert.match(rollback, /drop function if exists public.media_library_object_in_use\(text\)/)
  assert.match(migration, /logo\(-light\|-black\|-source\)\?/)
  assert.doesNotMatch(migration, /logo\(-secondary\)\?\(-light/)
})

function psqlBin(): string | null {
  for (const candidate of ['/usr/lib/postgresql/16/bin/psql', '/usr/lib/postgresql/17/bin/psql', 'psql']) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' })
      execFileSync(candidate.replace(/psql$/, 'initdb'), ['--version'], { stdio: 'ignore' })
      return candidate
    } catch { /* next */ }
  }
  return null
}

function initdbBin(psql: string): string {
  return psql.replace(/psql$/, 'initdb')
}

function pgCtlBin(psql: string): string {
  return psql.replace(/psql$/, 'pg_ctl')
}

test('a direct storage delete, overwrite, rename, and a racing save cannot remove an in-use library image', { skip: psqlBin() ? false : 'local Postgres is not installed' }, async () => {
  const psql = psqlBin()
  if (!psql) return
  const dir = '/tmp/media-library-guard-pg'
  const port = 5449
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  execFileSync(initdbBin(psql), ['-D', dir, '-U', 'guard', '--auth=trust', '--no-instructions'], { stdio: 'ignore' })
  const ctl = spawn(pgCtlBin(psql), ['-D', dir, '-o', `-p ${port} -k ${dir}`, '-w', 'start'], { stdio: 'ignore' })
  await new Promise<void>((resolve, reject) => {
    ctl.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`pg_ctl exited ${code}`)))
  })
  const run = (sql: string, database = 'guard') => execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' })
  const fileSql = (body: string) => {
    const script = `${dir}/script.sql`
    writeFileSync(script, body)
    return execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'guard', '-v', 'ON_ERROR_STOP=1', '-f', script], { encoding: 'utf8' })
  }
  try {
    execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'postgres', '-c', 'create database guard'], { encoding: 'utf8' })
    fileSql(`
      create schema storage;
      create table storage.objects (
        id uuid primary key default gen_random_uuid(),
        bucket_id text,
        name text
      );
      create role authenticated;
      create role anon;
      create role service_role;
      create table public.dealers (
        id uuid primary key,
        logo_url text, logo_source_url text, logo_light_url text, logo_black_url text,
        logo_generated_light_url text, logo_generated_black_url text,
        logo_secondary_url text, logo_secondary_source_url text, logo_secondary_light_url text, logo_secondary_black_url text,
        logo_secondary_generated_light_url text, logo_secondary_generated_black_url text
      );
      create table public.home_guard_settings (
        id uuid primary key default gen_random_uuid(),
        logo_url text, logo_source_url text, logo_light_url text, logo_black_url text,
        logo_generated_light_url text, logo_generated_black_url text
      );
      create table public.marketing_banner_templates (
        slot smallint primary key,
        library_image_url text
      );
      insert into public.dealers (id) values ('${dealer}');
      insert into public.home_guard_settings (id) values (gen_random_uuid());
      insert into storage.objects (bucket_id, name) values
        ('dealer-logos', '${path}'),
        ('dealer-logos', '${dealer}/library/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png'),
        ('dealer-logos', '${dealer}/logo.png');
    `)
    fileSql(guard)
    const inUse = () => {
      let failed = false
      try {
        run(`delete from storage.objects where name = '${path}'`)
      } catch (error) {
        failed = true
        assert.match(String(error), /in use/)
      }
      assert.equal(failed, true)
      assert.match(run(`select count(*) from storage.objects where name = '${path}'`), /1/)
    }
    run(`update public.dealers set logo_url = '${url}' where id = '${dealer}'`)
    inUse()
    let replaced = false
    try { run(`update storage.objects set name = name where name = '${path}'`) } catch (error) {
      replaced = true
      assert.match(String(error), /in use/)
    }
    assert.equal(replaced, true)
    let renamed = false
    try { run(`update storage.objects set name = '${dealer}/logo-moved.png' where name = '${path}'`) } catch (error) {
      renamed = true
      assert.match(String(error), /cannot be moved or renamed/)
    }
    assert.equal(renamed, true)
    run(`update public.dealers set logo_url = null where id = '${dealer}'`)
    run(`update public.marketing_banner_templates set library_image_url = '${url}' where false`)
    run(`insert into public.marketing_banner_templates (slot, library_image_url) values (2, '${url}')`)
    inUse()
    run(`delete from public.marketing_banner_templates where slot = 2`)
    run(`update public.home_guard_settings set logo_url = '${url}'`)
    inUse()
    run(`update public.home_guard_settings set logo_url = null`)
    run(`delete from storage.objects where name = '${path}'`)
    assert.match(run(`select count(*) from storage.objects where name = '${path}'`), /0/)
    let dangling = false
    try { run(`update public.dealers set logo_black_url = '${url}' where id = '${dealer}'`) } catch (error) {
      dangling = true
      assert.match(String(error), /no longer available/)
    }
    assert.equal(dangling, true)
    run(`delete from storage.objects where name = '${dealer}/logo.png'`)
    assert.match(run(`select count(*) from storage.objects where name = '${dealer}/logo.png'`), /0/)
    run(`insert into storage.objects (bucket_id, name) values ('dealer-logos', '${path}')`)
    run(`update public.dealers set logo_url = '${url}' where id = '${dealer}'`)
    fileSql(`
      alter table storage.objects enable row level security;
      create policy allow_library_writes on storage.objects for all to authenticated using (true) with check (true);
      grant usage on schema storage to authenticated;
      grant authenticated to guard;
      grant select, update, delete on storage.objects to authenticated;
      set role authenticated;
      delete from storage.objects where name = '${path}';
    `)
    assert.match(run(`select count(*) from storage.objects where name = '${path}'`), /1/, 'a permissive policy cannot delete an in-use library image')
    run(`update public.dealers set logo_url = null where id = '${dealer}'`)

    const unused = `${dealer}/library/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png`
    const hold = spawn(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'guard', '-v', 'ON_ERROR_STOP=1', '-c', `begin; update public.dealers set logo_light_url = 'https://example.supabase.co/storage/v1/object/public/dealer-logos/${unused}' where id = '${dealer}'; select pg_sleep(2); commit;`])
    await new Promise((resolve) => setTimeout(resolve, 400))
    let racedFailed = false
    const started = Date.now()
    try {
      execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'guard', '-v', 'ON_ERROR_STOP=1', '-c', `delete from storage.objects where name = '${unused}'`], { encoding: 'utf8' })
    } catch (error) {
      racedFailed = true
      assert.match(String(error), /in use/)
    }
    assert.equal(racedFailed, true)
    assert.ok(Date.now() - started >= 1000, 'the delete waited for the in-progress save')
    await new Promise<void>((resolve) => hold.on('exit', () => resolve()))
    assert.match(run(`select count(*) from storage.objects where name = '${unused}'`), /1/)
  } finally {
    try { execFileSync(pgCtlBin(psql), ['-D', dir, '-w', 'stop'], { stdio: 'ignore' }) } catch { /* already stopped */ }
  }
})
