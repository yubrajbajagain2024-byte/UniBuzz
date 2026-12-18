-- Migration 87: an organization account finds the person who answers for it by name. Follows
-- 20261220000000_follow_course_privacy.sql (86) in this folder and needs migration 82
-- (20261216000000_organization_accounts.sql: organization accounts, organization_owner_eligible()) and migration 80
-- (20261214000000_private_uploads.sql: upload_visible(), which it replaces with one more clause).
-- Rollback: rollbacks/20261221000000_organization_owner_search.down.sql.
--
-- An organization's sign-up asked for its owner's UniBuzz username. People typed the person's name instead and were
-- told only after sending the form that nobody has that username. The sign-up now searches as they type and shows
-- each match's name, @username and photo before anything is sent (the owner's decision, 2026-12-18).
--
-- What that opens, and to whom. An organization account that is not approved yet is closed on the student side: it
-- reads no profile but its own (profiles_business_scope) and no student's photo (upload_visible() runs as the
-- reader). It is also an account anyone can make with any confirmed address. So the search is a function of its own,
-- and it hands out as little as the task needs:
--
--   * only to a confirmed organization account that has its organization, and only people who could be named as
--     its owner (organization_owner_eligible(): a confirmed student with a verified campus, or a member of staff),
--     on the organization's own campus, which the account cannot change. Nobody is browsed by name outside it: a
--     member of staff from elsewhere is found only by their whole username, as the old field took it;
--   * only the three things every signed-in student already reads of them: full name, username, the photo's address;
--   * only for two characters or more, matched from the start of the username or of a word of the name, six people a
--     search;
--   * thirty searches an hour and a hundred a day for each account (organization_owner_searches), so the campus
--     cannot be listed through it;
--   * a photo opens only for the people a search handed to this very account in the last day, for the owner it named
--     and for the person it asked to take the account over, never for a student's photo it merely knows the path of.
--
-- Naming the owner is unchanged: organization_account_set_owner() still takes the username, which the apps now take
-- from the person picked.
--
-- Adds: organization_owner_searches (closed to the API), organization_owner_search(text),
-- organization_owner_photo_visible(uuid, text). Replaces: upload_visible(text), with one clause more.
-- Safe to run more than once.

-- -----------------------------------------------------------------------------
-- 1. What each account asked and was shown
-- -----------------------------------------------------------------------------
-- One row for each organization account that searched: how often in the running hour and the running day (the two
-- limits), and the people its searches handed it, newest last, with when the last search was (their photos open for
-- a day). Closed to the API: who an organization looked for is nobody else's business. Its one person column points
-- at auth.users, and `shown` is a plain list, so PostgREST sees no path through it.
create table if not exists public.organization_owner_searches (
  account_id uuid primary key references auth.users (id) on delete cascade,
  hour_start timestamptz not null default now(),
  hour_searches integer not null default 0,
  day_start timestamptz not null default now(),
  day_searches integer not null default 0,
  shown uuid[] not null default '{}'::uuid[],
  shown_at timestamptz not null default now()
);
alter table public.organization_owner_searches enable row level security;
revoke all on public.organization_owner_searches from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. The search
-- -----------------------------------------------------------------------------
-- The people this organization account could name as its owner whose username, or a word of whose name, starts with
-- what was typed: an exact username first, then usernames, then names; six at most, each with id, full_name, username
-- and avatar_url. Fewer than two characters finds nobody and is not counted. It runs with the definer's rights because
-- a closed account reads no other profile; the header says what it hands out and why that is all.
create or replace function public.organization_owner_search(p_query text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_q text := left(regexp_replace(lower(ltrim(btrim(coalesce(p_query, '')), '@')), '\s+', ' ', 'g'), 40);
  v_like text;
  v_campus uuid;
  s public.organization_owner_searches;
  v_found jsonb;
  v_ids uuid[];
begin
  if v_me is null or public.role_of(v_me) <> 'organization' or not public.account_confirmed(v_me) then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  -- The campus searched is the organization's, fixed once the organization exists. An account whose sign-up could not
  -- keep its organization (a name already taken) finishes that first, as naming an owner asks too: until then its
  -- campus may still be chosen (organization_account_save()), so it is not one to search by.
  select o.university_id into v_campus from public.organizations o where o.account_id = v_me;
  if not found then
    raise exception 'Finish your organization''s details first.' using errcode = '22023';
  end if;
  if char_length(v_q) < 2 then
    return '[]'::jsonb;
  end if;

  insert into public.organization_owner_searches (account_id) values (v_me) on conflict (account_id) do nothing;
  select * into s from public.organization_owner_searches x where x.account_id = v_me for update;
  if s.hour_start <= now() - interval '1 hour' then
    s.hour_start := now();
    s.hour_searches := 0;
  end if;
  if s.day_start <= now() - interval '1 day' then
    s.day_start := now();
    s.day_searches := 0;
  end if;
  if s.hour_searches >= 30 or s.day_searches >= 100 then
    raise exception 'You have searched many times. Try again in a while.' using errcode = '22023', hint = 'owner_search_limit';
  end if;

  -- What was typed is matched as it is: a % or _ in it finds only itself.
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');

  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'full_name', h.full_name, 'username', h.username, 'avatar_url', h.avatar_url)
                            order by h.place, lower(h.full_name), h.id), '[]'::jsonb),
         coalesce(array_agg(h.id), '{}'::uuid[])
    into v_found, v_ids
  from (
    select p.id, p.full_name, p.username, p.avatar_url,
      case when lower(p.username) = v_q then 0 when lower(p.username) like v_like || '%' then 1
           when lower(p.full_name) like v_like || '%' then 2 else 3 end as place
    from public.profiles p
    where p.username is not null
      and p.role in ('student', 'admin')
      and (lower(p.username) like v_like || '%' or lower(p.full_name) like v_like || '%' or lower(p.full_name) like '% ' || v_like || '%')
      and public.organization_owner_eligible(p.id)
      -- Of the organization's campus; or a member of staff from elsewhere whose whole username was typed.
      and (public.verified_university(p.id) = v_campus
           or (public.staff_role_of(p.id) is not null and lower(p.username) = v_q))
    order by place, lower(p.full_name), p.id
    limit 6
  ) h;

  -- Counted, and the people handed out remembered (the last 60), so their photos open for this account alone.
  update public.organization_owner_searches x set
    hour_start = s.hour_start, hour_searches = s.hour_searches + 1,
    day_start = s.day_start, day_searches = s.day_searches + 1,
    shown = (select coalesce(array_agg(u.id order by u.n), '{}'::uuid[]) from (
               select t.id, max(t.n) as n from unnest(case when x.shown_at > now() - interval '1 day' then x.shown else '{}'::uuid[] end || v_ids) with ordinality as t (id, n)
               group by t.id order by max(t.n) desc limit 60
             ) u),
    shown_at = now()
  where x.account_id = v_me;
  return v_found;
end;
$$;
revoke all on function public.organization_owner_search(text) from public, anon;
grant execute on function public.organization_owner_search(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Their photos
-- -----------------------------------------------------------------------------
-- May the calling organization account read this photo of this person? Only when it is that person's own profile
-- photo, and the person is one a search handed to this account in the last day, the owner it named (the address of
-- whose photo organization_account_open() already gives it), or the person it asked to take the account over. It
-- answers yes or no about one file and one account, nothing else; upload_visible() asks it, as the reader.
create or replace function public.organization_owner_photo_visible(p_owner uuid, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_owner is not null and auth.uid() is not null
    and public.role_of(auth.uid()) = 'organization'
    and exists (select 1 from public.profiles p
                where p.id = p_owner and split_part(p.avatar_url, '/storage/v1/object/public/uploads/', 2) = p_name)
    and (
      exists (select 1 from public.organization_owner_searches s
              where s.account_id = auth.uid() and s.shown_at > now() - interval '1 day' and p_owner = any (s.shown))
      or exists (select 1 from public.organizations o where o.account_id = auth.uid() and o.owner_id = p_owner)
      or exists (select 1 from public.organization_handovers h join public.organizations o on o.id = h.organization_id
                 where o.account_id = auth.uid() and h.user_id = p_owner)
    );
$$;
revoke all on function public.organization_owner_photo_visible(uuid, text) from public, anon;
grant execute on function public.organization_owner_photo_visible(uuid, text) to authenticated, service_role;

-- Migration 80's function, word for word, with that one question added to the profile photos.
create or replace function public.upload_visible(p_name text)
returns boolean
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  marker constant text := '/storage/v1/object/public/uploads/';
  v_folder text;
  v_owner uuid;
begin
  if auth.uid() is null or p_name is null or char_length(p_name) > 1024 or p_name like '/%' or p_name like '%..%' then
    return false;
  end if;
  v_folder := split_part(p_name, '/', 1);
  if split_part(p_name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_owner := split_part(p_name, '/', 2)::uuid;
  end if;

  if v_folder = 'avatars' and (
    exists (select 1 from public.profiles p where p.id = v_owner and split_part(p.avatar_url, marker, 2) = p_name)
    or exists (select 1 from public.businesses b where split_part(b.logo_url, marker, 2) = p_name)
    or exists (select 1 from public.organizations o where split_part(o.avatar_url, marker, 2) = p_name)
    or public.organization_owner_photo_visible(v_owner, p_name)
  ) then
    return true;
  elsif v_folder = 'posts' and (
    exists (select 1 from public.feed_posts f where f.author_id = v_owner and exists (select 1 from unnest(f.images) u where split_part(u, marker, 2) = p_name))
    or exists (select 1 from public.stories s where s.author_id = v_owner and split_part(s.image_url, marker, 2) = p_name)
    or exists (select 1 from public.deals d where split_part(d.image_url, marker, 2) = p_name or strpos(d.media::text, marker || p_name || '"') > 0)
    or exists (select 1 from public.ads a where strpos(a.media::text, marker || p_name || '"') > 0)
  ) then
    return true;
  elsif v_folder = 'stories' and exists (select 1 from public.stories s where s.author_id = v_owner and split_part(s.image_url, marker, 2) = p_name) then
    return true;
  elsif v_folder = 'apartments' and exists (
    -- A listing posted from the business portal is owned by the business's owner whoever on its team posted it, so
    -- its photos can sit in a teammate's folder.
    select 1 from public.apartments a
    where (a.owner_id = v_owner or a.business_id is not null)
      and exists (select 1 from unnest(a.images) u where split_part(u, marker, 2) = p_name)
  ) then
    return true;
  elsif v_folder = 'items' and exists (select 1 from public.items i where i.seller_id = v_owner and exists (select 1 from unnest(i.images) u where split_part(u, marker, 2) = p_name)) then
    return true;
  elsif v_folder = 'roommates' and exists (select 1 from public.roommate_posts r where r.author_id = v_owner and exists (select 1 from unnest(r.images) u where split_part(u, marker, 2) = p_name)) then
    return true;
  elsif v_folder = 'events' and exists (select 1 from public.events e where split_part(e.image_url, marker, 2) = p_name) then
    return true;
  elsif v_folder = 'organizations' and (
    exists (select 1 from public.organizations o where split_part(o.avatar_url, marker, 2) = p_name)
    or exists (select 1 from public.events e where split_part(e.image_url, marker, 2) = p_name)
  ) then
    return true;
  elsif v_folder = 'messages' and exists (select 1 from public.messages m where m.sender_id = v_owner and split_part(m.image_url, marker, 2) = p_name) then
    return true;
  elsif v_folder = 'buzz' and (
    exists (select 1 from public.apartments a where exists (select 1 from unnest(a.images) u where split_part(u, marker, 2) = p_name))
    or exists (select 1 from public.items i where exists (select 1 from unnest(i.images) u where split_part(u, marker, 2) = p_name))
    or exists (select 1 from public.roommate_posts r where exists (select 1 from unnest(r.images) u where split_part(u, marker, 2) = p_name))
    or public.upload_buzz_visible(p_name)
  ) then
    return true;
  end if;

  -- Any folder: the picture of a post, listing or story shared into one of the caller's chats.
  if exists (select 1 from public.messages m where m.shared_post is not null and split_part(m.shared_post ->> 'image_url', marker, 2) = p_name) then
    return true;
  end if;
  return public.upload_staff_reader();
end;
$$;

revoke all on function public.upload_visible(text) from public, anon;
grant execute on function public.upload_visible(text) to authenticated, service_role;
