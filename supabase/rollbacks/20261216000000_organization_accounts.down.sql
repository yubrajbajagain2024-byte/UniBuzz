-- Rollback of migration 82 (20261216000000_organization_accounts.sql): every function and policy it replaced goes back
-- to its earlier text (migrations 37, 39, 43, 51, 61, 62, 64 and 75), and what it added is dropped.
--
-- What it does to data, since the earlier schema cannot hold it:
--   * Events students posted are deleted (the earlier rule has no place for an event without an organization or a feed).
--   * Reports of events are deleted (the type goes).
--   * An organization account stays an account but becomes a business account with no business: it can sign in and
--     sees nothing, which is the closed state it had before approval. Its organization's page stays, without the
--     account, the owner's acceptance, the contact details, the hours and the services.
--   * The kind 'university' becomes 'organization'.
--   * A hand-over nobody answered yet is forgotten (its table goes); an owner who already took over stays the owner.
-- Run it in one transaction with: delete from public._migrations where name = '20261216000000_organization_accounts.sql';

-- 10. Reports
delete from public.reports where target_type = 'event';
do $$
declare
  v_all text[];
begin
  select array_agg(distinct m[1] order by m[1]) into v_all
  from pg_constraint c cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
  where c.conrelid = 'public.reports'::regclass and c.conname = 'reports_target_type_check' and m[1] <> 'event';
  alter table public.reports drop constraint if exists reports_target_type_check;
  execute format('alter table public.reports add constraint reports_target_type_check check (target_type in (%s))',
                 (select string_agg(quote_literal(t), ', ' order by t) from unnest(v_all) as t));
end
$$;


create or replace function public.ts_snapshot(p_type text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s jsonb;
begin
  if p_id is null or p_type is null then
    return null;
  end if;
  if p_type = 'story' then
    return public.ts_story_snapshot(p_id);
  end if;
  if public.ts_is_anon(p_type) then
    begin
      s := public.buzz_v2_snapshot(case when p_type = 'buzz_comment' then 'buzz_reply' else p_type end, p_id);
    exception when undefined_function then
      return null;
    end;
    if s is null or jsonb_typeof(s) <> 'object' or s ->> 'entityId' is null then
      return null;
    end if;
    return s;
  end if;
  s := public.ts_public_snapshot(p_type, p_id);
  if s is not null and p_type in ('post', 'comment', 'apartment', 'item', 'roommate') and public.report_hidden_at(p_type, p_id) is not null then
    s := s || jsonb_build_object('status', 'hidden');
  end if;
  return s;
end;
$$;

create or replace function public.ts_author_of(p_type text, p_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_id is null then
    return null;
  end if;
  if p_type = 'story' then
    return (select s.author_id from public.stories s where s.id = p_id);
  end if;
  if public.ts_is_anon(p_type) then
    return public.buzz_v2_author_of(case when p_type = 'buzz_comment' then 'buzz_reply' else p_type end, p_id);
  end if;
  return public.ts_public_author_of(p_type, p_id);
end;
$$;

create or replace function public.ts_set_content_status(p_type text, p_id uuid, p_status text, p_immune boolean default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hidden timestamptz;
begin
  if public.ts_is_anon(p_type) then
    perform public.buzz_v2_set_status(case when p_type = 'buzz_comment' then 'buzz_reply' else p_type end, p_id, p_status, p_immune);
  elsif p_status = 'removed' and p_type = 'story' then
    delete from public.stories where id = p_id;
  elsif p_status = 'removed' then
    perform public.ts_public_remove(p_type, p_id);
  elsif p_status in ('hidden', 'active') and p_type in ('post', 'comment', 'apartment', 'item', 'roommate')
        and to_regclass('public.staff_audit_log') is not null then
    v_hidden := public.report_hidden_at(p_type, p_id);
    if p_status = 'hidden' and v_hidden is null then
      perform public.moderation_content_hide(p_type, p_id, 'Hidden by reports, waiting for review');
    elsif p_status = 'active' and v_hidden is not null
          and (exists (select 1 from public.report_auto_hides f where f.target_type = p_type and f.target_id = p_id and f.status = 'pending')
               or public.report_hidden_reason(p_type, p_id) = 'Hidden by reports, waiting for review') then
      perform public.staff_log('content.restore', p_type, p_id::text,
        public.moderation_content_restore(p_type, p_id) || jsonb_build_object('via', 'trust_safety'));
    end if;
  end if;
  if p_status = 'active' then
    perform public.report_auto_hide_settle(p_type, p_id, 'restored', auth.uid());
  elsif p_status in ('removed', 'deleted') then
    perform public.report_auto_hide_settle(p_type, p_id, 'deleted', auth.uid());
  end if;
end;
$$;

revoke all on function public.ts_snapshot(text, uuid), public.ts_author_of(text, uuid), public.ts_set_content_status(text, uuid, text, boolean)
  from public, anon, authenticated;
drop function if exists public.ts_event_snapshot(uuid);

-- 9. Staff

create or replace function public.events_console_events(p_filter jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text := nullif(p_filter ->> 'status', '');
  v_source text := nullif(p_filter ->> 'source', '');
  v_university uuid := nullif(p_filter ->> 'university_id', '')::uuid;
  v_q text := nullif(btrim(coalesce(p_filter ->> 'q', '')), '');
  v_offset integer := greatest(0, coalesce((p_filter ->> 'offset')::integer, 0));
  v_limit integer := least(100, greatest(1, coalesce((p_filter ->> 'limit')::integer, 50)));
  v_upcoming boolean := coalesce((p_filter ->> 'upcoming')::boolean, true);
  v_items jsonb;
  v_total integer;
  v_role text := public.ts_require_area('content.view');
  v_unis uuid[] := case when v_role = 'campus_admin' then public.staff_campus_ids(auth.uid()) else '{}'::uuid[] end;
begin
  select count(*) into v_total from public.events e
  where (v_status is null or e.status = v_status) and (v_source is null or e.source = v_source)
    and (v_university is null or e.university_id = v_university)
    and (v_role <> 'campus_admin' or e.university_id = any (v_unis))
    and (not v_upcoming or coalesce(e.ends_at, e.starts_at) >= now() - interval '1 day')
    and (v_q is null or e.tsv @@ websearch_to_tsquery('simple', v_q));
  select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) into v_items from (
    select e.id, e.title, e.starts_at, e.ends_at, e.all_day, e.location, e.category, e.image_url, e.registration_url, e.source, e.status,
      e.save_count, e.click_count, e.created_at, e.updated_at, e.university_id, u.name as university_name,
      e.organization_id, o.name as organization_name, o.verified as organization_verified, e.feed_id, f.name as feed_name
    from public.events e
    join public.universities u on u.id = e.university_id
    left join public.organizations o on o.id = e.organization_id
    left join public.event_feeds f on f.id = e.feed_id
    where (v_status is null or e.status = v_status) and (v_source is null or e.source = v_source)
      and (v_university is null or e.university_id = v_university)
    and (v_role <> 'campus_admin' or e.university_id = any (v_unis))
      and (not v_upcoming or coalesce(e.ends_at, e.starts_at) >= now() - interval '1 day')
      and (v_q is null or e.tsv @@ websearch_to_tsquery('simple', v_q))
    order by e.starts_at asc
    offset v_offset limit v_limit
  ) x;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

create or replace function public.events_console_organizations(p_filter jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_verified boolean := (p_filter ->> 'verified')::boolean;
  v_status text := nullif(p_filter ->> 'status', '');
  v_q text := nullif(btrim(coalesce(p_filter ->> 'q', '')), '');
  v_role text := public.ts_require_area('content.view');
  v_unis uuid[] := case when v_role = 'campus_admin' then public.staff_campus_ids(auth.uid()) else '{}'::uuid[] end;
begin
  return (
    select coalesce(jsonb_agg(row_to_json(x) order by x.verified, x.created_at desc), '[]'::jsonb) from (
      select o.id, o.university_id, u.name as university_name, o.name, o.kind, o.description, o.avatar_url, o.website, o.verified, o.verified_at,
        o.status, o.follower_count, o.created_at, o.created_by,
        (select p.username from public.profiles p where p.id = o.created_by) as creator_username,
        (select count(*) from public.organization_members m where m.organization_id = o.id) as members,
        (select count(*) from public.events e where e.organization_id = o.id) as events
      from public.organizations o
      join public.universities u on u.id = o.university_id
      where (v_verified is null or o.verified = v_verified) and (v_status is null or o.status = v_status)
        and (v_q is null or o.name ilike '%' || v_q || '%')
        and (v_role <> 'campus_admin' or o.university_id = any (v_unis))
      limit 200
    ) x
  );
end;
$$;

create or replace function public.events_console_set_organization(p_org uuid, p_verified boolean default null, p_status text default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.ts_require_area('content.view');
  v_old public.organizations;
  v_verified boolean;
  v_status text;
begin
  select * into v_old from public.organizations o where o.id = p_org;
  if v_old.id is null or not public.staff_can('content.view', v_old.university_id) then
    perform public.ts_fail('not_found', 'Not found');
  end if;
  v_verified := coalesce(p_verified, v_old.verified);
  v_status := coalesce(p_status, v_old.status);
  if v_status not in ('active', 'hidden') then
    perform public.ts_fail('validation_failed', 'Unknown status.');
  end if;
  perform set_config('app.events_console', 'on', true);
  update public.organizations set verified = v_verified,
    verified_at = case when v_verified and not v_old.verified then now() when v_verified then verified_at else null end,
    verified_by = case when v_verified and not v_old.verified then auth.uid() when v_verified then verified_by else null end,
    status = v_status
  where id = p_org;
  if v_verified and not v_old.verified then
    update public.events set status = 'scheduled' where organization_id = p_org and status = 'pending';
  elsif v_old.verified and not v_verified then
    update public.events set status = 'pending' where organization_id = p_org and status in ('scheduled', 'cancelled');
  end if;
  perform public.ts_audit(auth.uid(), v_role, 'organization.' || case when v_verified <> v_old.verified then (case when v_verified then 'verify' else 'unverify' end) else v_status end,
    'organization', p_org::text, null, null, null, nullif(btrim(coalesce(p_note, '')), ''), jsonb_build_object('name', v_old.name, 'verified', v_verified, 'status', v_status));
  return jsonb_build_object('id', p_org, 'verified', v_verified, 'status', v_status);
end;
$$;


-- 8. Events
delete from public.events where source = 'student';
drop trigger if exists ts_guard_write on public.events;

create or replace function public.events_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_verified boolean;
begin
  new.title := btrim(new.title);
  new.updated_at := now();
  if v_me is null or public.events_console_write() then
    return new;
  end if;
  if new.organization_id is null then
    raise exception 'An event belongs to an organization.' using errcode = '22023';
  end if;
  select o.verified, o.university_id into v_verified, new.university_id from public.organizations o where o.id = new.organization_id;
  new.source := 'organization';
  new.feed_id := null;
  new.external_uid := null;
  if tg_op = 'INSERT' then
    new.created_by := v_me;
    new.created_at := now();
    new.save_count := 0;
    new.click_count := 0;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.save_count := old.save_count;
    new.click_count := old.click_count;
  end if;
  -- Members choose between scheduled and cancelled; the rest is the server's: pending until the organization is
  -- verified, and hidden stays hidden once staff hid it.
  if tg_op = 'UPDATE' and old.status = 'hidden' then
    new.status := 'hidden';
  elsif not coalesce(v_verified, false) then
    new.status := 'pending';
  elsif new.status not in ('scheduled', 'cancelled') then
    new.status := 'scheduled';
  end if;
  if new.image_url is not null and (tg_op = 'INSERT' or new.image_url is distinct from old.image_url) and not public.own_upload_ok(new.image_url, v_me, 'events') then
    raise exception 'Upload the photo first.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop policy if exists "events_read" on public.events;
create policy "events_read" on public.events for select
  using (
    (status in ('scheduled', 'cancelled') and (organization_id is null or exists (select 1 from public.organizations o where o.id = organization_id and o.status = 'active')))
    or public.organization_can_edit(organization_id)
    or (select public.events_staff())
  );
drop policy if exists "events_write_member" on public.events;
create policy "events_write_member" on public.events for insert to authenticated
  with check (public.organization_can_edit(organization_id) and (select public.student_side_ok()));
drop policy if exists "events_update_member" on public.events;
create policy "events_update_member" on public.events for update to authenticated
  using (public.organization_can_edit(organization_id)) with check (public.organization_can_edit(organization_id));
drop policy if exists "events_delete_member" on public.events;
create policy "events_delete_member" on public.events for delete to authenticated
  using (public.organization_can_edit(organization_id));

drop index if exists public.events_author_idx;
alter table public.events drop constraint if exists events_author_check;
alter table public.events drop constraint if exists events_needs_organization_check;
alter table public.events add constraint events_needs_organization_check check (source = 'feed' or organization_id is not null);
alter table public.events drop constraint if exists events_source_check;
alter table public.events add constraint events_source_check check (source in ('feed', 'organization'));
alter table public.events drop column if exists author_id;

drop policy if exists organizations_account_scope on public.organizations;

-- 7. What an organization account was kept out of
drop trigger if exists buzz_poll_votes_block_business on public.buzz_poll_votes;
drop trigger if exists conversation_members_skip_organization on public.conversation_members;
drop function if exists public.conversation_members_skip_organization();
drop trigger if exists conversations_block_organization on public.conversations;
drop function if exists public.conversations_block_organization();
do $$
declare
  t text;
begin
  foreach t in array array['apartments', 'roommate_posts', 'items', 'saved_listings', 'profile_classes', 'course_groups'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_no_organization_session', t);
      execute format('drop trigger if exists %I on public.%I', t || '_block_organization', t);
    end if;
  end loop;
end $$;
drop function if exists public.block_organization_explore_writes();
drop function if exists public.block_organization_saved_listings();
-- Orbit by address: the reading organizations' write block.
do $$
declare
  t text;
begin
  foreach t in array array['feed_posts', 'post_comments', 'post_likes', 'post_comment_votes', 'stories', 'story_likes'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_block_organization_orbit', t);
    end if;
  end loop;
end $$;
drop function if exists public.block_organization_orbit_writes();
drop trigger if exists organization_email_guard on auth.users;
drop trigger if exists organization_email_change_guard on auth.users;
drop function if exists public.organization_email_guard();

-- 6. The organization account's own functions
drop function if exists public.organization_handovers_mine();
drop function if exists public.organization_handover_respond(uuid, boolean);
drop function if exists public.organization_handover_settle(uuid);
drop function if exists public.events_console_handover(uuid, boolean, text);
drop function if exists public.organization_owner_respond(uuid, boolean);
drop function if exists public.organization_account_set_owner(text);
drop function if exists public.organization_account_save(jsonb);
drop function if exists public.organization_account_open();
drop function if exists public.organization_invite_owner(uuid);

-- 5. The organization's row
drop trigger if exists profiles_keep_organization on public.profiles;
drop function if exists public.profiles_keep_organization();
drop trigger if exists organizations_sync_profile on public.organizations;
drop function if exists public.organizations_sync_profile();

create or replace function public.organization_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role from public.organization_members m where m.organization_id = p_org and m.user_id = auth.uid();
$$;

create or replace function public.organizations_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  if v_me is null or public.events_console_write() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := v_me;
    new.verified := false;
    new.verified_at := null;
    new.verified_by := null;
    new.status := 'active';
    new.follower_count := 0;
    new.created_at := now();
    -- The creator's own campus: an organization lives where its owner studies.
    select p.university_id into new.university_id from public.profiles p where p.id = v_me;
    if new.university_id is null then
      raise exception 'Join a campus before creating an organization.' using errcode = '22023';
    end if;
  else
    new.university_id := old.university_id;
    new.verified := old.verified;
    new.verified_at := old.verified_at;
    new.verified_by := old.verified_by;
    new.status := old.status;
    new.follower_count := old.follower_count;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  -- The picture must be the caller's own upload in the organizations folder (migration 60's rule for a post's photos).
  if new.avatar_url is not null and (tg_op = 'INSERT' or new.avatar_url is distinct from old.avatar_url) and not public.own_upload_ok(new.avatar_url, v_me, 'organizations') then
    raise exception 'Upload the picture first.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.organization_members_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('DELETE', 'UPDATE') and old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (select 1 from public.organization_members m where m.organization_id = old.organization_id and m.user_id <> old.user_id and m.role = 'owner')
     -- Not while the organization or the person is being deleted (the cascade must go through).
     and exists (select 1 from public.organizations o where o.id = old.organization_id)
     and exists (select 1 from public.profiles p where p.id = old.user_id) then
    raise exception 'An organization needs at least one owner.' using errcode = '22023';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and public.is_business_account(new.user_id) then
    raise exception 'Only students can be members.' using errcode = '22023';
  end if;
  return coalesce(new, old);
end;
$$;


-- 4. Sign-up

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_email text := lower(btrim(coalesce(new.email::text, '')));
  v_name text;
  v_business boolean := coalesce(v_meta ->> 'account_type', '') = 'business';
  v_role text := 'student';
  v_business_id uuid;
  v_campus uuid;
begin
  v_name := coalesce(
    nullif(v_meta ->> 'full_name', ''),
    nullif(v_meta ->> 'name', ''),
    split_part(v_email, '@', 1)
  );
  if v_business then
    v_role := case when coalesce(v_meta ->> 'business_invite', '') <> '' then 'business_staff' else 'business_owner' end;
  end if;

  perform set_config('app.role_change', 'on', true);
  insert into public.profiles (id, full_name, avatar_url, university_id, role)
  values (
    new.id,
    v_name,
    v_meta ->> 'avatar_url',
    case when v_business then null else public.university_for_email(new.email) end,
    v_role
  )
  on conflict (id) do nothing;

  if v_role = 'business_owner' then
    if (v_meta ->> 'business_university_id') ~ '^[0-9a-fA-F-]{36}$' then
      select id into v_campus from public.universities where id = (v_meta ->> 'business_university_id')::uuid;
    end if;
    insert into public.businesses (owner_id, name, category, website, phone, contact_email, city, university_ids)
    values (
      new.id,
      coalesce(nullif(left(btrim(v_meta ->> 'business_name'), 120), ''), v_name || '''s business'),
      case when public.business_category_ok(v_meta ->> 'business_category') then v_meta ->> 'business_category' else 'other' end,
      nullif(left(btrim(v_meta ->> 'business_website'), 300), ''),
      nullif(left(btrim(v_meta ->> 'business_phone'), 40), ''),
      nullif(v_email, ''),
      nullif(left(btrim(v_meta ->> 'business_city'), 120), ''),
      case when v_campus is null then '{}'::uuid[] else array[v_campus] end
    )
    returning id into v_business_id;
    insert into public.business_members (user_id, business_id, role) values (new.id, v_business_id, 'owner')
    on conflict (user_id) do nothing;
  elsif v_role = 'business_staff' and (to_jsonb(new) ->> 'email_confirmed_at') is not null then
    -- A project that confirms addresses at sign-up (no confirmation email): the address is confirmed already.
    perform public.business_claim_invite(new.id, new.email, v_meta, (to_jsonb(new) ->> 'created_at')::timestamptz);
  end if;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- The sign-up rule of migration 39: university addresses, a business sign-up, an invited member of staff.
do $$
declare
  v_staff text := case
    when to_regclass('public.staff_invites') is not null
      then ' and not exists (select 1 from public.staff_invites si where si.email = lower(btrim(coalesce(new.email::text, ''''))))'
    else ''
  end;
begin
  execute $f$
create or replace function public.enforce_university_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $body$
begin
  if public.university_for_email(new.email) is null
     and coalesce(new.raw_user_meta_data ->> 'account_type', '') <> 'business'$f$ || v_staff || $f$ then
    raise exception 'Please sign up with your university email address (for example you@txstate.edu).'
      using errcode = 'P0001';
  end if;
  return new;
end;
$body$;
$f$;
end $$;

-- 3. Who is an organization account

create or replace function public.student_side_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_business_account(auth.uid());
$$;

create or replace function public.block_business_social_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_business_account(auth.uid()) then
    raise exception 'Business accounts post listings and deals from the business portal; the student side is for students.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.verified_university(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select public.university_for_email(u.email)
  from auth.users u
  where u.id = p_user
    and u.email_confirmed_at is not null
    and not public.is_business_account(u.id);
$$;
revoke all on function public.verified_university(uuid) from public, anon, authenticated;

-- A part of a profile: migration 37's text, which asked nothing about organization accounts.
create or replace function public.can_view_profile_section(p_owner uuid, p_section text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_owner is null then false
    when auth.uid() is not null and auth.uid() = p_owner then true
    when public.is_blocked_either_way(p_owner) then false
    else coalesce((
      select case s.v
        when 'public' then true
        when 'friends' then public.are_friends(auth.uid(), p_owner)
        else false
      end
      from (
        select case p_section
          when 'classes' then p.classes_visibility
          when 'saved' then p.saved_visibility
          when 'liked' then p.liked_visibility
          when 'listings' then p.listings_visibility
        end as v
        from public.profiles p
        where p.id = p_owner
      ) s
    ), false)
  end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['post_likes', 'post_comments', 'post_comment_votes', 'saved_listings', 'post_views',
                           'story_likes', 'story_views', 'reports', 'follows', 'messages'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_block_hidden_organization', t);
    end if;
  end loop;
end $$;
drop function if exists public.block_hidden_organization_writes();
drop function if exists public.organization_target_visible(text, uuid);
-- The announcement to open screens, and who may listen to it.
drop trigger if exists organizations_announce_visibility on public.organizations;
drop function if exists public.organizations_announce_visibility();
do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists "organization_visibility_select" on realtime.messages;
  end if;
end
$$;
drop function if exists public.organization_visibility_listener();
drop policy if exists feed_posts_organization_scope on public.feed_posts;
drop policy if exists post_comments_organization_scope on public.post_comments;
do $$
begin
  if to_regclass('public.stories') is not null then
    drop policy if exists stories_organization_scope on public.stories;
  end if;
end $$;
drop function if exists public.organization_author_visible(uuid);
drop policy if exists "profiles_organization_scope" on public.profiles;
drop function if exists public.organization_profile_visible(uuid);
drop function if exists public.organization_account_closed(uuid);
drop function if exists public.organization_owner_eligible(uuid);
drop function if exists public.explore_side_ok();
drop function if exists public.organization_orbit_ok(uuid);

-- 2. The organization's details (a hand-over nobody answered goes with its table)
drop table if exists public.organization_handover_asks;
drop table if exists public.organization_handovers;
drop index if exists public.organizations_owner_idx;
drop index if exists public.organizations_account_once;
alter table public.organizations drop constraint if exists organizations_services_check;
alter table public.organizations drop constraint if exists organizations_hours_check;
alter table public.organizations drop constraint if exists organizations_contact_check;
alter table public.organizations drop constraint if exists organizations_owner_status_check;
alter table public.organizations
  drop column if exists account_id, drop column if exists owner_id, drop column if exists owner_status,
  drop column if exists owner_invited_at, drop column if exists owner_invites, drop column if exists contact_email,
  drop column if exists phone, drop column if exists address, drop column if exists hours, drop column if exists services;
do $$
begin
  perform set_config('app.events_console', 'on', true);
  update public.organizations set kind = 'organization' where kind = 'university';
  perform set_config('app.events_console', '', true);
end $$;
alter table public.organizations drop constraint if exists organizations_kind_check;
alter table public.organizations add constraint organizations_kind_check check (kind in ('club', 'department', 'organization'));

-- 1. The role: an organization account becomes a business account with no business (closed, as before approval).
do $$
begin
  perform set_config('app.role_change', 'on', true);
  update public.profiles set role = 'business_staff' where role = 'organization';
  perform set_config('app.role_change', '', true);
end $$;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('student', 'business_owner', 'business_staff', 'admin'));

notify pgrst, 'reload schema';
