-- Rollback of migration 83 (20261217000000_buzz_students.sql): buzz_v2_me() and buzz_v2_assert_writer() go back to
-- migration 42's text, and buzz_v2_account_ok() is dropped. No data changes.
-- Run it in one transaction with: delete from public._migrations where name = '20261217000000_buzz_students.sql';

create or replace function public.buzz_v2_me()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v uuid := auth.uid();
begin
  if v is null or not exists (select 1 from public.profiles p where p.id = v) then
    raise exception 'buzz:unauthenticated:Log in to use Buzz.';
  end if;
  return v;
end;
$$;

create or replace function public.buzz_v2_assert_writer(p_author uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  if p_author is null or not exists (select 1 from public.profiles p where p.id = p_author) then
    raise exception 'buzz:unauthenticated:Log in to use Buzz.';
  end if;
  if not public.buzz_v2_gate_ok(p_author) then
    raise exception 'buzz:buzz_gate_required:Accept the Buzz guidelines to continue.';
  end if;
  v := public.ts_posting_status(p_author, 'buzz');
  if coalesce((v ->> 'allowed')::boolean, false) then
    return;
  end if;
  case coalesce(v ->> 'reason', '')
    when 'muted' then
      raise exception 'buzz:muted:You''re muted on Buzz right now, so you can''t post. You can still read and vote.';
    when 'suspended' then
      raise exception 'buzz:suspended:Your account is suspended right now, so you can''t post.';
    when 'banned' then
      raise exception 'buzz:banned:This account can''t post any more.';
    when 'warning' then
      raise exception 'buzz:warning_unacknowledged:Please read and acknowledge the notice from the safety team before posting.';
    else
      raise exception 'buzz:forbidden:You can''t post right now.';
  end case;
end;
$$;

drop function if exists public.buzz_v2_account_ok(uuid);

notify pgrst, 'reload schema';
