-- Rollback of migration 85 (20261219000000_buzz_professors.sql): buzz_v2_account_ok() goes back to migration 83's
-- text, so a member who signed up as a professor opens Buzz again. No data changes. Run it before 84's rollback,
-- which drops the column 85 reads.
-- Run it in one transaction with: delete from public._migrations where name = '20261219000000_buzz_professors.sql';

create or replace function public.buzz_v2_account_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_business_account(p_user) and public.role_of(p_user) is distinct from 'organization';
$$;
revoke all on function public.buzz_v2_account_ok(uuid) from public, anon, authenticated;
