-- Proof for NOT_APPLIED_20261204160000_main_hgi_door_builder_branding.sql (runs after fixture + forward file).
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
end $$;
create or replace function pg_temp.expect_error(p_sql text, p_state text, p_name text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate <> p_state then raise exception '% expected % got % (%)', p_name, p_state, sqlstate, sqlerrm; end if;
    insert into public.test_results values (p_name);
    return;
  end;
  raise exception '% expected error % but the statement succeeded', p_name, p_state;
end $$;
grant execute on function pg_temp.expect_error(text, text, text), pg_temp.as_user(text) to anon, authenticated;

-- Super Admin saves colors, accent, placement, size and a main-hgi logo through the one write path.
set role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
select (public.update_main_hgi_branding('{"primary_color":"#ce0e2d","door_builder_appearance":{"headerBackground":"#111827","footerBackground":"#222222","bodyText":"#05040b","headingText":"#05040b","accentColor":"#1b7f3a"},"logo_placement":"hero","logo_hero_choice":"primary","logo_header_choice":"none","logo_hero_width":240,"logo_display":"single","logo_url":"https://abcd.supabase.co/storage/v1/object/public/dealer-logos/main-hgi/logo.png?v=17"}'::jsonb)).id is not null as saved \gset
insert into public.test_results values ('super admin saves through update_main_hgi_branding');
select count(*) = 1 as ok from public.home_guard_settings where primary_color = '#ce0e2d' and logo_placement = 'hero' and logo_hero_width = 240
  and door_builder_appearance ->> 'accentColor' = '#1b7f3a' and logo_url like '%/main-hgi/logo.png?v=17' \gset
\if :ok
insert into public.test_results values ('saved values persist');
\else
select 1/0;
\endif
-- Match Button Color: removing the accent key keeps the other colors.
select (public.update_main_hgi_branding('{"door_builder_appearance":{"headerBackground":"#111827","footerBackground":"#222222"}}'::jsonb)).door_builder_appearance ? 'accentColor' as still_has_accent \gset
\if :still_has_accent
select 1/0;
\else
insert into public.test_results values ('accent can return to Match Button Color');
\endif
-- Discard-equivalent: clearing appearance to {} stores null.
select (public.update_main_hgi_branding('{"door_builder_appearance":{}}'::jsonb)).door_builder_appearance is null as cleared \gset
\if :cleared
insert into public.test_results values ('empty appearance stores null (default look)');
\else
select 1/0;
\endif
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"logo_url":"https://abcd.supabase.co/storage/v1/object/public/dealer-logos/9f2c6160-4f8a-4709-b851-811d9bd726d0/logo.png"}')$q$, '23514', 'a dealer logo file is refused');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"logo_url":"https://evil.example.com/main-hgi/logo.png"}')$q$, '23514', 'an outside logo url is refused');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"primary_color":"red"}')$q$, '23514', 'a non-HEX button color is refused');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"door_builder_appearance":{"headerBackground":"url(x)"}}')$q$, '23514', 'an invalid appearance value is refused');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"logo_placement":"both"}')$q$, '23514', 'only Header or Hero placement');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"logo_hero_choice":"both"}')$q$, '23514', 'no Logo 2 choice on the main site');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"logo_display":"dual"}')$q$, '22023', 'no dual logo display');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"company_name":"x"}')$q$, '22023', 'non-branding keys are refused by the rpc');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"logo_hero_width":9000}')$q$, '23514', 'widths stay 16-720');
-- Super Admin can still save Company Information directly (column grant + unchanged RLS policy).
update public.home_guard_settings set city = 'Grabill', updated_at = now();
insert into public.test_results values ('company information still saves directly');
select pg_temp.expect_error($q$update public.home_guard_settings set primary_color = '#000000'$q$, '42501', 'no direct write to a branding column, even for a Super Admin');

-- Billing Admin / HGI Representative: Home Guard admin without Super Admin.
select pg_temp.as_user('00000000-0000-4000-8000-0000000000b2');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"primary_color":"#000000"}')$q$, '42501', 'billing admin or hgi representative cannot save main branding');
select pg_temp.expect_error($q$update public.home_guard_settings set primary_color = '#000000'$q$, '42501', 'billing admin cannot write a branding column directly');
select pg_temp.expect_error($q$update public.home_guard_settings set door_builder_appearance = '{}'$q$, '42501', 'billing admin cannot write appearance directly');
update public.home_guard_settings set phone = '555-0100';
insert into public.test_results values ('billing admin keeps company information edits');

-- Dealer user / unknown login.
select pg_temp.as_user('00000000-0000-4000-8000-0000000000c3');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"primary_color":"#000000"}')$q$, '42501', 'a dealer user cannot save main branding');
reset role;

set role anon;
select pg_temp.as_user('');
select pg_temp.expect_error($q$select public.update_main_hgi_branding('{"primary_color":"#000000"}')$q$, '42501', 'anon cannot execute the rpc');
select pg_temp.expect_error($q$update public.home_guard_settings set company_name = 'x'$q$, '42501', 'anon has no update grant');
reset role;

-- Server (service role) writes generated logo files for the Super Admin's request.
set role service_role;
update public.home_guard_settings set logo_generated_light_url = 'https://abcd.supabase.co/storage/v1/object/public/dealer-logos/main-hgi/logo-generated-light.png?v=1', logo_generated_light_usable = true;
insert into public.test_results values ('service role can store a generated main logo');
reset role;

select count(*) = 1 as dealer_untouched from public.dealers where primary_color = '#2456a6' and door_builder_appearance = '{"accentColor":"#1b7f3a"}' and logo_url like '%/9f2c6160-4f8a-4709-b851-811d9bd726d0/logo.png' \gset
\if :dealer_untouched
insert into public.test_results values ('dealer row unchanged');
\else
select 1/0;
\endif
select count(*) = 1 as single_row from public.home_guard_settings \gset
\if :single_row
insert into public.test_results values ('still one settings row (no duplicate configuration)');
\else
select 1/0;
\endif
