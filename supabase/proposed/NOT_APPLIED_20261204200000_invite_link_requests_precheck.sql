-- Read-only precheck. Every row must show ok = true before applying.
select 'no name clash: tables' as check, not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname like 'invite_link_request%') as ok
union all select 'no name clash: functions', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('can_view_invite_link_request','submit_invite_link_request','record_invite_link_request_outcome'))
union all select 'dealer_users has user_id, dealer_id, role, created_at', (select count(*) = 4 from information_schema.columns where table_schema = 'public' and table_name = 'dealer_users' and column_name in ('user_id','dealer_id','role','created_at'))
union all select 'dealers.is_active exists', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'dealers' and column_name = 'is_active')
union all select 'role tables exist', (select count(*) = 4 from information_schema.tables where table_schema = 'public' and table_name in ('billing_access_managers','billing_internal_admins','home_guard_admins','billing_account_users'))
union all select 'auth.users has invited_at, email_confirmed_at, banned_until', (select count(*) = 3 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name in ('invited_at','email_confirmed_at','banned_until'))
union all select 'date_bin available (PG14+)', current_setting('server_version_num')::int >= 140000;
