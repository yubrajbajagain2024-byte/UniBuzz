-- Migration 83: Buzz is students' own. Follows 20261215000000_uploads_bucket_private.sql (81) in this folder and builds
-- on migration 39 (is_business_account(), role_of()) and Buzz v2 (migration 42: buzz_v2_me(),
-- buzz_v2_assert_writer()) only. Live on production since 2026-12-16, ahead of the organization accounts migration
-- (82, 20261216000000, on its own branch then), which it does not need.
-- Rollback: rollbacks/20261217000000_buzz_students.down.sql.
--
-- Buzz is the campus's anonymous board, read and written by its students. Until this migration only the apps kept
-- other accounts out: every Buzz function asked buzz_v2_me() for a signed-in account with a profile and nothing more,
-- so a business account calling the API by hand could accept the guidelines and read Buzz, and the website's
-- moderated write API, which asks buzz_v2_assert_writer() about the author, stored its replies and Global buzzes.
-- Now an account that is not a student's (a business's; an organization's, the role migration 82 adds, whose brief of
-- 2026-12-15 says it has no Buzz) is refused at the two places every Buzz function passes through:
--
--   * buzz_v2_me(), the first thing everything a signed-in caller runs asks (the gate, the feed, a thread, replies,
--     votes, polls, reports, hides, the caller's own buzzes and posting status);
--   * buzz_v2_assert_writer(), which the server's moderated writes ask about the author they name.
--
-- The answer has Buzz's own error shape ('buzz:forbidden:…'), which the apps already show as a sentence. Staff are
-- students or admins by role and are not touched.
--
-- Adds: buzz_v2_account_ok(). Replaces: buzz_v2_me(), buzz_v2_assert_writer(). Safe to run more than once.

-- The account may use Buzz: not a business's, not an organization's. Internal.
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

-- Migration 42's function, with the account's kind asked after the sign-in.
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
  if not public.buzz_v2_account_ok(v) then
    raise exception 'buzz:forbidden:Buzz is for students.';
  end if;
  return v;
end;
$$;

-- Migration 42's function, with the same question about the author a server write names.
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
  if not public.buzz_v2_account_ok(p_author) then
    raise exception 'buzz:forbidden:Buzz is for students.';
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

notify pgrst, 'reload schema';
