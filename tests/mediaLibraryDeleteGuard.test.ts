import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import test from 'node:test'

const forward = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261216190000_media_library_delete_in_use.sql', import.meta.url), 'utf8')
const rollback = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261216190000_media_library_delete_in_use_rollback.sql', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../supabase/proposed/NOT_APPLIED_20261216000000_media_library.sql', import.meta.url), 'utf8')
const guard = migration.slice(migration.indexOf('-- MEDIA_LIBRARY_GUARD_BEGIN'), migration.indexOf('-- MEDIA_LIBRARY_GUARD_END'))

const dealerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const dealerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const superUser = '11111111-1111-4111-8111-111111111111'
const adminA = '22222222-2222-4222-8222-222222222222'
const adminB = '33333333-3333-4333-8333-333333333333'
const memberA = '44444444-4444-4444-8444-444444444444'

test('the delete hotfix adapts the live guard and the rollback restores it', () => {
  assert.match(forward, /prepare_media_library_delete/)
  assert.match(forward, /finish_media_library_delete/)
  assert.match(forward, /storage_pending/)
  assert.match(forward, /media_library_delete_nonce_active/)
  assert.match(forward, /in use and cannot be deleted until every placement is cleared/)
  assert.match(forward, /cannot be moved or renamed/)
  assert.doesNotMatch(forward, /drop table if exists public\.media_assets/i)
  assert.doesNotMatch(forward, /drop trigger if exists media_library_guard_storage/)
  assert.match(rollback, /cannot be deleted or replaced/)
  assert.match(rollback, /drop function if exists public\.prepare_media_library_delete\(uuid\)/)
  assert.match(rollback, /drop column if exists status/)
  assert.doesNotMatch(rollback, /drop table if exists public\.media_assets/i)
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

test('library deletes clear only image references, refuse the wrong person, and survive a storage or database failure', { skip: psqlBin() ? false : 'local Postgres is not installed' }, async () => {
  const psql = psqlBin()
  if (!psql) return
  const dir = '/tmp/media-library-delete-pg'
  const port = 5451
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  execFileSync(psql.replace(/psql$/, 'initdb'), ['-D', dir, '-U', 'guard', '--auth=trust', '--no-instructions'], { stdio: 'ignore' })
  const ctl = spawn(psql.replace(/psql$/, 'pg_ctl'), ['-D', dir, '-o', `-p ${port} -k ${dir}`, '-w', 'start'], { stdio: 'ignore' })
  await new Promise<void>((resolve, reject) => {
    ctl.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`pg_ctl exited ${code}`)))
  })
  const run = (sql: string, database = 'guard') => execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', database, '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' })
  const fileSql = (body: string) => {
    const script = `${dir}/script.sql`
    writeFileSync(script, body)
    return execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'guard', '-v', 'ON_ERROR_STOP=1', '-f', script], { encoding: 'utf8' })
  }
  const fail = (sql: string) => {
    try {
      run(sql)
      return ''
    } catch (error) {
      return String(error)
    }
  }
  const host = 'https://example.supabase.co/storage/v1/object/public/dealer-logos'
  const url = (path: string) => `${host}/${path}?v=4`
  const pathFor = (folder: string, id: string) => `${folder}/library/${id}.png`
  try {
    execFileSync(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'postgres', '-c', 'create database guard'], { encoding: 'utf8' })
    fileSql(`
      create schema storage;
      create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
      create schema auth;
      create or replace function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claims', true)::json->>'sub', '')::uuid
      $$;
      create role authenticated;
      create role anon;
      create role service_role;
      create table public.dealers (
        id uuid primary key,
        company_name text,
        is_active boolean not null default true,
        primary_color text,
        logo_placement text,
        logo_header_width integer,
        logo_header_choice text,
        door_builder_appearance jsonb,
        logo_website_url text,
        updated_at timestamptz,
        logo_url text, logo_source_url text, logo_light_url text, logo_black_url text,
        logo_generated_light_url text, logo_generated_light_usable boolean,
        logo_generated_black_url text, logo_generated_black_usable boolean,
        logo_secondary_url text, logo_secondary_source_url text, logo_secondary_light_url text, logo_secondary_black_url text,
        logo_secondary_generated_light_url text, logo_secondary_generated_light_usable boolean,
        logo_secondary_generated_black_url text, logo_secondary_generated_black_usable boolean
      );
      create table public.home_guard_settings (
        id uuid primary key default gen_random_uuid(),
        primary_color text,
        door_builder_appearance jsonb,
        updated_at timestamptz,
        logo_url text, logo_source_url text, logo_light_url text, logo_black_url text,
        logo_generated_light_url text, logo_generated_light_usable boolean,
        logo_generated_black_url text, logo_generated_black_usable boolean
      );
      create table public.marketing_banner_templates (
        slot smallint primary key,
        headline text not null,
        image_path text,
        placement jsonb,
        library_image_url text
      );
      create table public.media_assets (
        id uuid primary key,
        bucket text not null,
        object_path text not null,
        owner_kind text not null,
        dealer_id uuid,
        display_name text not null
      );
      create table public.home_guard_admins (user_id uuid);
      create table public.billing_access_managers (user_id uuid);
      create table public.dealer_users (user_id uuid, dealer_id uuid, role text);
      insert into public.dealers (id, company_name, primary_color) values
        ('${dealerA}', 'Northwind Doors', '#112233'),
        ('${dealerB}', 'Harbor Homes', '#445566');
      insert into public.home_guard_settings (primary_color, door_builder_appearance) values ('#05040b', '{"footerBackground":"#05040b"}'::jsonb);
      insert into public.home_guard_admins values ('${superUser}');
      insert into public.billing_access_managers values ('${superUser}');
      insert into public.dealer_users values
        ('${adminA}', '${dealerA}', 'dealer_admin'),
        ('${adminB}', '${dealerB}', 'dealer_admin'),
        ('${memberA}', '${dealerA}', 'dealer_member');
      create or replace function public.is_home_guard_admin() returns boolean language sql stable as $$
        select exists (select 1 from public.home_guard_admins where user_id = auth.uid())
      $$;
      create or replace function public.is_billing_access_manager() returns boolean language sql stable as $$
        select exists (select 1 from public.billing_access_managers where user_id = auth.uid())
      $$;
      create or replace function public.is_active_dealer_admin(p_dealer_id uuid) returns boolean language sql stable as $$
        select exists (select 1 from public.dealer_users u join public.dealers d on d.id = u.dealer_id where u.user_id = auth.uid() and u.dealer_id = p_dealer_id and u.role = 'dealer_admin' and d.is_active)
      $$;
      create or replace function public.is_active_dealer_member(p_dealer_id uuid) returns boolean language sql stable as $$
        select exists (select 1 from public.dealer_users u join public.dealers d on d.id = u.dealer_id where u.user_id = auth.uid() and u.dealer_id = p_dealer_id and d.is_active)
      $$;
    `)
    fileSql(guard)
    fileSql(forward)

    const add = (id: string, folder: string, owner: 'dealer' | 'hgi', dealer: string | null) => {
      const path = pathFor(folder, id)
      run(`insert into storage.objects (bucket_id, name) values ('dealer-logos', '${path}')`)
      run(`insert into public.media_assets (id, bucket, object_path, owner_kind, dealer_id, display_name) values ('${id}', 'dealer-logos', '${path}', '${owner}', ${dealer ? `'${dealer}'` : 'null'}, 'Image ${id.slice(0, 8)}')`)
      return path
    }
    const asUser = (user: string, sql: string) => `select set_config('request.jwt.claims', '{"sub":"${user}"}', false); ${sql}`
    const prepare = (user: string, id: string) => run(asUser(user, `select public.prepare_media_library_delete('${id}'::uuid)`))
    const places = (user: string, id: string) => {
      const output = prepare(user, id)
      assert.match(output, /storage_pending/)
      return output
    }

    const unused = '10000000-0000-4000-8000-000000000001'
    const unusedPath = add(unused, dealerA, 'dealer', dealerA)
    places(adminA, unused)
    assert.match(run(`select status from public.media_assets where id = '${unused}'`), /storage_pending/)
    assert.match(fail(asUser(adminA, `select public.finish_media_library_delete('${unused}'::uuid)`)), /still there/)
    assert.match(run(`select count(*) from storage.objects where name = '${unusedPath}'`), /\n1\n/, 'a database commit without storage removal keeps the file and no broken reference')
    run(`delete from storage.objects where name = '${unusedPath}'`)
    run(asUser(adminA, `select public.finish_media_library_delete('${unused}'::uuid)`))
    assert.match(run(`select count(*) from public.media_assets where id = '${unused}'`), /0/)

    const logo1 = '10000000-0000-4000-8000-000000000002'
    const logo1Path = add(logo1, dealerA, 'dealer', dealerA)
    run(`update public.dealers set logo_url = '${url(logo1Path)}', logo_light_url = '${host}/${dealerA}/logo-light.png', logo_placement = 'header', logo_header_width = 240, logo_header_choice = 'primary', primary_color = '#112233' where id = '${dealerA}'`)
    assert.match(fail(`delete from storage.objects where name = '${logo1Path}'`), /in use/)
    assert.match(places(adminA, logo1), /Logo 1 \(header and hero\)/)
    const logoRow = run(`select logo_url is null, logo_light_url, logo_placement, logo_header_width, logo_header_choice, primary_color from public.dealers where id = '${dealerA}'`)
    assert.match(logoRow, /t\|https:\/\/example\.supabase\.co\/storage\/v1\/object\/public\/dealer-logos\/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\/logo-light\.png\|header\|240\|primary\|#112233/)
    assert.doesNotMatch(run(`select coalesce(logo_url, '') from public.dealers where id = '${dealerA}'`), /library/)

    const logo2 = '10000000-0000-4000-8000-000000000003'
    const logo2Path = add(logo2, dealerA, 'dealer', dealerA)
    run(`update public.dealers set logo_secondary_url = '${url(logo2Path)}', logo_secondary_generated_light_url = '${url(logo2Path)}', logo_secondary_generated_light_usable = true where id = '${dealerA}'`)
    places(superUser, logo2)
    const second = run(`select logo_secondary_url is null, logo_secondary_generated_light_url is null, logo_secondary_generated_light_usable is null, primary_color from public.dealers where id = '${dealerA}'`)
    assert.match(second, /t\|t\|t\|#112233/)

    const hgi = '10000000-0000-4000-8000-000000000004'
    const hgiPath = add(hgi, 'main-hgi', 'hgi', null)
    run(`update public.home_guard_settings set logo_url = '${url(hgiPath)}', primary_color = '#05040b'`)
    assert.match(fail(asUser(adminA, `select public.prepare_media_library_delete('${hgi}'::uuid)`)), /Super Admin/)
    assert.match(run(`select logo_url from public.home_guard_settings`), new RegExp(hgi))
    places(superUser, hgi)
    assert.match(run(`select logo_url is null, primary_color, door_builder_appearance::text from public.home_guard_settings`), /t\|#05040b\|.*"footerBackground": "#05040b"/)

    const banners = '10000000-0000-4000-8000-000000000005'
    const bannerPath = add(banners, dealerA, 'dealer', dealerA)
    run(`insert into public.marketing_banner_templates (slot, headline, image_path, placement, library_image_url) values
      (3, 'A New Look Starts at Your Door', null, '{"x":1}'::jsonb, '${url(bannerPath)}'),
      (4, 'See Your Vision Come to Life', '4/template.png', '{"x":2}'::jsonb, '${url(bannerPath)}')`)
    assert.match(fail(asUser(adminA, `select public.prepare_media_library_delete('${banners}'::uuid)`)), /Super Admin/)
    assert.match(run(`select count(*) from public.marketing_banner_templates where library_image_url like '%${banners}%'`), /2/, 'a dealer admin refusal changes nothing')
    places(superUser, banners)
    const bannerRows = run(`select slot, headline, image_path, placement::text, library_image_url is null from public.marketing_banner_templates where slot in (3, 4) order by slot`)
    assert.match(bannerRows, /A New Look Starts at Your Door/)
    assert.match(bannerRows, /See Your Vision Come to Life/)
    assert.match(bannerRows, /4\/template\.png/)
    assert.match(bannerRows, /\{"x": 1\}/)
    assert.doesNotMatch(bannerRows, /library\//)

    const several = '10000000-0000-4000-8000-000000000006'
    const severalPath = add(several, dealerA, 'dealer', dealerA)
    run(`update public.dealers set logo_url = '${url(severalPath)}', logo_secondary_url = '${url(severalPath)}' where id = '${dealerA}'`)
    run(`update public.home_guard_settings set logo_url = '${url(severalPath)}'`)
    run(`insert into public.marketing_banner_templates (slot, headline, placement, library_image_url) values (6, 'Your Home. Your Style. Your Door.', '{"x":6}'::jsonb, '${url(severalPath)}'), (7, 'A New Look Starts at Your Door', '{"x":7}'::jsonb, '${url(severalPath)}')`)
    const cleared = places(superUser, several)
    assert.match(cleared, /Logo 1/)
    assert.match(cleared, /Logo 2/)
    assert.match(cleared, /Main HGI Branding Studio/)
    assert.match(cleared, /Banner 6/)
    assert.match(cleared, /Banner 7/)
    assert.match(run(`select count(*) from public.dealers where logo_url like '%${several}%' or logo_secondary_url like '%${several}%'`), /0/)
    assert.match(run(`select count(*) from public.home_guard_settings where logo_url like '%${several}%'`), /0/)
    assert.match(run(`select count(*) from public.marketing_banner_templates where library_image_url like '%${several}%'`), /0/)
    assert.match(run(`select headline from public.marketing_banner_templates where slot = 6`), /Your Home/)
    assert.match(run(`select primary_color from public.dealers where id = '${dealerA}'`), /#112233/)

    const shared = '10000000-0000-4000-8000-000000000007'
    const sharedPath = add(shared, dealerA, 'dealer', dealerA)
    run(`update public.dealers set logo_url = '${url(sharedPath)}' where id = '${dealerB}'`)
    assert.match(fail(asUser(adminA, `select public.prepare_media_library_delete('${shared}'::uuid)`)), /Super Admin/)
    assert.match(run(`select logo_url from public.dealers where id = '${dealerB}'`), new RegExp(shared))
    assert.match(fail(asUser(adminB, `select public.prepare_media_library_delete('${shared}'::uuid)`)), /dealership/)
    assert.match(fail(asUser(memberA, `select public.prepare_media_library_delete('${logo1}'::uuid)`)), /Dealer Members/)
    places(superUser, shared)
    assert.match(run(`select logo_url is null, company_name, primary_color from public.dealers where id = '${dealerB}'`), /t\|Harbor Homes\|#445566/)

    const unsafe = '10000000-0000-4000-8000-000000000008'
    const unsafePath = add(unsafe, dealerA, 'dealer', dealerA)
    run(`update public.dealers set door_builder_appearance = '{"note":"${unsafePath}"}'::jsonb, logo_url = '${url(unsafePath)}', primary_color = '#112233' where id = '${dealerA}'`)
    assert.match(fail(asUser(superUser, `select public.prepare_media_library_delete('${unsafe}'::uuid)`)), /cannot change safely/)
    assert.match(run(`select logo_url, primary_color, status from public.dealers d join public.media_assets a on a.id = '${unsafe}' where d.id = '${dealerA}'`), new RegExp(`${unsafePath}.*#112233.*active`.replace(/\//g, '\\/')))

    const assign = '10000000-0000-4000-8000-000000000009'
    const assignPath = add(assign, dealerA, 'dealer', dealerA)
    places(superUser, assign)
    assert.match(fail(`update public.dealers set logo_black_url = '${url(assignPath)}' where id = '${dealerA}'`), /being deleted|no longer available/)
    assert.match(run(`select logo_black_url is null from public.dealers where id = '${dealerA}'`), /t/)

    const race = '10000000-0000-4000-8000-00000000000a'
    const racePath = add(race, dealerA, 'dealer', dealerA)
    const hold = spawn(psql, ['-h', dir, '-p', String(port), '-U', 'guard', '-d', 'guard', '-v', 'ON_ERROR_STOP=1', '-c', `begin; update public.dealers set logo_source_url = '${url(racePath)}' where id = '${dealerA}'; select pg_sleep(2); commit;`])
    await new Promise((resolve) => setTimeout(resolve, 400))
    const started = Date.now()
    const raced = run(asUser(superUser, `select public.prepare_media_library_delete('${race}'::uuid)`))
    assert.ok(Date.now() - started >= 1000, 'the delete waited for the in-progress assignment')
    assert.match(raced, /Logo 1 original file/)
    await new Promise<void>((resolve) => hold.on('exit', () => resolve()))
    assert.match(run(`select logo_source_url is null, status from public.dealers d join public.media_assets a on a.id = '${race}' where d.id = '${dealerA}'`), /t\|storage_pending/)
    assert.match(run(`select count(*) from storage.objects where name = '${racePath}'`), /1/)

    run(`grant usage on schema public to authenticated; grant select, update on public.media_assets to authenticated; alter table public.media_assets enable row level security; create policy media_test_read on public.media_assets for select to authenticated using (true); create policy media_test_update on public.media_assets for update to authenticated using (true) with check (true);`)
    const bypass = fail(`select set_config('request.jwt.claims', '{"sub":"${superUser}"}', false); select set_config('hgi.media_library_nonce', '${unused}', false); set role authenticated; update public.media_assets set status = 'active' where id = '${race}';`)
    assert.match(bypass, /status can only be changed/)
    run(`reset role`)
    assert.match(run(`select status from public.media_assets where id = '${race}'`), /storage_pending/)

    const restored = '10000000-0000-4000-8000-00000000000b'
    const restoredPath = add(restored, dealerA, 'dealer', dealerA)
    run(`update public.dealers set logo_url = '${url(restoredPath)}' where id = '${dealerA}'`)
    fileSql(rollback)
    assert.match(fail(`delete from storage.objects where name = '${restoredPath}'`), /cannot be deleted or replaced/)
    assert.match(run(`select count(*) from storage.objects where name = '${restoredPath}'`), /1/)
    assert.match(fail(`select public.prepare_media_library_delete('${restored}'::uuid)`), /prepare_media_library_delete/)
    assert.match(run(`select logo_url from public.dealers where id = '${dealerA}'`), new RegExp(restored))
  } finally {
    try { execFileSync(psql.replace(/psql$/, 'pg_ctl'), ['-D', dir, '-w', 'stop'], { stdio: 'ignore' }) } catch { /* already stopped */ }
  }
})
