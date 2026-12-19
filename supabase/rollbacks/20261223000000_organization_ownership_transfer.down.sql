-- Rollback of migration 89 (20261223000000_organization_ownership_transfer.sql): the hand-over as migration 82 had it.
--
-- A change of owner that is waiting ends here without a word: its people agreed to steps (the owner's password, the
-- organization's code) that 82's functions do not ask for, so none of it may be finished under the older rules. Tell
-- them by hand if any waits (select organization_id, user_id from public.organization_handovers). The audit log keeps
-- every row this migration wrote. Run it before 82's own rollback. Then: notify pgrst, 'reload schema'.
--
-- An account that a change of owner closed under 89 is no longer closed by anything here: its record goes with
-- organization_account_access. Such an account has no password (89 removed it) until someone resets it through its
-- address, and nothing asks its owner any more. Look before rolling back on a database where an owner changed
-- (select account_id, organization_id, approved_at from public.organization_account_access).

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'organization-transfers-sweep';
  end if;
end;
$$;

delete from public.organization_handovers;

-- The account after a change of owner (89's section 6): the triggers on Auth's table and the policies first, then the
-- functions of migrations 82 and 88 that asked about a closed session, word for word, then the rest.
do $$
begin
  if to_regclass('auth.users') is not null then
    execute 'drop trigger if exists organization_password_changed on auth.users';
    execute 'drop trigger if exists organization_account_keep on auth.users';
  end if;
end $$;
drop function if exists public.organization_account_keep();
drop policy if exists "objects_organization_shut_delete" on storage.objects;
drop policy if exists notifications_organization_shut on public.notifications;
drop policy if exists device_push_tokens_organization_shut on public.device_push_tokens;
drop trigger if exists organizations_block_shut_account on public.organizations;
drop function if exists public.organizations_block_shut_account();

create or replace function public.student_side_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_business_account(auth.uid()) and not public.organization_account_closed(auth.uid());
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
  if public.organization_account_closed(auth.uid()) then
    raise exception 'Your organization''s account opens once its owner accepted and UniBuzz staff approved it.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.organization_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select 'owner' from public.organizations o where o.id = p_org and o.account_id = auth.uid()),
    (select m.role from public.organization_members m where m.organization_id = p_org and m.user_id = auth.uid())
  );
$$;

create or replace function public.organization_upload_ok(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and p_bucket = 'uploads'
    and array_length(storage.foldername(p_name), 1) = 2
    and (storage.foldername(p_name))[1] = 'organizations'
    and (storage.foldername(p_name))[2] = auth.uid()::text
    and public.role_of(auth.uid()) = 'organization'
    and public.account_confirmed(auth.uid())
    and (select count(*) from storage.objects o
         where o.bucket_id = 'uploads' and o.name like 'organizations/' || auth.uid()::text || '/%') < 20;
$$;

drop function if exists public.organization_accounts_to_open();
drop function if exists public.organization_account_approve(uuid, text);
drop function if exists public.organization_account_code();
drop function if exists public.organization_account_shut(uuid, uuid);
drop function if exists public.organization_password_changed();
drop function if exists public.organization_session_shut();
drop function if exists public.organization_account_unapproved(uuid);
drop function if exists public.organization_password_typed_since(timestamptz);
drop function if exists public.organization_password_print(uuid);
drop table if exists public.organization_account_access;

drop function if exists public.organization_transfer_start(uuid, text);
drop function if exists public.organization_transfer_approve(uuid);
drop function if exists public.organization_transfer_code_request();
drop function if exists public.organization_transfer_code_confirm(text);
drop function if exists public.organization_transfer_accept(uuid);
drop function if exists public.organization_transfer_cancel(uuid);
drop function if exists public.organization_transfers_sweep();
drop function if exists public.organization_transfer_begin(uuid, text, text);
drop function if exists public.organization_transfer_check(uuid);
drop function if exists public.organization_transfer_end(uuid, text, text, uuid, text, text);
drop function if exists public.organization_transfer_tell(uuid, text, uuid, text);
drop function if exists public.organization_transfer_audit(uuid, text, uuid, text, text, jsonb);
drop function if exists public.organization_transfer_step(public.organization_handovers);
drop function if exists public.organization_transfer_may_own(uuid);
drop function if exists public.organization_owner_cannot_approve(uuid);
drop function if exists public.organization_person_deactivated(uuid);
drop function if exists public.organization_recent_password();

alter table public.organization_handovers
  drop constraint if exists organization_handovers_order_check,
  drop constraint if exists organization_handovers_staff_reason_check,
  drop constraint if exists organization_handovers_release_cause_check,
  drop constraint if exists organization_handovers_released_as_check,
  drop constraint if exists organization_handovers_started_as_check;
drop index if exists public.organization_handovers_id_key;
alter table public.organization_handovers
  drop column if exists code_verified_at,
  drop column if exists code_attempts,
  drop column if exists code_requests,
  drop column if exists code_requested_at,
  drop column if exists release_reason,
  drop column if exists release_cause,
  drop column if exists released_as,
  drop column if exists expires_at,
  drop column if exists owner_was,
  drop column if exists started_as,
  drop column if exists started_by,
  drop column if exists id;

-- Migration 82's functions, word for word.
create or replace function public.organization_email_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campus uuid;
  v_asked text := nullif(btrim(coalesce(to_jsonb(new) ->> 'email_change', '')), '');
begin
  if coalesce(current_setting('app.organization_email', true), '') = 'on'
     or public.role_of(new.id) is distinct from 'organization' then
    return new;
  end if;
  select coalesce((select o.university_id from public.organizations o where o.account_id = new.id),
                  (select p.university_id from public.profiles p where p.id = new.id)) into v_campus;
  if v_campus is null or public.university_for_email(old.email::text) is distinct from v_campus then
    return new;
  end if;
  if lower(coalesce(new.email::text, '')) is distinct from lower(coalesce(old.email::text, ''))
     and public.university_for_email(new.email::text) is distinct from v_campus then
    raise exception 'An organization''s university email can only change to another address at its own university.'
      using errcode = 'P0001';
  end if;
  if v_asked is not null and lower(v_asked) is distinct from lower(coalesce(to_jsonb(old) ->> 'email_change', ''))
     and public.university_for_email(v_asked) is distinct from v_campus then
    raise exception 'An organization''s university email can only change to another address at its own university.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.organization_email_guard() from public, anon, authenticated;

create or replace function public.organization_account_open()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
begin
  if v_me is null or public.role_of(v_me) <> 'organization' then
    return null;
  end if;
  select * into o from public.organizations x where x.account_id = v_me;
  if o.id is not null and public.account_confirmed(v_me) then
    perform public.organization_invite_owner(o.id);
    select * into o from public.organizations x where x.id = o.id;
  end if;
  return jsonb_build_object(
    'organization', case when o.id is null then null else to_jsonb(o) end,
    'owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
              from public.profiles p where p.id = o.owner_id),
    'open', not public.organization_account_closed(v_me),
    'orbit', public.organization_orbit_ok(v_me),
    'email', (select u.email::text from auth.users u where u.id = v_me),
    'next_owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url, 'invited_at', h.invited_at,
                                             'accepted', h.accepted_at is not null, 'released', h.released_at is not null)
                   from public.organization_handovers h join public.profiles p on p.id = h.user_id where h.organization_id = o.id),
    'signup', (select jsonb_build_object(
                 'name', u.raw_user_meta_data ->> 'organization_name', 'kind', u.raw_user_meta_data ->> 'organization_kind',
                 'about', u.raw_user_meta_data ->> 'organization_about', 'website', u.raw_user_meta_data ->> 'organization_website',
                 'phone', u.raw_user_meta_data ->> 'organization_phone', 'address', u.raw_user_meta_data ->> 'organization_address',
                 'owner', u.raw_user_meta_data ->> 'organization_owner', 'services', u.raw_user_meta_data -> 'organization_services',
                 'university_id', (select p.university_id from public.profiles p where p.id = v_me))
               from auth.users u where u.id = v_me)
  );
end;
$$;
revoke all on function public.organization_account_open() from public, anon;
grant execute on function public.organization_account_open() to authenticated;

create or replace function public.organization_account_set_owner(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  v_owner uuid;
  v_name text := ltrim(btrim(coalesce(p_username, '')), '@');
  v_asked uuid;
  v_flag text := current_setting('app.events_console', true);
begin
  if v_me is null or public.role_of(v_me) <> 'organization' or not public.account_confirmed(v_me) then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  select * into o from public.organizations x where x.account_id = v_me;
  if o.id is null then
    raise exception 'Finish your organization''s details first.' using errcode = '22023';
  end if;
  if o.verified and o.owner_status <> 'accepted' then
    raise exception 'A verified organization''s owner is changed by UniBuzz staff.' using errcode = '22023';
  end if;
  select h.user_id into v_asked from public.organization_handovers h where h.organization_id = o.id;
  if v_name = '' then
    -- Withdrawn: the person asked finds no invitation any more. When it was asked stays (organization_handover_asks),
    -- for the hour's limit.
    delete from public.organization_handovers where organization_id = o.id;
    return jsonb_build_object('owner_id', o.owner_id, 'owner_status', o.owner_status, 'next_owner_id', null);
  end if;
  select p.id into v_owner from public.profiles p
  where lower(p.username) = lower(v_name) and public.organization_owner_eligible(p.id);
  if v_owner is null then
    raise exception 'No verified student or staff account has that username.' using errcode = '22023';
  end if;

  if o.verified then
    -- The hand-over of an open account.
    if v_owner = o.owner_id then
      raise exception 'That person already runs this account.' using errcode = '22023';
    end if;
    if v_owner is not distinct from v_asked then
      return jsonb_build_object('owner_id', o.owner_id, 'owner_status', o.owner_status, 'next_owner_id', v_owner);
    end if;
    if exists (select 1 from public.organization_handover_asks a
               where a.organization_id = o.id and a.asked_at > now() - interval '1 hour') then
      raise exception 'You asked someone to take the account over less than an hour ago. Try again later.' using errcode = '22023';
    end if;
    insert into public.organization_handovers (organization_id, user_id) values (o.id, v_owner)
    on conflict (organization_id) do update set user_id = excluded.user_id, invited_at = now(),
      accepted_at = null, released_at = null, released_by = null;
    insert into public.organization_handover_asks (organization_id, asked_at) values (o.id, now())
    on conflict (organization_id) do update set asked_at = excluded.asked_at;
    perform public.notify(v_owner, null, 'system', o.name || ' asks you to run its account',
      'Accept only if you now answer for this organization on UniBuzz: once its owner agrees too, your name replaces theirs on its profile and events.',
      '/organizations/' || o.id::text, jsonb_build_object('event', 'organization_handover_invite', 'organizationId', o.id),
      'organization-handover:' || o.id::text);
    if o.owner_id is not null then
      perform public.notify(o.owner_id, null, 'system', o.name || ' asks to hand its account to someone else',
        'Nothing changes unless you agree. Accept to hand it over, or decline to stay its owner.',
        '/organizations/' || o.id::text, jsonb_build_object('event', 'organization_handover_started', 'organizationId', o.id),
        'organization-handover-notice:' || o.id::text);
    end if;
    return jsonb_build_object('owner_id', o.owner_id, 'owner_status', o.owner_status, 'next_owner_id', v_owner);
  end if;

  if v_owner = o.owner_id and o.owner_status in ('invited', 'accepted') then
    return jsonb_build_object('owner_id', v_owner, 'owner_status', o.owner_status, 'next_owner_id', null);
  end if;
  if o.owner_invites >= 5 then
    raise exception 'You have named an owner five times. Write to UniBuzz support to change it again.' using errcode = '22023';
  end if;
  perform set_config('app.events_console', 'on', true);
  if o.owner_id is not null then
    delete from public.organization_members where organization_id = o.id and user_id = o.owner_id;
  end if;
  update public.organizations set owner_id = v_owner, owner_status = 'invited', owner_invited_at = null where id = o.id;
  perform set_config('app.events_console', coalesce(v_flag, ''), true);
  delete from public.organization_handovers where organization_id = o.id;
  perform public.organization_invite_owner(o.id);
  return jsonb_build_object('owner_id', v_owner, 'owner_status', 'invited', 'next_owner_id', null);
end;
$$;
revoke all on function public.organization_account_set_owner(text) from public, anon;
grant execute on function public.organization_account_set_owner(text) to authenticated;

create or replace function public.organization_owner_respond(p_org uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  v_flag text := current_setting('app.events_console', true);
begin
  select * into o from public.organizations x where x.id = p_org;
  if v_me is null or o.id is null or o.account_id is null or o.owner_id is distinct from v_me or o.owner_status not in ('invited', 'accepted') then
    raise exception 'That invitation is not available.' using errcode = '42501';
  end if;
  if coalesce(p_accept, false) then
    if not public.organization_owner_eligible(v_me) then
      raise exception 'Only a verified student or staff account can own an organization.' using errcode = '42501';
    end if;
    perform set_config('app.events_console', 'on', true);
    update public.organizations set owner_status = 'accepted' where id = p_org;
    insert into public.organization_members (organization_id, user_id, role) values (p_org, v_me, 'owner')
    on conflict (organization_id, user_id) do update set role = 'owner';
    perform set_config('app.events_console', coalesce(v_flag, ''), true);
    perform public.notify(o.account_id, v_me, 'system', 'Your owner accepted',
      case when o.verified then 'Your organization is open again.' else 'UniBuzz staff now review your organization.' end,
      '/organization', jsonb_build_object('event', 'organization_owner_accepted', 'organizationId', p_org), 'organization-owner-reply:' || p_org::text);
    return jsonb_build_object('owner_status', 'accepted');
  end if;
  perform set_config('app.events_console', 'on', true);
  delete from public.organization_handovers where organization_id = p_org;
  delete from public.organization_members where organization_id = p_org and user_id = v_me;
  update public.organizations set owner_status = 'declined', verified = false, verified_at = null, verified_by = null where id = p_org;
  if o.verified then
    update public.events set status = 'pending' where organization_id = p_org and status in ('scheduled', 'cancelled');
  end if;
  perform set_config('app.events_console', coalesce(v_flag, ''), true);
  perform public.notify(o.account_id, v_me, 'system', 'Your owner declined',
    'Name another verified student or staff member as your organization''s owner.',
    '/organization', jsonb_build_object('event', 'organization_owner_declined', 'organizationId', p_org), 'organization-owner-reply:' || p_org::text);
  return jsonb_build_object('owner_status', 'declined');
end;
$$;
revoke all on function public.organization_owner_respond(uuid, boolean) from public, anon;
grant execute on function public.organization_owner_respond(uuid, boolean) to authenticated;

create or replace function public.organization_handover_settle(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.organizations;
  h public.organization_handovers;
  v_flag text := current_setting('app.events_console', true);
begin
  select * into o from public.organizations x where x.id = p_org;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if o.id is null or h.organization_id is null then
    return jsonb_build_object('status', 'none');
  end if;
  if h.accepted_at is null or h.released_at is null then
    perform public.notify(o.account_id, null, 'system', 'One more answer for your hand-over',
      case when h.accepted_at is null then 'Your owner''s side agreed. The person you asked has not answered yet.'
           else 'The person you asked accepted. Your owner has not agreed yet; UniBuzz staff can agree for an owner who cannot be reached.' end,
      '/organization', jsonb_build_object('event', 'organization_handover_waiting', 'organizationId', p_org,
                                          'awaiting', case when h.accepted_at is null then 'incoming' else 'current' end),
      'organization-handover-reply:' || p_org::text);
    return jsonb_build_object('status', case when h.accepted_at is null then 'waiting_incoming' else 'waiting_current' end);
  end if;
  delete from public.organization_handovers where organization_id = p_org;
  if not public.organization_owner_eligible(h.user_id) then
    perform public.notify(o.account_id, null, 'system', 'The hand-over could not happen',
      'The person you asked can no longer own an organization. Your owner stays the same.',
      '/organization', jsonb_build_object('event', 'organization_handover_declined', 'organizationId', p_org), 'organization-handover-reply:' || p_org::text);
    return jsonb_build_object('status', 'declined');
  end if;
  perform set_config('app.events_console', 'on', true);
  if o.owner_id is not null then
    delete from public.organization_members where organization_id = p_org and user_id = o.owner_id;
  end if;
  update public.organizations set owner_id = h.user_id, owner_status = 'accepted' where id = p_org;
  insert into public.organization_members (organization_id, user_id, role) values (p_org, h.user_id, 'owner')
  on conflict (organization_id, user_id) do update set role = 'owner';
  perform set_config('app.events_console', coalesce(v_flag, ''), true);
  perform public.notify(o.account_id, h.user_id, 'system', 'Your account has a new owner',
    'Their name now shows on your profile and events.',
    '/organization', jsonb_build_object('event', 'organization_handover_accepted', 'organizationId', p_org), 'organization-handover-reply:' || p_org::text);
  perform public.notify(h.user_id, null, 'system', 'You now run ' || o.name,
    'Your name shows on its profile and events, and you answer for its account.',
    '/organizations/' || p_org::text, jsonb_build_object('event', 'organization_handover_yours', 'organizationId', p_org), 'organization-handover:' || p_org::text);
  if o.owner_id is not null then
    perform public.notify(o.owner_id, null, 'system', o.name || ' is now run by someone else',
      'You no longer answer for it on UniBuzz.',
      '/organizations/' || p_org::text, jsonb_build_object('event', 'organization_handover_done', 'organizationId', p_org), 'organization-handover-done:' || p_org::text);
  end if;
  return jsonb_build_object('status', 'handed_over');
end;
$$;
revoke all on function public.organization_handover_settle(uuid) from public, anon, authenticated;

create or replace function public.organization_handover_respond(p_org uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  h public.organization_handovers;
  v_side text;
begin
  select * into o from public.organizations x where x.id = p_org;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  v_side := case when v_me is null or o.id is null or o.account_id is null or h.organization_id is null then null
                 when h.user_id = v_me then 'incoming'
                 when o.owner_id = v_me and o.owner_status = 'accepted' then 'current' end;
  if v_side is null then
    raise exception 'That request is not available.' using errcode = '42501';
  end if;
  if not coalesce(p_accept, false) then
    delete from public.organization_handovers where organization_id = p_org;
    perform public.notify(o.account_id, v_me, 'system', 'The hand-over was declined',
      case when v_side = 'incoming' then 'The person you asked declined. Your organization''s owner stays the same. You can ask someone else.'
           else 'Your organization''s owner declined to hand the account over. It stays with them.' end,
      '/organization', jsonb_build_object('event', 'organization_handover_declined', 'organizationId', p_org, 'by', v_side), 'organization-handover-reply:' || p_org::text);
    if v_side = 'current' then
      perform public.notify(h.user_id, null, 'system', o.name || ' is not being handed over',
        'Its owner declined, so nothing changes for you.',
        '/organizations/' || p_org::text, jsonb_build_object('event', 'organization_handover_off', 'organizationId', p_org), 'organization-handover:' || p_org::text);
    end if;
    return jsonb_build_object('status', 'declined', 'side', v_side);
  end if;
  if v_side = 'incoming' then
    if not public.organization_owner_eligible(v_me) then
      raise exception 'Only a verified student or staff account can own an organization.' using errcode = '42501';
    end if;
    update public.organization_handovers set accepted_at = coalesce(accepted_at, now()) where organization_id = p_org;
  else
    update public.organization_handovers set released_at = coalesce(released_at, now()), released_by = v_me where organization_id = p_org;
  end if;
  return public.organization_handover_settle(p_org) || jsonb_build_object('side', v_side);
end;
$$;
revoke all on function public.organization_handover_respond(uuid, boolean) from public, anon;
grant execute on function public.organization_handover_respond(uuid, boolean) to authenticated;

create or replace function public.organization_handovers_mine()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'name', o.name, 'kind', o.kind, 'avatar_url', o.avatar_url, 'invited_at', h.invited_at,
           'side', case when h.user_id = auth.uid() then 'incoming' else 'current' end,
           'accepted', h.accepted_at is not null, 'released', h.released_at is not null,
           'next_owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
                          from public.profiles p where p.id = h.user_id))
                            order by h.invited_at desc), '[]'::jsonb)
  from public.organization_handovers h
  join public.organizations o on o.id = h.organization_id
  where o.status = 'active' and o.account_id is not null
    and (h.user_id = auth.uid() or (o.owner_id = auth.uid() and o.owner_status = 'accepted'));
$$;
revoke all on function public.organization_handovers_mine() from public, anon;
grant execute on function public.organization_handovers_mine() to authenticated;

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
  v_handover boolean := (p_filter ->> 'handover')::boolean;
  v_role text := public.ts_require_area('content.view');
  v_unis uuid[] := case when v_role = 'campus_admin' then public.staff_campus_ids(auth.uid()) else '{}'::uuid[] end;
begin
  return (
    select coalesce(jsonb_agg(row_to_json(x) order by x.verified, x.created_at desc), '[]'::jsonb) from (
      select o.id, o.university_id, u.name as university_name, o.name, o.kind, o.description, o.avatar_url, o.website, o.verified, o.verified_at,
        o.status, o.follower_count, o.created_at, o.created_by,
        (select p.username from public.profiles p where p.id = o.created_by) as creator_username,
        (select count(*) from public.organization_members m where m.organization_id = o.id) as members,
        (select count(*) from public.events e where e.organization_id = o.id) as events,
        o.account_id, (select p.username from public.profiles p where p.id = o.account_id) as account_username,
        (select a.email::text from auth.users a where a.id = o.account_id) as account_email,
        (select (to_jsonb(a) ->> 'email_confirmed_at') is not null from auth.users a where a.id = o.account_id) as account_confirmed,
        o.contact_email, o.phone, o.address, o.hours, o.services,
        o.owner_id, o.owner_status,
        (select p.username from public.profiles p where p.id = o.owner_id) as owner_username,
        (select p.full_name from public.profiles p where p.id = o.owner_id) as owner_name,
        case when o.account_id is not null then public.organization_orbit_ok(o.account_id) end as account_orbit,
        (select p.username from public.organization_handovers h join public.profiles p on p.id = h.user_id where h.organization_id = o.id) as next_owner_username,
        (select h.accepted_at is not null from public.organization_handovers h where h.organization_id = o.id) as handover_accepted,
        (select h.released_at is not null from public.organization_handovers h where h.organization_id = o.id) as handover_released
      from public.organizations o
      join public.universities u on u.id = o.university_id
      where (v_verified is null or o.verified = v_verified) and (v_status is null or o.status = v_status)
        and (v_q is null or o.name ilike '%' || v_q || '%')
        and (v_handover is null or v_handover = exists (select 1 from public.organization_handovers h where h.organization_id = o.id))
        and (v_role <> 'campus_admin' or o.university_id = any (v_unis))
      order by o.verified, o.created_at desc
      limit 200
    ) x
  );
end;
$$;

create or replace function public.events_console_handover(p_org uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.ts_require_area('content.view');
  o public.organizations;
  h public.organization_handovers;
  v_result jsonb;
begin
  select * into o from public.organizations x where x.id = p_org;
  if o.id is null or not public.staff_can('content.view', o.university_id) then
    perform public.ts_fail('not_found', 'Not found');
  end if;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if h.organization_id is null then
    perform public.ts_fail('validation_failed', 'This organization has no hand-over waiting.');
  end if;
  if coalesce(p_approve, false) then
    if h.user_id = auth.uid() then
      perform public.ts_fail('validation_failed', 'This hand-over names you: another member of staff agrees to it.');
    end if;
    update public.organization_handovers set released_at = coalesce(released_at, now()), released_by = auth.uid() where organization_id = p_org;
    v_result := public.organization_handover_settle(p_org);
  else
    delete from public.organization_handovers where organization_id = p_org;
    perform public.notify(o.account_id, null, 'system', 'The hand-over was declined',
      'UniBuzz staff did not agree to it. Your organization''s owner stays the same.',
      '/organization', jsonb_build_object('event', 'organization_handover_declined', 'organizationId', p_org, 'by', 'staff'), 'organization-handover-reply:' || p_org::text);
    perform public.notify(h.user_id, null, 'system', o.name || ' is not being handed over',
      'UniBuzz staff did not agree to it, so nothing changes for you.',
      '/organizations/' || p_org::text, jsonb_build_object('event', 'organization_handover_off', 'organizationId', p_org), 'organization-handover:' || p_org::text);
    v_result := jsonb_build_object('status', 'declined');
  end if;
  perform public.ts_audit(auth.uid(), v_role, 'organization.handover_' || case when coalesce(p_approve, false) then 'approve' else 'refuse' end,
    'organization', p_org::text, null, null, null, nullif(btrim(coalesce(p_note, '')), ''),
    jsonb_build_object('name', o.name, 'owner', o.owner_id, 'asked', h.user_id, 'result', v_result ->> 'status'));
  return v_result || jsonb_build_object('id', p_org);
end;
$$;
revoke all on function public.events_console_handover(uuid, boolean, text) from public, anon;
grant execute on function public.events_console_handover(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
