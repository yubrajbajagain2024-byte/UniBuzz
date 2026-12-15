-- Rollback of migration 79 (20261213000000_signed_in_only.sql). Run in one transaction with
--   delete from public._migrations where name = '20261213000000_signed_in_only.sql';
-- then notify pgrst, 'reload schema'.
--
-- It gives the signed-out role (`anon`) back exactly what it had, from the record the migration kept in
-- public._anon_access_before_79 (tables, column grants, sequences, and each function's own and PUBLIC grants), puts
-- Supabase's default grants in `public` back, and drops the record. The explicit grants the migration gave other roles
-- in place of PUBLIC's stay: they let those roles do nothing they could not do before. Nothing is refused.

do $$
declare
  g record;
begin
  if to_regclass('public._anon_access_before_79') is null then
    raise exception 'public._anon_access_before_79 is missing: migration 79 did not run here, or was rolled back already';
  end if;
  for g in select * from public._anon_access_before_79 order by kind, object, col, privilege loop
    -- An object dropped since the migration has nothing to restore.
    if g.kind in ('table', 'column', 'sequence') and to_regclass(g.object) is null then
      continue;
    end if;
    if g.kind = 'function' and to_regprocedure(g.object) is null then
      continue;
    end if;
    if g.kind = 'column' and not exists (select 1 from pg_attribute a where a.attrelid = to_regclass(g.object) and a.attname = g.col and not a.attisdropped) then
      continue;
    end if;
    if g.kind = 'table' then
      execute format('grant %s on table %s to anon', g.privilege, g.object);
    elsif g.kind = 'column' then
      execute format('grant %s (%I) on table %s to anon', g.privilege, g.col, g.object);
    elsif g.kind = 'sequence' then
      execute format('grant %s on sequence %s to anon', g.privilege, g.object);
    elsif g.privilege = 'EXECUTE via PUBLIC' then
      execute format('grant execute on function %s to public', g.object);
    else
      execute format('grant execute on function %s to anon', g.object);
    end if;
  end loop;
end
$$;

alter default privileges in schema public grant all on tables to anon;
alter default privileges in schema public grant all on sequences to anon;
alter default privileges in schema public grant all on functions to anon;

drop table public._anon_access_before_79;
