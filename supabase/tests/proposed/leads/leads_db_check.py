#!/usr/bin/env python3
"""Security, parity and performance checks for the PROPOSED (not applied) lead functions.
Runs ONLY against a disposable local Postgres on a unix socket. Synthetic data only.
Usage: leads_db_check.py security|parity|perf [sizes...]"""
import json, os, statistics, subprocess, sys, time
import psycopg
from psycopg import errors

# A disposable local Postgres reached ONLY through a unix-socket directory (never a hostname),
# so this can never point at the hosted Supabase project.
HOST, PORT = os.environ.get('PGTEST_SOCKET', ''), int(os.environ.get('PGTEST_PORT', '55467'))
if not HOST.startswith('/') or not os.path.isdir(HOST):
    raise SystemExit('refusing: set PGTEST_SOCKET to the unix-socket directory of a disposable local Postgres (see README.md)')
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
SQL = os.environ.get('PROPOSED_SQL_DIR', os.path.join(REPO, 'supabase', 'proposed'))
PORTAL = os.environ.get('PORTAL_DIR', REPO)
OUT = os.environ.get('RESULTS_DIR', HERE)
P1 = f'{SQL}/NOT_APPLIED_20261202000000_leads_phase1_indexes_and_counts.sql'
P2 = f'{SQL}/NOT_APPLIED_20261202010000_leads_phase2_server_contacts.sql'
P1R, P2R = P1.replace('.sql', '_rollback.sql'), P2.replace('.sql', '_rollback.sql')
# The Phase 1 proposal ships without the Phase 2 file; Phase 2 checks run only when it is present.
HAS_P2 = os.path.exists(P2)
U = lambda n: f'00000000-0000-4000-8000-{n:012d}'
D = lambda n: f'10000000-0000-4000-8000-{n:012d}'
ADMIN, DEALER1, DEALER2, INACTIVE, NODEALER = U(1), U(2), U(3), U(21), U(22)
NOW, MONTH, SINCE = '2026-11-30T18:00:00+00:00', '2026-11-01T00:00:00+00:00', '2026-10-31T18:00:00+00:00'
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or not detail else f'  [{detail}]'), flush=True)

def psql(db, *args):
    subprocess.run(['psql', '-X', '-q', '-h', HOST, '-p', str(PORT), '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', *args], check=True, stdout=subprocess.DEVNULL)

def build(db, n, phases=(1, 2)):
    subprocess.run(['dropdb', '-h', HOST, '-p', str(PORT), '-U', 'postgres', '--if-exists', db], check=True)
    subprocess.run(['createdb', '-h', HOST, '-p', str(PORT), '-U', 'postgres', db], check=True)
    psql(db, '-f', f'{HERE}/leads_local_fixture.sql')
    psql(db, '-v', f'n={n}', '-f', f'{HERE}/seed.sql')
    for phase in phases:
        if phase == 1 or HAS_P2: psql(db, '--single-transaction', '-f', P1 if phase == 1 else P2)
    psql(db, '-c', 'vacuum analyze')

def apply_all(db):
    psql(db, '--single-transaction', '-f', P1)
    if HAS_P2: psql(db, '--single-transaction', '-f', P2)

def connect(db):
    return psycopg.connect(host=HOST, port=PORT, user='postgres', dbname=db, autocommit=True, prepare_threshold=None)

def as_user(conn, uid, role='authenticated'):
    conn.execute('reset role')
    conn.execute("select set_config('request.jwt.claims', %s, false)", ['' if uid is None else json.dumps({'sub': uid, 'role': role})])
    conn.execute(f'set role {role}')
    conn.execute("set statement_timeout = '8s'")

def rows(conn, sql, params=()):
    cur = conn.execute(sql, params)
    names = [c.name for c in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]

def page(conn, cursor=None, limit=25, **kw):
    args = {'p_dealer_id': None, 'p_hgi_only': False, 'p_search': None, 'p_status': None, 'p_sort': 'latest', 'p_search_dealer_names': False, **kw}
    return rows(conn, 'select * from public.lead_contacts_page(%(p_dealer_id)s::uuid, %(p_hgi_only)s, %(p_search)s, %(p_status)s, %(p_sort)s, %(p_after)s::jsonb, %(p_limit)s, %(p_search_dealer_names)s)',
                {**args, 'p_after': None if cursor is None else json.dumps(cursor), 'p_limit': limit})

def walk(conn, limit=25, **kw):
    out, cursor = [], None
    while True:
        chunk = page(conn, cursor, limit, **kw)
        out += chunk
        if len(chunk) < limit: return out
        cursor = chunk[-1]['cursor']

def export_walk(conn, limit=1000, **kw):
    args = {'p_dealer_id': None, 'p_hgi_only': False, 'p_search': None, 'p_status': None, 'p_search_dealer_names': False, **kw}
    out, at, lid = [], None, None
    while True:
        chunk = rows(conn, 'select (e.lead).id as id, (e.lead).dealer_id as dealer_id, (e.lead).created_at as created_at, e.contact_key, e.contact_id, e.contact_submission_count from public.lead_submissions_export(%(p_dealer_id)s::uuid, %(p_hgi_only)s, %(p_search)s, %(p_status)s, %(at)s, %(id)s, %(limit)s, %(p_search_dealer_names)s) e',
                     {**args, 'at': at, 'id': lid, 'limit': limit})
        out += chunk
        if len(chunk) < limit: return out
        at, lid = chunk[-1]['created_at'], chunk[-1]['id']

def contacts_export_walk(conn, limit=1000, **kw):
    args = {'p_dealer_id': None, 'p_hgi_only': False, 'p_search': None, 'p_status': None, 'p_search_dealer_names': False, **kw}
    out, after = [], None
    while True:
        chunk = rows(conn, 'select * from public.lead_contacts_export(%(p_dealer_id)s::uuid, %(p_hgi_only)s, %(p_search)s, %(p_status)s, %(after)s, %(limit)s, %(p_search_dealer_names)s)', {**args, 'after': after, 'limit': limit})
        out += chunk
        if len(chunk) < limit: return out
        after = chunk[-1]['contact_key']

def metrics(conn, dealer=None, hgi=False):
    return rows(conn, 'select * from public.lead_contact_metrics(%s::uuid, %s, %s, %s)', [dealer, hgi, MONTH, SINCE])[0]

FUNCS = ['public.lead_contact_key(uuid,text,text,text,text,uuid)', 'public.lead_contact_metrics(uuid,boolean,timestamptz,timestamptz)',
         'public.lead_contacts_page(uuid,boolean,text,text,text,jsonb,integer,boolean)', 'public.lead_contact_history(uuid,integer)',
         'public.lead_submissions_export(uuid,boolean,text,text,timestamptz,uuid,integer,boolean)',
         'public.lead_contacts_export(uuid,boolean,text,text,text,integer,boolean)']
CALLS = {
    'lead_contact_key': "select public.lead_contact_key(null, 'a@example.test', null, 'A', 'B', gen_random_uuid())",
    'lead_contact_metrics': 'select * from public.lead_contact_metrics()',
    'lead_contacts_page': 'select * from public.lead_contacts_page()',
    'lead_contact_history': "select * from public.lead_contact_history('aaaaaaaa-0000-4000-8000-000000000010')",
    'lead_submissions_export': 'select * from public.lead_submissions_export()',
    'lead_contacts_export': 'select * from public.lead_contacts_export()',
}
if not HAS_P2:
    FUNCS = FUNCS[:2]
    CALLS = {k: v for k, v in CALLS.items() if k in ('lead_contact_key', 'lead_contact_metrics')}
FINGERPRINT = "select count(*)::text || ':' || md5(string_agg((to_jsonb(l) - 'contact_key')::text, '|' order by id)) from public.leads l"
CATALOG = """select md5(coalesce((select string_agg(policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), '|' order by policyname) from pg_policies where tablename = 'leads'), '')
  || (select relacl::text || relrowsecurity::text from pg_class where oid = 'public.leads'::regclass))"""

def security():
    db = 'sec1k'
    build(db, 1000, phases=())
    c = connect(db)
    before, cat_before = c.execute(FINGERPRINT).fetchone()[0], c.execute(CATALOG).fetchone()[0]
    apply_all(db)
    check('applying both proposals changes no lead row', c.execute(FINGERPRINT).fetchone()[0] == before)
    check('applying both proposals changes no RLS policy or table grant on leads', c.execute(CATALOG).fetchone()[0] == cat_before)
    for f in FUNCS:
        definer, config, vol = c.execute('select prosecdef, proconfig, provolatile from pg_proc where oid = %s::regprocedure', [f]).fetchone()
        name = f.split('(')[0]
        check(f'{name} is SECURITY INVOKER', definer is False)
        check(f'{name} pins search_path to empty', config == ['search_path=""'], str(config))
        check(f'{name} is read-only (stable or immutable)', vol in ('s', 'i'), vol)
        check(f'{name}: anon has no EXECUTE', not c.execute("select has_function_privilege('anon', %s, 'EXECUTE')", [f]).fetchone()[0])
        check(f'{name}: PUBLIC has no EXECUTE', not c.execute("select exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = %s::regprocedure and a.grantee = 0)", [f]).fetchone()[0])
        check(f'{name}: authenticated has EXECUTE', c.execute("select has_function_privilege('authenticated', %s, 'EXECUTE')", [f]).fetchone()[0])
    if HAS_P2:
        gen = c.execute("select attgenerated from pg_attribute where attrelid = 'public.leads'::regclass and attname = 'contact_key'").fetchone()
        check('contact_key is a stored generated column (cannot be written)', gen and gen[0] == 's')
        try:
            c.execute("update public.leads set contact_key = 'x' where false"); check('contact_key cannot be written directly', False)
        except errors.Error:
            check('contact_key cannot be written directly', True)
        mism = c.execute('select count(*) from public.leads where contact_key is distinct from public.lead_contact_key(dealer_id, email, phone, first_name, last_name, id)').fetchone()[0]
        check('contact_key equals lead_contact_key() on every row', mism == 0)
    as_user(c, None, 'anon')
    for name, sql in CALLS.items():
        try:
            c.execute(sql).fetchall(); check(f'anon cannot call {name}', False, 'call succeeded')
        except errors.InsufficientPrivilege:
            check(f'anon cannot call {name}', True)
    c.execute('reset role')
    total = c.execute('select count(*) from public.leads').fetchone()[0]
    keys = c.execute('select count(distinct public.lead_contact_key(dealer_id, email, phone, first_name, last_name, id)) from public.leads').fetchone()[0]
    per = dict(c.execute('select dealer_id::text, count(*) from public.leads where dealer_id is not null group by 1').fetchall())
    other_lead = c.execute('select id::text from public.leads where dealer_id = %s limit 1', [D(2)]).fetchone()[0]
    own_lead = c.execute('select id::text from public.leads where dealer_id = %s limit 1', [D(1)]).fetchone()[0]
    inactive_lead = c.execute('select id::text from public.leads where dealer_id = %s limit 1', [D(20)]).fetchone()[0]
    hgi_lead = c.execute('select id::text from public.leads where dealer_id is null limit 1').fetchone()[0]

    as_user(c, ADMIN)
    check('admin: metrics count every submission', metrics(c)['total_submissions'] == total, metrics(c))
    check('admin: metrics count every contact', metrics(c)['total_contacts'] == keys)
    check('admin: HGI-only metrics count only HGI direct', metrics(c, None, True)['total_submissions'] == total - sum(per.values()))
    if HAS_P2:
        allc = walk(c, 100)
        check('admin: contact pages list every contact exactly once', len(allc) == keys and len({r['contact_key'] for r in allc}) == keys, len(allc))
        check('admin: export returns every submission once', len({r['id'] for r in export_walk(c, 300)}) == total)
        ce = contacts_export_walk(c, 77)
        check('admin: contacts export returns every contact once, same as the pages', len(ce) == keys and {r['contact_key'] for r in ce} == {r['contact_key'] for r in allc})
        check('admin: history works for any dealership, HGI direct and inactive dealers', all(rows(c, 'select * from public.lead_contact_history(%s)', [x]) for x in (other_lead, own_lead, inactive_lead, hgi_lead)))

    as_user(c, DEALER1)
    m = metrics(c)
    check('dealer: metrics count only their dealership', m['total_submissions'] == per[D(1)], m)
    if HAS_P2:
        mine = walk(c, 50)
        check('dealer: every listed contact is theirs', mine and all(str(r['dealer_id']) == D(1) for r in mine))
        check('dealer: page total matches their contacts', mine[0]['total_contacts'] == len(mine))
        check('dealer: asking for another dealership returns nothing', metrics(c, D(2))['total_submissions'] == 0 and page(c, p_dealer_id=D(2)) == [])
        check('dealer: asking for HGI direct returns nothing', metrics(c, None, True)['total_submissions'] == 0 and page(c, p_hgi_only=True) == [])
        check("dealer: another dealership's lead id has no history (deep link)", rows(c, 'select * from public.lead_contact_history(%s)', [other_lead]) == [])
        check('dealer: an HGI direct lead id has no history', rows(c, 'select * from public.lead_contact_history(%s)', [hgi_lead]) == [])
        own = rows(c, 'select dealer_id::text from public.lead_contact_history(%s)', [own_lead])
        check('dealer: their own lead id opens its history', own and all(r['dealer_id'] == D(1) for r in own))
        exp = export_walk(c, 100)
        check('dealer: export contains only their submissions, all of them', len(exp) == per[D(1)] and all(str(r['dealer_id']) == D(1) for r in exp))
        dce = contacts_export_walk(c, 7)
        check('dealer: contacts export contains only their contacts, all of them', len(dce) == len(mine) and all(str(r['dealer_id']) == D(1) for r in dce))
        check('dealer: contacts export for another dealership is empty', contacts_export_walk(c, p_dealer_id=D(2)) == [])
        check('dealer: export contact columns count only their submissions', all(r['contact_submission_count'] <= per[D(1)] for r in exp))
        check('dealer: same email at another dealership is a different contact, invisible', not any('shared@example.test' in r['contact_key'] and D(3) in r['contact_key'] for r in mine))

    check('dealer: metrics for another dealership or HGI direct are zero', metrics(c, D(2))['total_submissions'] == 0 and metrics(c, None, True)['total_submissions'] == 0)

    as_user(c, DEALER2)
    check('second dealer sees only their own dealership', metrics(c)['total_submissions'] == per[D(2)] and (not HAS_P2 or all(str(r['dealer_id']) == D(2) for r in walk(c, 100))))
    for label, uid in (('member of an inactive dealership', INACTIVE), ('signed-in user with no dealership', NODEALER)):
        as_user(c, uid)
        ok = metrics(c)['total_submissions'] == 0 and (not HAS_P2 or (page(c) == [] and export_walk(c) == [] and contacts_export_walk(c) == [] and rows(c, 'select * from public.lead_contact_history(%s)', [inactive_lead]) == []))
        check(f'{label} sees nothing', ok)

    if HAS_P2:
        as_user(c, ADMIN)
        for term in ['%', '_', '\\', "'; drop table public.leads; --", '.*', '(', ')', '"', 'a%b', '\x7f']:
            try:
                got = page(c, p_search=term, limit=5)
                check(f'search treats {term!r} as plain text', got == [] or all(r['matching_count'] > 0 for r in got))
            except Exception as error:  # noqa: BLE001
                check(f'search treats {term!r} as plain text', False, str(error))
        c.execute('reset role')
        check('hostile searches changed nothing', c.execute(FINGERPRINT).fetchone()[0] == before)
        as_user(c, ADMIN)
        check('page size is clamped to at least 1', len(page(c, limit=-5)) == 1)
        check('page size is clamped to at most 1000', len(page(c, limit=100000)) == min(keys, 1000))
        check('an unknown sort falls back to latest', [r['contact_key'] for r in page(c, p_sort='drop')] == [r['contact_key'] for r in page(c)])
        c.execute('begin read only')
        try:
            for sql in CALLS.values(): c.execute(sql).fetchall()
            check('every function runs inside a read-only transaction', True)
        except Exception as error:  # noqa: BLE001
            check('every function runs inside a read-only transaction', False, str(error))
    c.execute('rollback')
    c.execute('reset role')
    if HAS_P2:
        psql(db, '--single-transaction', '-f', P2R)
        as_user(c, ADMIN)
        restored = metrics(c)
        c.execute('reset role')
        check('after the Phase 2 rollback alone, the Phase 1 counts still work and match', restored['total_submissions'] == total and restored['total_contacts'] == keys)
        check('after the Phase 2 rollback alone, no contact_key column remains', c.execute("select count(*) from information_schema.columns where table_name = 'leads' and column_name = 'contact_key'").fetchone()[0] == 0)
    psql(db, '--single-transaction', '-f', P1R)
    left = c.execute("select count(*) from pg_proc where proname in ('lead_contact_key','lead_contact_metrics','lead_contacts_page','lead_contact_history','lead_submissions_export','lead_contacts_export')").fetchone()[0]
    idx = c.execute("select count(*) from pg_indexes where indexname in ('leads_dealer_id_created_at_id_idx','leads_created_at_id_idx','leads_contact_key_created_at_id_idx')").fetchone()[0]
    col = c.execute("select count(*) from information_schema.columns where table_name = 'leads' and column_name = 'contact_key'").fetchone()[0]
    check('rollback removes every proposed function, index and the generated column', left == 0 and idx == 0 and col == 0, f'{left} functions, {idx} indexes, {col} columns')
    check('rollback leaves the live indexes on leads', c.execute("select count(*) from pg_indexes where tablename = 'leads'").fetchone()[0] == 6)
    check('rollback changes no lead row, policy or grant', c.execute(FINGERPRINT).fetchone()[0] == before and c.execute(CATALOG).fetchone()[0] == cat_before)
    apply_all(db)
    apply_all(db)
    check('both proposals re-apply cleanly after rollback, and twice in a row', True)
    c.close()

def parity(sizes):
    for n in sizes:
        db = f'par{n}'
        build(db, n)
        c = connect(db)
        leads = [r[0] for r in c.execute("select to_jsonb(l) - 'door_configuration' from public.leads l").fetchall()]
        dealers = dict(c.execute('select id::text, company_name from public.dealers').fetchall())
        limit = 25 if n <= 1000 else 500
        searches = [None, 'person1', 'LAST5', '555-01', '4600', ' first12 last ', 'ána'] if n <= 1000 else [None, 'person12', '555-01']
        scenarios = []
        as_user(c, ADMIN)
        for sort in (['latest', 'oldest', 'name', 'submissions'] if HAS_P2 else []):
            for search in searches:
                for status in (['All', 'new', 'In Progress'] if search is None else ['All']):
                    scenarios.append({'name': f'admin all {sort} {search!r} {status}', 'dealerId': None, 'hgiOnly': False, 'search': search, 'status': status, 'sort': sort, 'searchDealerNames': True,
                                      'rows': walk(c, limit, p_sort=sort, p_search=search, p_status=status, p_search_dealer_names=True)})
            scenarios.append({'name': f'admin dealer-3 {sort}', 'dealerId': D(3), 'hgiOnly': False, 'search': None, 'status': None, 'sort': sort, 'searchDealerNames': True, 'rows': walk(c, limit, p_sort=sort, p_dealer_id=D(3), p_search_dealer_names=True)})
            scenarios.append({'name': f'admin hgi {sort}', 'dealerId': None, 'hgiOnly': True, 'search': None, 'status': None, 'sort': sort, 'searchDealerNames': True, 'rows': walk(c, limit, p_sort=sort, p_hgi_only=True, p_search_dealer_names=True)})
            scenarios.append({'name': f'admin dealer-name search {sort}', 'dealerId': None, 'hgiOnly': False, 'search': 'dealer 4', 'status': None, 'sort': sort, 'searchDealerNames': True, 'rows': walk(c, limit, p_sort=sort, p_search='dealer 4', p_search_dealer_names=True)})
        if HAS_P2:
            for search, status in ((None, 'All'), ('person1', 'All'), (None, 'new')):
                ce = contacts_export_walk(c, 333, p_search=search, p_status=status, p_search_dealer_names=True)
                ce.sort(key=lambda r: (-r['latest_submitted_at'].timestamp(), str(r['latest_id'])), reverse=False)
                ce = sorted(ce, key=lambda r: (r['latest_submitted_at'], str(r['latest_id'])), reverse=True)
                scenarios.append({'name': f'contacts export {search!r} {status}', 'dealerId': None, 'hgiOnly': False, 'search': search, 'status': status, 'sort': 'latest', 'searchDealerNames': True,
                                  'rows': ce, 'noTotals': True})
        ms = [{'dealerId': None, 'monthStart': MONTH, 'since': SINCE, 'now': NOW, 'sql': {k: int(v) for k, v in metrics(c).items()}}]
        as_user(c, DEALER1)
        for sort in (['latest', 'name'] if HAS_P2 else []):
            for search in [None, 'person1']:
                scenarios.append({'name': f'dealer-1 user {sort} {search!r}', 'dealerId': D(1), 'hgiOnly': False, 'search': search, 'status': None, 'sort': sort, 'searchDealerNames': False, 'rows': walk(c, limit, p_sort=sort, p_search=search)})
        ms.append({'dealerId': D(1), 'monthStart': MONTH, 'since': SINCE, 'now': NOW, 'sql': {k: int(v) for k, v in metrics(c).items()}})
        exp = export_walk(c, 37) if HAS_P2 else []
        c.execute('reset role')
        expected = c.execute("select count(*) from public.leads where dealer_id = %s", [D(1)]).fetchone()[0]
        if HAS_P2: check(f'{n}: export chunks of 37 return every dealer-1 submission once, newest first', len(exp) == expected and len({r['id'] for r in exp}) == expected
              and all((a['created_at'], a['id']) > (b['created_at'], b['id']) for a, b in zip(exp, exp[1:])))
        path = f'/tmp/parity-{n}.json'
        json.dump({'leads': leads, 'dealers': dealers, 'scenarios': scenarios, 'metrics': ms}, open(path, 'w'), default=str)
        p = subprocess.run(['node', '--experimental-strip-types', '--no-warnings', f'{HERE}/parity.ts', PORTAL, path], capture_output=True, text=True, env={**os.environ, 'TZ': 'UTC'})
        print(p.stdout.strip()[-3000:], p.stderr.strip()[-2000:])
        check(f'{n}: SQL ' + ('contacts, order, counts and ' if HAS_P2 else '') + f'metrics equal the TypeScript ({len(scenarios)} contact scenarios, {len(ms)} metric scopes)', p.returncode == 0)
        if not HAS_P2:
            c.close(); continue
        # rows arriving mid-walk: no duplicates, nothing that existed is missed
        as_user(c, ADMIN)
        first = page(c, None, limit)
        c.execute('reset role')
        c.execute("insert into public.leads (dealer_id, first_name, last_name, email, created_at) select null, 'Late', 'Arrival', 'late' || g || '@example.test', now() from generate_series(1, 30) g")
        as_user(c, ADMIN)
        rest, cursor = [], first[-1]['cursor']
        while True:
            chunk = page(c, cursor, limit); rest += chunk
            if len(chunk) < limit: break
            cursor = chunk[-1]['cursor']
        keys = [r['contact_key'] for r in first + rest]
        c.execute('reset role')
        old_total = first[0]['total_contacts']
        check(f'{n}: new leads during a walk cause no duplicate and no missing contact', len(keys) == len(set(keys)) == old_total, f'{len(keys)} {len(set(keys))} {old_total}')
        c.close()

QUERIES = {
    'phase0_keyset_page_first': ("select * from public.leads l {where} order by created_at desc, id desc limit 1000", 'p0'),
    'phase0_keyset_page_middle': ("select * from public.leads l where {and_} (created_at, id) < (%(mid_at)s, %(mid_id)s) order by created_at desc, id desc limit 1000", 'p0'),
    'metrics': ('select * from public.lead_contact_metrics(%(dealer)s::uuid, false, %(month)s, %(since)s)', 'p1'),
    'contacts_page_latest_first': ("select * from public.lead_contacts_page(%(dealer)s::uuid, false, null, null, 'latest', null, 25)", 'p2'),
    'contacts_page_latest_deep': ("select * from public.lead_contacts_page(%(dealer)s::uuid, false, null, null, 'latest', %(deep)s::jsonb, 25)", 'p2'),
    'contacts_page_name_first': ("select * from public.lead_contacts_page(%(dealer)s::uuid, false, null, null, 'name', null, 25)", 'p2'),
    'contacts_page_search': ("select * from public.lead_contacts_page(%(dealer)s::uuid, false, 'person12', null, 'latest', null, 25, true)", 'p2'),
    'contact_history': ('select * from public.lead_contact_history(%(lead)s)', 'p2'),
    'export_chunk_first_1000': ('select * from public.lead_submissions_export(%(dealer)s::uuid, false, null, null, null, null, 1000)', 'p2'),
    'export_chunk_middle_1000': ('select * from public.lead_submissions_export(%(dealer)s::uuid, false, null, null, %(mid_at)s, %(mid_id)s, 1000)', 'p2'),
    'contacts_export_chunk_first_1000': ('select * from public.lead_contacts_export(%(dealer)s::uuid, false, null, null, null, 1000)', 'p2'),
    'contacts_export_chunk_middle_1000': ('select * from public.lead_contacts_export(%(dealer)s::uuid, false, null, null, %(mid_key)s, 1000)', 'p2'),
}

def perf(sizes):
    report = json.load(open(f'{OUT}/perf_results.json')) if os.path.exists(f'{OUT}/perf_results.json') else {}
    report = {int(k): v for k, v in report.items()}
    for n in sizes:
        db = f'perf{n}'
        t0 = time.time(); build(db, n, phases=()); seed_s = time.time() - t0
        c = connect(db)
        size = c.execute("select pg_size_pretty(pg_total_relation_size('public.leads'))").fetchone()[0]
        report[n] = {'seed_seconds': round(seed_s, 1), 'leads_size': size, 'dealer1_rows': c.execute('select count(*) from public.leads where dealer_id = %s', [D(1)]).fetchone()[0]}
        def run(stage):
            out = {}
            for who, uid, dealer in (('admin', ADMIN, None), ('dealer', DEALER1, D(1))):
                c.execute('reset role')
                where = '' if dealer is None else f"where dealer_id = '{dealer}'"
                and_ = '' if dealer is None else f"dealer_id = '{dealer}' and"
                mid = c.execute(f'select created_at, id from public.leads l {where} order by created_at desc, id desc offset (select count(*) / 2 from public.leads l {where}) limit 1').fetchone()
                lead = c.execute(f'select id from public.leads l {where} order by created_at desc limit 1').fetchone()[0]
                mid_key = None
                if stage == 'p2':
                    mid_key = c.execute(f'select contact_key from public.leads l {where} order by contact_key offset (select count(*) / 2 from public.leads l {where}) limit 1').fetchone()[0]
                as_user(c, uid)
                deep = None
                if stage == 'p2':
                    deep = json.dumps(page(c, None, 1000, p_dealer_id=dealer)[-1]['cursor'])
                params = {'dealer': dealer, 'month': MONTH, 'since': SINCE, 'mid_at': mid[0], 'mid_id': mid[1], 'deep': deep, 'lead': lead, 'mid_key': mid_key}
                for name, (sql, need) in QUERIES.items():
                    if (need == 'p1' and stage == 'p0') or (need == 'p2' and stage != 'p2'): continue
                    text = sql.format(where=where, and_=and_)
                    times, error = [], None
                    for _ in range(5):
                        t = time.perf_counter()
                        try: c.execute(text, params).fetchall()
                        except errors.QueryCanceled: error = 'TIMEOUT (8s authenticated limit)'; c.execute('rollback') if c.info.transaction_status else None; break
                        times.append((time.perf_counter() - t) * 1000)
                    out[f'{who}:{name}'] = error or round(statistics.median(times), 1)
                    print(f'  {n} {stage} {who}:{name} = {out[f"{who}:{name}"]}', flush=True)
            c.execute('reset role')
            return out
        report[n]['live_indexes_only'] = run('p0')
        psql(db, '--single-transaction', '-f', P1); psql(db, '-c', 'analyze public.leads')
        report[n]['after_phase1'] = run('p1')
        psql(db, '--single-transaction', '-f', P2); psql(db, '-c', 'analyze public.leads')
        report[n]['after_phase2'] = run('p2')
        c.execute('reset role'); as_user(c, ADMIN)
        plan = c.execute("explain (analyze, buffers, format text) select * from public.leads order by created_at desc, id desc limit 1000").fetchall()
        report[n]['plan_keyset_admin_after_phase1'] = [r[0] for r in plan][:6]
        c.close()
        subprocess.run(['dropdb', '-h', HOST, '-p', str(PORT), '-U', 'postgres', db], check=True)
        json.dump(report, open(f'{OUT}/perf_results.json', 'w'), indent=1, default=str)
    return report

if __name__ == '__main__':
    mode, sizes = sys.argv[1], [int(s) for s in sys.argv[2:]]
    if mode == 'security': security()
    elif mode == 'parity': parity(sizes or [1000, 10000])
    elif mode == 'perf': perf(sizes or [1000, 10000, 100000, 500000])
    failed = [name for name, ok in results if not ok]
    print(json.dumps({'checks': len(results), 'failed': failed}))
    sys.exit(1 if failed else 0)
