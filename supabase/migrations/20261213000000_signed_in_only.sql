-- Migration 79: UniBuzz is for signed-in students only. Follows 78 (20261203000000_staff_standing.sql) in file order;
-- needs nothing new. Rollback: supabase/rollbacks/20261213000000_signed_in_only.down.sql.
--
-- Until now a visitor with only the public API key (the `anon` role: the website and the app signed out) could read
-- what row-level security showed everyone: public posts and their comments, profiles, listings, events, organizations,
-- deals and the discover rankings, and could call the feed and profile functions. The owner decided on 2026-12-13 that
-- nothing in UniBuzz is seen before signing in (docs/decisions.md), so the database refuses the signed-out role
-- outright, whatever a page or a request asks for:
--
-- 1. `anon` keeps no privilege on any table, view or sequence in `public` except SELECT on `universities` (its
--    `email_domain` is what the sign-up forms check, and the business portal's sign-up lists the campuses). Revoking a
--    table's privileges revokes its column grants too (profiles' and notifications' since migration 22).
-- 2. `anon` may call three functions, the ones the signed-out pages need: allowed_email_domains() and
--    university_for_email() (sign-up and login), and business_invite_lookup() (the business portal's invitation page,
--    a token in the link). Every other function in `public` stops being callable by `anon` and by PUBLIC (which `anon`
--    inherits); every other role that could call one through PUBLIC (authenticated, service_role, the platform's own
--    roles) gets an explicit grant, so nothing changes for them. Extension functions are left alone.
-- 3. What `public` grants by default from now on leaves `anon` out, so a table or sequence a later migration adds is
--    closed to signed-out visitors unless it says otherwise. A new function is still callable through PUBLIC (a global
--    default, which would also close functions made in other schemas and by extensions) until its migration revokes
--    it: `revoke all on function … from public, anon`, then grant `authenticated` (supabase/CLAUDE.md).
--    tests/signed-in-only.test.mjs fails if any later migration leaves anything open to them.
--
-- What `anon` had is kept in `public._anon_access_before_79` (closed to the API) so the rollback restores it exactly.
-- Storage is unchanged: the public `uploads` bucket still serves a file to whoever has its address. Safe to run more
-- than once: a second run records nothing new and revokes nothing more.

-- What the signed-out role could reach before this migration, for the rollback. `col` is the column of a column grant
-- and '' otherwise; a function's grant is 'EXECUTE' when anon had its own and 'EXECUTE via PUBLIC' when PUBLIC had one
-- (anon inherits it), both when both.
create table if not exists public._anon_access_before_79 (
  kind text not null check (kind in ('table', 'column', 'sequence', 'function')),
  object text not null,
  col text not null default '',
  privilege text not null,
  primary key (kind, object, col, privilege)
);
alter table public._anon_access_before_79 enable row level security;
revoke all on public._anon_access_before_79 from public, anon, authenticated;

insert into public._anon_access_before_79 (kind, object, privilege)
select 'table', format('%I.%I', g.table_schema, g.table_name), g.privilege_type
from information_schema.role_table_grants g
where g.grantee = 'anon' and g.table_schema = 'public' and g.table_name <> '_anon_access_before_79'
on conflict do nothing;

insert into public._anon_access_before_79 (kind, object, col, privilege)
select 'column', format('%I.%I', c.table_schema, c.table_name), c.column_name, c.privilege_type
from information_schema.column_privileges c
where c.grantee = 'anon' and c.table_schema = 'public'
  -- A table-wide privilege shows on every column too; only a grant made column by column is recorded here.
  and not exists (
    select 1 from information_schema.role_table_grants t
    where t.grantee = 'anon' and t.table_schema = c.table_schema and t.table_name = c.table_name and t.privilege_type = c.privilege_type
  )
on conflict do nothing;

insert into public._anon_access_before_79 (kind, object, privilege)
select 'sequence', format('%I.%I', n.nspname, s.relname), p.privilege
from pg_class s
join pg_namespace n on n.oid = s.relnamespace
cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) as p(privilege)
where n.nspname = 'public' and s.relkind = 'S' and has_sequence_privilege('anon', s.oid, p.privilege)
on conflict do nothing;

insert into public._anon_access_before_79 (kind, object, privilege)
select 'function', p.oid::regprocedure::text, case when a.grantee = 0 then 'EXECUTE via PUBLIC' else 'EXECUTE' end
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
where n.nspname = 'public'
  and a.privilege_type = 'EXECUTE'
  and (a.grantee = 0 or a.grantee = 'anon'::regrole)
  and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
on conflict do nothing;

-- 1. Tables, views and sequences: nothing for anon but the universities list.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select on public.universities to anon;

-- 2. Functions: only the three the signed-out pages call.
do $$
declare
  f record;
  r record;
  keep constant regprocedure[] := array[
    'public.allowed_email_domains()'::regprocedure,
    'public.university_for_email(text)'::regprocedure,
    'public.business_invite_lookup(text)'::regprocedure
  ];
  callers text[];
begin
  for f in
    select p.oid, p.oid::regprocedure as sig, p.proowner
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and has_function_privilege('anon', p.oid, 'execute')
      and p.oid <> all (keep)
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    -- Who else can call it now (the owner and superusers always can; pg_* roles are the server's own).
    select coalesce(array_agg(quote_ident(a.rolname)), '{}') into callers
    from pg_roles a
    where a.rolname not in ('anon', 'public') and a.rolname !~ '^pg_' and not a.rolsuper and a.oid <> f.proowner
      and has_function_privilege(a.oid, f.oid, 'execute');
    execute format('revoke all on function %s from public, anon', f.sig);
    -- Anyone who could call it through PUBLIC gets a grant of their own, so only anon loses it.
    for r in
      select a.rolname from pg_roles a
      where quote_ident(a.rolname) = any (callers) and not has_function_privilege(a.oid, f.oid, 'execute')
    loop
      execute format('grant execute on function %s to %I', f.sig, r.rolname);
    end loop;
  end loop;
end
$$;

grant execute on function public.allowed_email_domains() to anon, authenticated;
grant execute on function public.university_for_email(text) to anon, authenticated;
grant execute on function public.business_invite_lookup(text) to anon, authenticated;

-- 3. Tables and sequences later migrations create here start closed to signed-out visitors (for objects this role
-- creates, which is how migrations run); Supabase's own defaults keep granting authenticated and service_role. The
-- explicit grant to anon on new functions goes too; PUBLIC's stays (see the header).
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
