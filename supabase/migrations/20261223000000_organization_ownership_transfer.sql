-- Migration 89: a secure transfer of an organization's ownership.
--
-- Follows 20261222000000_organization_photo_upload.sql (88) and needs 82 (organization accounts), whose hand-over it
-- replaces; it also asks 78's staff_sanctioned() and Trust & Safety's audit log. Rollback:
-- supabase/rollbacks/20261223000000_organization_ownership_transfer.down.sql (it restores 82's functions as they were).
--
-- Why. Migration 82's hand-over moved a verified organization to another person once that person and the owner in
-- place had each accepted, in either order, and staff could agree for any owner. An organization's owner answers for
-- its account, its official events and its people, so each side of the change now proves who it is at the moment it
-- agrees, and the change takes three confirmations, in this order:
--
--   1. the owner in place approves, from their own account, having typed their password in the last ten minutes
--      (organization_recent_password() reads the session's own record of how and when it signed in);
--   2. the organization account confirms a code sent to the address it is registered with (Supabase Auth's own
--      reauthentication email: the code is made, sent and kept by Auth, and organization_transfer_code_confirm()
--      checks what was typed against Auth's record, so no mail key or new secret lives in the database);
--   3. the person asked accepts from their own account, and must be a verified student or a member of staff in good
--      standing at that moment, not only when they were named.
--
-- The rules around them:
--   * It starts from the organization account (organization_account_set_owner(), as before) or from the owner's own
--     account (organization_transfer_start(), which needs the recent password and is the owner's approval too).
--   * One request at a time for an organization, one request an hour (organization_handover_asks, as before), and it
--     ends by itself 48 hours after it was asked.
--   * Only an organization that is open: verified by staff, not hidden, its owner accepted. While staff still review
--     it nothing is transferred, and the account no longer replaces an owner who accepted (they step down instead).
--   * The account's address does not change while a request waits (organization_email_guard()), and no request starts
--     while a change of address waits: the code must go where the organization was registered when it was asked.
--   * A code is asked for four times at most (the first and three more), a minute apart, and is good for ten minutes;
--     five wrong codes end the request.
--   * The account, the owner in place or the person asked cancels it at any time before it happens.
--   * An owner who cannot approve (the account deleted, deactivated, or no longer a verified student or staff member)
--     is the one case where staff approve step 1 in their place: the platform's staff, or a campus admin for their
--     campus, with the reason written down (events_console_handover()). Staff approve nothing for an owner who can.
--   * The change itself is one transaction (organization_transfer_accept()): the owner before leaves the
--     organization's people at once, the new owner takes their place, and nothing else of the organization is
--     touched: its posts, followers, events and people stay.
--   * Every step is a row of the Trust & Safety audit log, which the Master Admin Portal's audit page reads
--     (console_audit_feed()): organization.transfer_request, _owner_approve, _staff_approve, _code_request,
--     _code_wrong, _code_confirm, _accept_refused, _complete, _cancel, _expire and _void.
--   * The owner in place and the person asked are told when it is asked, approved, accepted, cancelled, expired or
--     ended, and so is the account.
--   * The organization's account changes hands with it (section 6). In the same transaction its password is
--     removed, its sessions, second factors and phones' push registrations end, and it is closed. From then on it
--     opens only for a session that typed a password its owner approved from their own account, so neither the
--     password it had, a session left signed in, nor a later reset through its mailbox opens it for anyone else.
--
-- A hand-over that was waiting under 82's rules ends when this runs (its people are told to ask again): what they
-- agreed to was a different thing. organization_handover_respond() stays for app builds that still call it, and goes
-- through the new steps. Safe to run more than once.

-- -----------------------------------------------------------------------------
-- 1. The request's own record
-- -----------------------------------------------------------------------------
-- organization_handovers keeps one row an organization (its primary key), which is what makes a second request
-- impossible while one waits. It stays closed to the API.
alter table public.organization_handovers
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists started_by uuid references auth.users (id) on delete set null,
  add column if not exists started_as text,
  add column if not exists owner_was uuid,
  add column if not exists expires_at timestamptz,
  add column if not exists released_as text,
  add column if not exists release_cause text,
  add column if not exists release_reason text,
  add column if not exists code_requested_at timestamptz,
  add column if not exists code_requests integer not null default 0,
  add column if not exists code_attempts integer not null default 0,
  add column if not exists code_verified_at timestamptz;

comment on column public.organization_handovers.owner_was is 'The owner in place when the request was made (null when that account was already deleted): a request ends if anyone else becomes the owner meanwhile.';
comment on column public.organization_handovers.released_as is 'Who approved step 1: the owner themselves, or staff in the place of an owner who could not (release_cause says why, release_reason is the reason staff gave).';

-- -----------------------------------------------------------------------------
-- 2. Helpers (none of them callable through the API)
-- -----------------------------------------------------------------------------
-- Whether the caller typed their password in the last ten minutes. Supabase Auth writes how and when a session signed
-- in into its token (`amr`), which only Auth signs: the apps ask for the password again and sign in with it, and the
-- new session says so here. A session that signed in another way, or longer ago, does not pass.
create or replace function public.organization_recent_password()
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) as m
    where jsonb_typeof(m) = 'object' and m ->> 'method' = 'password'
      and case when (m ->> 'timestamp') ~ '^[0-9]{1,11}$' then to_timestamp((m ->> 'timestamp')::bigint) end
          between now() - interval '10 minutes' and now() + interval '1 minute'
  );
$$;
revoke all on function public.organization_recent_password() from public, anon, authenticated;

-- Whether an account is deactivated right now: banned from signing in, under an account-wide Trust & Safety
-- suspension or ban (migration 78's staff_sanctioned()), or suspended by the staff app (is_suspended(), which exists
-- only with CampConnect Admin's schema).
create or replace function public.organization_person_deactivated(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_off boolean;
begin
  if p_user is null then
    return false;
  end if;
  select coalesce((to_jsonb(u) ->> 'banned_until')::timestamptz > now(), false) into v_off from auth.users u where u.id = p_user;
  if coalesce(v_off, false) or public.staff_sanctioned(p_user) then
    return true;
  end if;
  if to_regprocedure('public.is_suspended(uuid)') is not null then
    execute 'select public.is_suspended($1)' into v_off using p_user;
    return coalesce(v_off, false);
  end if;
  return false;
end;
$$;
revoke all on function public.organization_person_deactivated(uuid) from public, anon, authenticated;

-- Why an organization's owner cannot approve anything right now, or null when they can: 'deleted' (nobody is its
-- owner any more: the account is gone), 'deactivated', or 'unverified' (no longer a verified student or a member of
-- staff). Staff approve in the owner's place for these alone.
create or replace function public.organization_owner_cannot_approve(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when o.owner_id is null
      or not exists (select 1 from public.profiles p where p.id = o.owner_id)
      or not exists (select 1 from auth.users u where u.id = o.owner_id) then 'deleted'
    when public.organization_person_deactivated(o.owner_id) then 'deactivated'
    when not public.organization_owner_eligible(o.owner_id) then 'unverified'
  end
  from public.organizations o
  where o.id = p_org;
$$;
revoke all on function public.organization_owner_cannot_approve(uuid) from public, anon, authenticated;

-- Who may become an organization's owner: a verified student or a member of staff (82's rule) whose account is not
-- deactivated. Asked when the person is named and again when they accept.
create or replace function public.organization_transfer_may_own(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.organization_owner_eligible(p_user) and not public.organization_person_deactivated(p_user);
$$;
revoke all on function public.organization_transfer_may_own(uuid) from public, anon, authenticated;

-- Which confirmation a request waits for: the owner's approval, the organization's code, or the new owner's
-- acceptance. The order is this function: nothing else decides it.
create or replace function public.organization_transfer_step(h public.organization_handovers)
returns text
language sql
stable
set search_path = public
as $$
  select case when h.organization_id is null then null
              when h.released_at is null then 'owner'
              when h.code_verified_at is null then 'code'
              else 'new_owner' end;
$$;
revoke all on function public.organization_transfer_step(public.organization_handovers) from public, anon, authenticated;

-- One row of the audit log for one step of a request, with who it is about. Called while the request's row exists.
create or replace function public.organization_transfer_audit(p_org uuid, p_action text, p_actor uuid, p_role text, p_reason text default null, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.organizations;
  h public.organization_handovers;
begin
  select * into o from public.organizations x where x.id = p_org;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  perform public.ts_audit(p_actor, p_role, 'organization.transfer_' || p_action, 'organization', p_org::text, null, null, null,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('name', o.name, 'request', h.id, 'owner', coalesce(h.owner_was, o.owner_id), 'asked', h.user_id,
                       'step', public.organization_transfer_step(h), 'started_as', h.started_as)
      || coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function public.organization_transfer_audit(uuid, text, uuid, text, text, jsonb) from public, anon, authenticated;

-- Tells a request's people what happened: the person asked, the owner in place (when that account still exists) and
-- the organization account (unless it did it itself). One notice a person and organization, rewritten while unread,
-- so an inbox shows where the request stands and not its whole history; the audit log keeps every step.
-- Called while the request's row exists.
create or replace function public.organization_transfer_tell(p_org uuid, p_event text, p_actor uuid default null, p_by text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.organizations;
  h public.organization_handovers;
  v_owner uuid;
  v_asked text;
  v_new_title text; v_new_body text;
  v_owner_title text; v_owner_body text;
  v_account_title text; v_account_body text;
  v_why text;
begin
  select * into o from public.organizations x where x.id = p_org;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if o.id is null or h.organization_id is null then
    return;
  end if;
  select p.id into v_owner from public.profiles p where p.id = coalesce(h.owner_was, o.owner_id);
  v_asked := coalesce((select '@' || p.username from public.profiles p where p.id = h.user_id), 'someone else');

  if p_event = 'requested' then
    v_new_title := o.name || ' asks you to become its owner';
    v_new_body := 'Nothing changes yet. Its owner approves first, the organization then confirms a code sent to its email address, and you accept last. The request ends in 48 hours.';
    v_owner_title := case when h.started_as = 'owner' then 'You asked to hand ' || o.name || ' to ' || v_asked
                          else o.name || ' asks to change its owner' end;
    v_owner_body := case when h.started_as = 'owner' then 'The organization now confirms a code sent to its email address, and ' || v_asked || ' accepts last. You can cancel it until then.'
                         when public.organization_owner_cannot_approve(p_org) is not null then 'It asks to make ' || v_asked || ' its owner in your place. Your account cannot approve it right now, so UniBuzz staff decide. Write to UniBuzz support if this is wrong.'
                         else 'It asks to make ' || v_asked || ' its owner in your place. Nothing changes unless you approve it with your password. You can cancel it.' end;
    v_account_title := 'A change of owner was asked for';
    v_account_body := 'Your owner asked to hand the organization to ' || v_asked || '. Confirm the code we send to your email address to go on, or cancel it.';
  elsif p_event = 'approved' then
    v_account_title := case when p_by = 'staff' then 'UniBuzz staff approved the change of owner' else 'Your owner approved the change' end;
    v_account_body := 'Next, confirm the code we send to your organization''s email address.';
    v_new_title := o.name || ': the change of owner was approved';
    v_new_body := 'The organization confirms a code next. You will be asked to accept after that.';
    if p_by = 'staff' then
      v_owner_title := 'UniBuzz staff approved a change of ' || o.name || '''s owner';
      v_owner_body := 'They approved it in your place because your account cannot approve it right now. It asks to make ' || v_asked || ' its owner. Write to UniBuzz support if this is wrong.';
    end if;
  elsif p_event = 'confirmed' then
    v_new_title := 'Accept to become the owner of ' || o.name;
    v_new_body := 'Its owner approved and the organization confirmed its code. Accept only if you now answer for this organization on UniBuzz.';
    v_owner_title := o.name || ' confirmed its code';
    v_owner_body := 'The change of owner now waits for ' || v_asked || ' to accept. You can still cancel it.';
  elsif p_event = 'completed' then
    v_new_title := 'You are now the owner of ' || o.name;
    v_new_body := 'Your name shows on its profile and events, and you answer for its account. The account is closed until you give it a new password: reset it from its sign-in address, then approve it on the organization''s page.';
    v_owner_title := o.name || ' has a new owner';
    v_owner_body := 'You no longer answer for it on UniBuzz, and you are no longer among its people. Its account was signed out everywhere and no longer opens with the password it had.';
    v_account_title := 'Your organization has a new owner';
    v_account_body := v_asked || ' now answers for it. This account stays closed until they set a new password and approve it from their own account.';
  else
    -- cancelled, expired or voided: nothing changed.
    v_why := case
      when p_event = 'expired' then 'The request ran out after 48 hours.'
      when p_event = 'cancelled' then 'It was cancelled by ' || case p_by when 'account' then 'the organization' when 'owner' then 'its owner'
                                                                   when 'new_owner' then 'the person asked' else 'UniBuzz staff' end || '.'
      when p_by = 'wrong_codes' then 'A wrong code was entered too many times.'
      when p_by = 'new_owner_not_eligible' then 'The person asked can no longer own an organization.'
      when p_by = 'owner_stepped_down' then 'Its owner stepped down.'
      when p_by = 'rules_changed' then 'Changing an owner now takes more steps. The organization can ask again.'
      else 'The organization is not open right now.' end;
    v_new_title := o.name || ' is not changing its owner';
    v_new_body := v_why || ' Nothing changes for you.';
    v_owner_title := o.name || ' is not changing its owner';
    v_owner_body := v_why || ' You are still its owner.';
    v_account_title := 'The change of owner did not happen';
    v_account_body := v_why || ' Your organization''s owner stays the same.';
  end if;

  if v_new_title is not null then
    perform public.notify(h.user_id, null, 'system', v_new_title, v_new_body, '/organizations/' || p_org::text,
      jsonb_build_object('event', 'organization_transfer_' || p_event, 'organizationId', p_org, 'side', 'new_owner'), 'organization-transfer:' || p_org::text);
  end if;
  if v_owner_title is not null and v_owner is not null then
    perform public.notify(v_owner, null, 'system', v_owner_title, v_owner_body, '/organizations/' || p_org::text,
      jsonb_build_object('event', 'organization_transfer_' || p_event, 'organizationId', p_org, 'side', 'owner'), 'organization-transfer:' || p_org::text);
  end if;
  if v_account_title is not null and o.account_id is not null then
    perform public.notify(o.account_id, case when p_actor = o.account_id then p_actor end, 'system', v_account_title, v_account_body, '/organization',
      jsonb_build_object('event', 'organization_transfer_' || p_event, 'organizationId', p_org, 'side', 'account'), 'organization-transfer:' || p_org::text);
  end if;
end;
$$;
revoke all on function public.organization_transfer_tell(uuid, text, uuid, text) from public, anon, authenticated;

-- Ends a request without changing the owner: cancelled (p_by: 'account', 'owner', 'new_owner' or 'staff'), expired,
-- or voided (p_by: 'wrong_codes', 'new_owner_not_eligible', 'organization_closed', 'owner_changed',
-- 'owner_stepped_down', 'rules_changed'). Recorded, and everyone is told.
create or replace function public.organization_transfer_end(p_org uuid, p_how text, p_by text default null, p_actor uuid default null, p_role text default 'system', p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.organization_handovers h where h.organization_id = p_org) then
    return;
  end if;
  perform public.organization_transfer_audit(p_org, case p_how when 'cancelled' then 'cancel' when 'expired' then 'expire' else 'void' end,
    p_actor, p_role, p_reason, jsonb_build_object('by', p_by));
  -- Whoever cancelled needs no notice of it. A request that ran out or was ended is told to all three, the account
  -- included when wrong codes typed in its own session ended it: that is the notice someone else may need to see.
  perform public.organization_transfer_tell(p_org, p_how, case when p_how = 'cancelled' then p_actor end, p_by);
  delete from public.organization_handovers where organization_id = p_org;
end;
$$;
revoke all on function public.organization_transfer_end(uuid, text, text, uuid, text, text) from public, anon, authenticated;

-- Looks at an organization's request under a lock (the organization's row first, always, so two answers never
-- cross) and ends one that can no longer happen: past its 48 hours, the organization no longer open, or someone
-- else its owner meanwhile. Returns null when a request waits, else why none does ('none', 'expired', 'voided').
-- A function that calls this must then return what it says and not raise, or the ending is undone with it.
create or replace function public.organization_transfer_check(p_org uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.organizations;
  h public.organization_handovers;
begin
  select * into o from public.organizations x where x.id = p_org for update;
  select * into h from public.organization_handovers x where x.organization_id = p_org for update;
  if o.id is null or h.organization_id is null then
    return 'none';
  end if;
  if h.expires_at is null or h.expires_at <= now() then
    perform public.organization_transfer_end(p_org, 'expired');
    return 'expired';
  end if;
  if o.account_id is null or not o.verified or o.status <> 'active' or o.owner_status <> 'accepted' then
    perform public.organization_transfer_end(p_org, 'voided', 'organization_closed');
    return 'voided';
  end if;
  if o.owner_id is not null and o.owner_id is distinct from h.owner_was then
    perform public.organization_transfer_end(p_org, 'voided', 'owner_changed');
    return 'voided';
  end if;
  return null;
end;
$$;
revoke all on function public.organization_transfer_check(uuid) from public, anon, authenticated;

-- Makes the request: from the organization account (p_as 'account'), or from its owner's own account (p_as 'owner',
-- which needs the password typed again and is the owner's approval too). Refused while another request waits, within
-- an hour of the last one, while the organization is not open, or while its address is being changed.
create or replace function public.organization_transfer_begin(p_org uuid, p_username text, p_as text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  v_name text := ltrim(btrim(coalesce(p_username, '')), '@');
  v_new uuid;
  v_change text;
  v_change_at timestamptz;
begin
  select * into o from public.organizations x where x.id = p_org for update;
  if v_me is null or o.id is null or o.account_id is null
     or (p_as = 'account' and (o.account_id <> v_me or not public.account_confirmed(v_me)))
     or (p_as = 'owner' and (o.owner_id is distinct from v_me or o.owner_status <> 'accepted'))
     or p_as not in ('account', 'owner') then
    raise exception 'That organization is not yours to hand over.' using errcode = '42501';
  end if;
  -- An account closed by the last change of owner asks for nothing, and its owner opens it before the next change:
  -- the code of step 2 is typed in the account itself.
  if (p_as = 'account' and public.organization_session_shut()) or public.organization_account_unapproved(o.account_id) then
    raise exception 'This organization''s account is closed until its owner approves its password. Open it before changing the owner.'
      using errcode = '42501', hint = 'account_shut';
  end if;
  -- A request that ran out is ended first, so it does not stand in the way of the next one.
  perform public.organization_transfer_check(p_org);
  if not o.verified or o.status <> 'active' or o.owner_status <> 'accepted' then
    raise exception 'An organization''s owner changes only once UniBuzz staff have approved the organization and it is open.'
      using errcode = '22023', hint = 'transfer_not_open';
  end if;
  if exists (select 1 from public.organization_handovers h where h.organization_id = p_org) then
    raise exception 'A change of owner is already waiting. Cancel it before asking for another.' using errcode = '22023', hint = 'transfer_waiting';
  end if;
  if p_as = 'owner' then
    if public.organization_owner_cannot_approve(p_org) is not null then
      raise exception 'Your account cannot change this organization''s owner right now. The organization''s own account can ask, and UniBuzz staff decide.'
        using errcode = '42501', hint = 'transfer_owner_unable';
    end if;
    if not public.organization_recent_password() then
      raise exception 'Enter your password again to change the owner.' using errcode = '42501', hint = 'reauthenticate';
    end if;
  end if;
  if exists (select 1 from public.organization_handover_asks a where a.organization_id = p_org and a.asked_at > now() - interval '1 hour') then
    raise exception 'A change of owner was asked for less than an hour ago. Try again later.' using errcode = '22023', hint = 'transfer_hour';
  end if;
  -- The code goes to the address the organization is registered with: not while that address is being changed
  -- (Auth keeps the one asked for in email_change until it is confirmed; a day covers the longest its code lasts).
  select nullif(btrim(coalesce(to_jsonb(a) ->> 'email_change', '')), ''), (to_jsonb(a) ->> 'email_change_sent_at')::timestamptz
    into v_change, v_change_at
  from auth.users a where a.id = o.account_id;
  if v_change is not null and (v_change_at is null or v_change_at > now() - interval '24 hours') then
    raise exception 'The organization''s email address is being changed. Confirm the new address first, or try again tomorrow.'
      using errcode = '22023', hint = 'transfer_email_change';
  end if;
  select p.id into v_new from public.profiles p
  where v_name <> '' and lower(p.username) = lower(v_name) and public.organization_transfer_may_own(p.id);
  if v_new is null then
    raise exception 'No verified student or staff account has that username.' using errcode = '22023';
  end if;
  if v_new = o.owner_id or v_new = v_me then
    raise exception 'That person already runs this account.' using errcode = '22023';
  end if;

  insert into public.organization_handovers (organization_id, user_id, invited_at, started_by, started_as, owner_was, expires_at, released_at, released_by, released_as)
  values (p_org, v_new, now(), v_me, p_as, o.owner_id, now() + interval '48 hours',
          case when p_as = 'owner' then now() end, case when p_as = 'owner' then v_me end, case when p_as = 'owner' then 'owner' end);
  insert into public.organization_handover_asks (organization_id, asked_at) values (p_org, now())
  on conflict (organization_id) do update set asked_at = excluded.asked_at;
  perform public.organization_transfer_audit(p_org, 'request', v_me, case p_as when 'owner' then 'organization_owner' else 'organization_account' end);
  if p_as = 'owner' then
    perform public.organization_transfer_audit(p_org, 'owner_approve', v_me, 'organization_owner', null, jsonb_build_object('with', 'request'));
  end if;
  perform public.organization_transfer_tell(p_org, 'requested', v_me);
  return jsonb_build_object('status', 'started', 'step', case when p_as = 'owner' then 'code' else 'owner' end,
                            'next_owner_id', v_new, 'expires_at', now() + interval '48 hours');
end;
$$;
revoke all on function public.organization_transfer_begin(uuid, text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. The steps, as the apps call them
-- -----------------------------------------------------------------------------
-- Each returns { status, … } and raises only for a caller who has no part in the request or who must type their
-- password again (hint 'reauthenticate'): 'none', 'expired' and 'voided' say no request waits any more.

-- The owner asks, from their own account: the request and their approval at once.
create or replace function public.organization_transfer_start(p_org uuid, p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.organization_transfer_begin(p_org, p_username, 'owner');
end;
$$;
revoke all on function public.organization_transfer_start(uuid, text) from public, anon;
grant execute on function public.organization_transfer_start(uuid, text) to authenticated;

-- Step 1: the owner in place approves a request the organization account made, with their password typed again.
create or replace function public.organization_transfer_approve(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  h public.organization_handovers;
  v_gone text;
begin
  select * into o from public.organizations x where x.id = p_org;
  if v_me is null or o.id is null or o.owner_id is distinct from v_me or o.owner_status <> 'accepted' then
    raise exception 'That request is not available.' using errcode = '42501';
  end if;
  v_gone := public.organization_transfer_check(p_org);
  if v_gone is not null then
    return jsonb_build_object('status', v_gone);
  end if;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if h.released_at is not null then
    return jsonb_build_object('status', 'approved', 'step', public.organization_transfer_step(h));
  end if;
  if public.organization_owner_cannot_approve(p_org) is not null then
    raise exception 'Your account cannot approve this right now. UniBuzz staff can approve it in your place.'
      using errcode = '42501', hint = 'transfer_owner_unable';
  end if;
  if not public.organization_recent_password() then
    raise exception 'Enter your password again to approve this.' using errcode = '42501', hint = 'reauthenticate';
  end if;
  update public.organization_handovers set released_at = now(), released_by = v_me, released_as = 'owner' where organization_id = p_org;
  perform public.organization_transfer_audit(p_org, 'owner_approve', v_me, 'organization_owner');
  perform public.organization_transfer_tell(p_org, 'approved', v_me, 'owner');
  return jsonb_build_object('status', 'approved', 'step', 'code');
end;
$$;
revoke all on function public.organization_transfer_approve(uuid) from public, anon;
grant execute on function public.organization_transfer_approve(uuid) to authenticated;

-- Step 2, asking: the organization account says it is about to ask Auth for a code (the apps then call Auth's
-- reauthentication, which emails the account's registered address). Counted here: four codes a request, a minute
-- apart; only a code Auth sent right after a counted request is taken below.
create or replace function public.organization_transfer_code_request()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  h public.organization_handovers;
  v_gone text;
begin
  if v_me is null or public.role_of(v_me) <> 'organization' or not public.account_confirmed(v_me) then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  if public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  select * into o from public.organizations x where x.account_id = v_me;
  v_gone := public.organization_transfer_check(o.id);
  if v_gone is not null then
    return jsonb_build_object('status', v_gone);
  end if;
  select * into h from public.organization_handovers x where x.organization_id = o.id;
  if public.organization_transfer_step(h) <> 'code' then
    return jsonb_build_object('status', 'not_ready', 'step', public.organization_transfer_step(h));
  end if;
  if h.code_requests >= 4 then
    return jsonb_build_object('status', 'no_more');
  end if;
  if h.code_requested_at is not null and h.code_requested_at > now() - interval '60 seconds' then
    return jsonb_build_object('status', 'wait', 'seconds', greatest(1, ceil(extract(epoch from (h.code_requested_at + interval '60 seconds' - now())))::int));
  end if;
  update public.organization_handovers set code_requested_at = now(), code_requests = code_requests + 1 where organization_id = o.id;
  perform public.organization_transfer_audit(o.id, 'code_request', v_me, 'organization_account', null, jsonb_build_object('requests', h.code_requests + 1));
  return jsonb_build_object('status', 'send', 'left', 4 - (h.code_requests + 1));
end;
$$;
revoke all on function public.organization_transfer_code_request() from public, anon;
grant execute on function public.organization_transfer_code_request() to authenticated;

-- Step 2, answering: the organization account types the code. Auth keeps a hash of the code it sent with the account
-- (SHA-224 of the address followed by the code, as its own check computes it) and when it sent it: the code counts
-- when Auth sent it within two minutes of a counted request and not more than ten minutes ago. A right code is used
-- up (Auth's record of it is emptied, as Auth does itself); a wrong one is counted, and the fifth ends the request.
create or replace function public.organization_transfer_code_confirm(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  h public.organization_handovers;
  v_gone text;
  v_code text := regexp_replace(coalesce(p_code, ''), '\s', '', 'g');
  a jsonb;
  v_token text;
  v_sent timestamptz;
  v_tries integer;
begin
  if v_me is null or public.role_of(v_me) <> 'organization' or not public.account_confirmed(v_me) then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  if public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  select * into o from public.organizations x where x.account_id = v_me;
  v_gone := public.organization_transfer_check(o.id);
  if v_gone is not null then
    return jsonb_build_object('status', v_gone);
  end if;
  select * into h from public.organization_handovers x where x.organization_id = o.id;
  if public.organization_transfer_step(h) = 'new_owner' then
    return jsonb_build_object('status', 'confirmed', 'step', 'new_owner');
  end if;
  if public.organization_transfer_step(h) <> 'code' then
    return jsonb_build_object('status', 'not_ready', 'step', public.organization_transfer_step(h));
  end if;
  select to_jsonb(u) into a from auth.users u where u.id = v_me;
  v_token := nullif(a ->> 'reauthentication_token', '');
  v_sent := (a ->> 'reauthentication_sent_at')::timestamptz;
  if h.code_requested_at is null or v_token is null or v_sent is null
     or v_sent < h.code_requested_at - interval '30 seconds' or v_sent > h.code_requested_at + interval '2 minutes'
     or v_sent <= now() - interval '10 minutes' then
    -- No code of this request is alive: nothing to compare with, so nothing is counted.
    return jsonb_build_object('status', 'no_code');
  end if;
  if v_code ~ '^[0-9]{6,10}$' and v_token = encode(sha224(convert_to((a ->> 'email') || v_code, 'UTF8')), 'hex') then
    update public.organization_handovers set code_verified_at = now() where organization_id = o.id;
    if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'reauthentication_token') then
      execute 'update auth.users set reauthentication_token = '''' where id = $1' using v_me;
    end if;
    perform public.organization_transfer_audit(o.id, 'code_confirm', v_me, 'organization_account');
    perform public.organization_transfer_tell(o.id, 'confirmed', v_me);
    return jsonb_build_object('status', 'confirmed', 'step', 'new_owner');
  end if;
  update public.organization_handovers set code_attempts = code_attempts + 1 where organization_id = o.id returning code_attempts into v_tries;
  perform public.organization_transfer_audit(o.id, 'code_wrong', v_me, 'organization_account', null, jsonb_build_object('attempts', v_tries));
  if v_tries >= 5 then
    perform public.organization_transfer_end(o.id, 'voided', 'wrong_codes', v_me, 'organization_account');
    return jsonb_build_object('status', 'voided');
  end if;
  return jsonb_build_object('status', 'wrong', 'left', 5 - v_tries);
end;
$$;
revoke all on function public.organization_transfer_code_confirm(text) from public, anon;
grant execute on function public.organization_transfer_code_confirm(text) to authenticated;

-- Step 3: the person asked accepts, and the organization changes hands in this one transaction. Only after the
-- owner's side approved and the code was confirmed; only for someone who is, right now, a verified student or a
-- member of staff in good standing (otherwise the request ends, and nothing changes). The owner before leaves the
-- organization's people here, so nothing of it is theirs to change from the next statement on; its posts, followers,
-- events and other people are not touched. The organization's account is closed in the same transaction
-- (organization_account_shut(), section 6): the owner before may know its password and may be signed in to it.
create or replace function public.organization_transfer_accept(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  h public.organization_handovers;
  v_gone text;
  v_flag text := current_setting('app.events_console', true);
begin
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if v_me is null or h.organization_id is null or h.user_id <> v_me then
    raise exception 'That request is not available.' using errcode = '42501';
  end if;
  v_gone := public.organization_transfer_check(p_org);
  if v_gone is not null then
    return jsonb_build_object('status', v_gone);
  end if;
  select * into o from public.organizations x where x.id = p_org;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if public.organization_transfer_step(h) <> 'new_owner' then
    return jsonb_build_object('status', 'not_ready', 'step', public.organization_transfer_step(h));
  end if;
  if not public.organization_transfer_may_own(v_me) then
    perform public.organization_transfer_audit(p_org, 'accept_refused', v_me, 'new_owner');
    perform public.organization_transfer_end(p_org, 'voided', 'new_owner_not_eligible', v_me, 'new_owner');
    return jsonb_build_object('status', 'not_eligible');
  end if;

  perform public.organization_transfer_audit(p_org, 'complete', v_me, 'new_owner', h.release_reason,
    jsonb_build_object('approved_as', h.released_as, 'approved_by', h.released_by, 'cause', h.release_cause, 'new_owner', v_me, 'account_closed', true));
  perform public.organization_transfer_tell(p_org, 'completed', v_me);
  delete from public.organization_handovers where organization_id = p_org;
  perform set_config('app.events_console', 'on', true);
  delete from public.organization_members where organization_id = p_org and user_id in (o.owner_id, h.owner_was) and user_id <> v_me;
  update public.organizations set owner_id = v_me, owner_status = 'accepted' where id = p_org;
  insert into public.organization_members (organization_id, user_id, role) values (p_org, v_me, 'owner')
  on conflict (organization_id, user_id) do update set role = 'owner';
  perform set_config('app.events_console', coalesce(v_flag, ''), true);
  perform public.organization_account_shut(o.account_id, p_org);
  return jsonb_build_object('status', 'completed', 'owner_id', v_me, 'account', 'closed');
end;
$$;
revoke all on function public.organization_transfer_accept(uuid) from public, anon;
grant execute on function public.organization_transfer_accept(uuid) to authenticated;

-- Any of the three cancels a request that has not happened: the organization account, the person asked, or the owner
-- in place. An owner who cannot approve cannot cancel either: staff decide in their place, and an account that is
-- deactivated or no longer verified must not hold the organization by cancelling every request.
create or replace function public.organization_transfer_cancel(p_org uuid)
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
  v_gone text;
begin
  select * into o from public.organizations x where x.id = p_org;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  v_side := case when v_me is null or o.id is null or h.organization_id is null then null
                 when o.account_id = v_me then 'account'
                 when h.user_id = v_me then 'new_owner'
                 when o.owner_id = v_me and o.owner_status = 'accepted' then 'owner' end;
  if v_side is null then
    raise exception 'That request is not available.' using errcode = '42501';
  end if;
  if v_side = 'owner' and public.organization_owner_cannot_approve(p_org) is not null then
    raise exception 'Your account cannot answer this right now. UniBuzz staff decide it in your place.' using errcode = '42501', hint = 'transfer_owner_unable';
  end if;
  if v_side = 'account' and public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  v_gone := public.organization_transfer_check(p_org);
  if v_gone is not null then
    return jsonb_build_object('status', v_gone);
  end if;
  perform public.organization_transfer_end(p_org, 'cancelled', v_side, v_me,
    case v_side when 'account' then 'organization_account' when 'owner' then 'organization_owner' else 'new_owner' end);
  return jsonb_build_object('status', 'cancelled', 'by', v_side);
end;
$$;
revoke all on function public.organization_transfer_cancel(uuid) from public, anon;
grant execute on function public.organization_transfer_cancel(uuid) to authenticated;

-- Ends what has run out, for requests nobody opened again: every ten minutes where pg_cron is installed (below), so
-- the people of a request are told near the time. Returns how many it ended.
create or replace function public.organization_transfers_sweep()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_ended integer := 0;
begin
  for r in
    select h.organization_id from public.organization_handovers h
    join public.organizations o on o.id = h.organization_id
    where h.expires_at is null or h.expires_at <= now()
       or o.account_id is null or not o.verified or o.status <> 'active' or o.owner_status <> 'accepted'
  loop
    if public.organization_transfer_check(r.organization_id) is not null then
      v_ended := v_ended + 1;
    end if;
  end loop;
  return v_ended;
end;
$$;
revoke all on function public.organization_transfers_sweep() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Migration 82's functions, under the new rules
-- -----------------------------------------------------------------------------
-- 82's settle moved the owner once two flags were set. Nothing may do that any more.
drop function if exists public.organization_handover_settle(uuid);

-- 82's guard, with one more rule ahead of the campus one: while a change of owner waits, the address the code goes
-- to stays as it is, and no other address is asked for.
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
  if (lower(coalesce(new.email::text, '')) is distinct from lower(coalesce(old.email::text, ''))
      or (v_asked is not null and lower(v_asked) is distinct from lower(coalesce(to_jsonb(old) ->> 'email_change', ''))))
     and exists (select 1 from public.organization_handovers h join public.organizations o on o.id = h.organization_id
                 where o.account_id = new.id and h.expires_at > now()) then
    raise exception 'Your organization''s email address cannot change while a change of owner is waiting. Finish or cancel that first.'
      using errcode = 'P0001';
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
-- The trigger on the address asked for exists where Auth's column does (82 made it): made here too for a database
-- that gained the column since.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email_change') then
    execute 'drop trigger if exists organization_email_change_guard on auth.users';
    execute 'create trigger organization_email_change_guard before update of email_change on auth.users
             for each row execute function public.organization_email_guard()';
  end if;
end $$;

-- 82's function, with where a change of owner stands: `next_owner` keeps its keys (`accepted` is always false now:
-- accepting is the last step, and the request is gone with it) and gains the step it waits for, when it ends, how
-- many codes and tries are left, and why its owner cannot approve when they cannot. A request that ran out is ended
-- as the account looks. `access` is there once the organization changed its owner: whether this session is closed
-- (`shut`), why ('owner_changed': no password approved since; 'password_changed': the password is not the one
-- approved; 'sign_in': approved, but this session did not type it since), and whether a password is set. A closed
-- session is never `open`.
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
  if o.id is not null and public.account_confirmed(v_me) and not public.organization_session_shut() then
    perform public.organization_invite_owner(o.id);
    select * into o from public.organizations x where x.id = o.id;
  end if;
  if o.id is not null and exists (select 1 from public.organization_handovers h where h.organization_id = o.id) then
    perform public.organization_transfer_check(o.id);
  end if;
  return jsonb_build_object(
    'access', (select jsonb_build_object(
                 'shut', public.organization_session_shut(),
                 'why', case when a.approved_password is null then 'owner_changed'
                             when a.approved_password is distinct from public.organization_password_print(a.account_id) then 'password_changed'
                             else 'sign_in' end,
                 'has_password', public.organization_password_print(a.account_id) is not null,
                 'since', a.closed_at)
               from public.organization_account_access a where a.account_id = v_me),
    'organization', case when o.id is null then null else to_jsonb(o) end,
    'owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
              from public.profiles p where p.id = o.owner_id),
    'open', not public.organization_account_closed(v_me) and not public.organization_session_shut(),
    'orbit', public.organization_orbit_ok(v_me),
    'email', (select u.email::text from auth.users u where u.id = v_me),
    'next_owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url, 'invited_at', h.invited_at,
                                             'accepted', false, 'released', h.released_at is not null,
                                             'step', public.organization_transfer_step(h), 'expires_at', h.expires_at,
                                             'started_as', h.started_as, 'approved_as', h.released_as,
                                             'owner_unable', public.organization_owner_cannot_approve(o.id),
                                             'code_requested_at', h.code_requested_at,
                                             'codes_left', greatest(0, 4 - h.code_requests), 'tries_left', greatest(0, 5 - h.code_attempts))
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

-- 82's function. Before staff verified the organization the name still replaces the last one (five times at most),
-- except an owner who accepted and can still answer: while staff review the organization its owner is not changed
-- behind their back, they step down instead. A verified organization asks for a change of owner
-- (organization_transfer_begin()): one request at a time, and a second is refused, not put in the first one's place.
-- An empty name cancels the request that waits.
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
  v_flag text := current_setting('app.events_console', true);
  v_started jsonb;
begin
  if v_me is null or public.role_of(v_me) <> 'organization' or not public.account_confirmed(v_me) then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  if public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  select * into o from public.organizations x where x.account_id = v_me;
  if o.id is null then
    raise exception 'Finish your organization''s details first.' using errcode = '22023';
  end if;
  if o.verified and o.owner_status <> 'accepted' then
    raise exception 'A verified organization''s owner is changed by UniBuzz staff.' using errcode = '22023';
  end if;
  if v_name = '' then
    if exists (select 1 from public.organization_handovers h where h.organization_id = o.id) then
      perform public.organization_transfer_cancel(o.id);
    end if;
    return jsonb_build_object('owner_id', o.owner_id, 'owner_status', o.owner_status, 'next_owner_id', null);
  end if;
  if o.verified then
    v_started := public.organization_transfer_begin(o.id, v_name, 'account');
    return jsonb_build_object('owner_id', o.owner_id, 'owner_status', o.owner_status, 'next_owner_id', v_started -> 'next_owner_id',
                              'step', v_started -> 'step', 'expires_at', v_started -> 'expires_at');
  end if;

  select p.id into v_owner from public.profiles p
  where lower(p.username) = lower(v_name) and public.organization_owner_eligible(p.id);
  if v_owner is null then
    raise exception 'No verified student or staff account has that username.' using errcode = '22023';
  end if;
  if v_owner = o.owner_id and o.owner_status in ('invited', 'accepted') then
    return jsonb_build_object('owner_id', v_owner, 'owner_status', o.owner_status, 'next_owner_id', null);
  end if;
  if o.owner_status = 'accepted' and public.organization_owner_cannot_approve(o.id) is null then
    raise exception 'Your owner accepted. While UniBuzz staff review your organization, its owner changes only if they step down.'
      using errcode = '22023', hint = 'transfer_not_open';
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
  perform public.organization_transfer_end(o.id, 'voided', 'organization_closed');
  perform public.organization_invite_owner(o.id);
  return jsonb_build_object('owner_id', v_owner, 'owner_status', 'invited', 'next_owner_id', null);
end;
$$;
revoke all on function public.organization_account_set_owner(text) from public, anon;
grant execute on function public.organization_account_set_owner(text) to authenticated;

-- 82's function: the named owner accepts, declines, or later steps down. A change of owner that was waiting ends with
-- the owner who steps down, recorded and told like any other ending. It reads the organization under the same lock
-- the transfer takes: an owner stepping down as the new owner accepts answers after it, as someone who is no longer
-- the owner, and does not unverify an organization that just changed hands.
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
  select * into o from public.organizations x where x.id = p_org for update;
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
  perform public.organization_transfer_end(p_org, 'voided', 'owner_stepped_down', v_me, 'organization_owner');
  perform set_config('app.events_console', 'on', true);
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

-- 82's answer, kept for app builds that still call it, under the new rules: declining cancels; the person asked
-- accepting is step 3 (refused as "waiting" until steps 1 and 2 are done); the owner accepting is step 1, which needs
-- their password typed again, so a build without that prompt is told to enter it and changes nothing.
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
  v_done jsonb;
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
    v_done := public.organization_transfer_cancel(p_org);
    return jsonb_build_object('status', 'declined', 'side', v_side, 'transfer', v_done);
  end if;
  if v_side = 'incoming' then
    v_done := public.organization_transfer_accept(p_org);
    return jsonb_build_object('status', case v_done ->> 'status' when 'completed' then 'handed_over' when 'not_ready' then 'waiting_current' else 'declined' end,
                              'side', v_side, 'transfer', v_done);
  end if;
  v_done := public.organization_transfer_approve(p_org);
  return jsonb_build_object('status', case when v_done ->> 'status' = 'approved' then 'waiting_incoming' else 'declined' end,
                            'side', v_side, 'transfer', v_done);
end;
$$;
revoke all on function public.organization_handover_respond(uuid, boolean) from public, anon;
grant execute on function public.organization_handover_respond(uuid, boolean) to authenticated;

-- 82's list, for the caller alone: the requests they are the person asked of (`side` 'incoming') or the owner in
-- place of (`side` 'current'), with the step each waits for, when it ends, and whether the caller can do their part
-- right now (`can_act`: a person asked who may own an organization; an owner whose account can approve).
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
           'accepted', false, 'released', h.released_at is not null,
           'step', public.organization_transfer_step(h), 'expires_at', h.expires_at,
           'started_as', h.started_as, 'approved_as', h.released_as,
           'can_act', case when h.user_id = auth.uid() then public.organization_transfer_may_own(auth.uid())
                           else public.organization_owner_cannot_approve(o.id) is null end,
           'next_owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url)
                          from public.profiles p where p.id = h.user_id))
                            order by h.invited_at desc), '[]'::jsonb)
  from public.organization_handovers h
  join public.organizations o on o.id = h.organization_id
  where o.status = 'active' and o.verified and o.account_id is not null and h.expires_at > now()
    and (h.user_id = auth.uid() or (o.owner_id = auth.uid() and o.owner_status = 'accepted'));
$$;
revoke all on function public.organization_handovers_mine() from public, anon;
grant execute on function public.organization_handovers_mine() to authenticated;

-- 82's list for staff, with where a change of owner stands: the step it waits for, when it ends, who started it,
-- who approved step 1, and why the owner cannot approve when they cannot (the one case staff approve for).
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
        (select p.username from public.profiles p where p.id = h.user_id) as next_owner_username,
        case when h.organization_id is not null then false end as handover_accepted,
        case when h.organization_id is not null then h.released_at is not null end as handover_released,
        public.organization_transfer_step(h) as handover_step,
        h.expires_at as handover_expires_at,
        h.started_as as handover_started_as,
        h.released_as as handover_approved_as,
        case when h.organization_id is not null then public.organization_owner_cannot_approve(o.id) end as handover_owner_unable
      from public.organizations o
      join public.universities u on u.id = o.university_id
      left join public.organization_handovers h on h.organization_id = o.id and h.expires_at > now()
      where (v_verified is null or o.verified = v_verified) and (v_status is null or o.status = v_status)
        and (v_q is null or o.name ilike '%' || v_q || '%')
        and (v_handover is null or v_handover = (h.organization_id is not null))
        and (v_role <> 'campus_admin' or o.university_id = any (v_unis))
      order by o.verified, o.created_at desc
      limit 200
    ) x
  );
end;
$$;

-- 82's function, narrowed. Staff approve step 1 only in the place of an owner who cannot: the account deleted,
-- deactivated, or no longer a verified student or staff member, and only with the reason written down, which is kept
-- with the request and in the audit log. An owner who can approve does it themselves, with their password. Whoever
-- may verify the organization may: the platform's staff, or a campus admin for their campus; never for a request
-- that names the member of staff themselves. The code and the new owner's acceptance are still needed. Staff may
-- also end a request (p_approve false).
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
  v_gone text;
  v_cause text;
  v_reason text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into o from public.organizations x where x.id = p_org;
  if o.id is null or not public.staff_can('content.view', o.university_id) then
    perform public.ts_fail('not_found', 'Not found');
  end if;
  if not exists (select 1 from public.organization_handovers x where x.organization_id = p_org) then
    perform public.ts_fail('validation_failed', 'This organization has no change of owner waiting.');
  end if;
  v_gone := public.organization_transfer_check(p_org);
  if v_gone is not null then
    return jsonb_build_object('status', v_gone, 'id', p_org);
  end if;
  select * into h from public.organization_handovers x where x.organization_id = p_org;
  if not coalesce(p_approve, false) then
    perform public.organization_transfer_end(p_org, 'cancelled', 'staff', auth.uid(), v_role, v_reason);
    return jsonb_build_object('status', 'declined', 'id', p_org);
  end if;
  if h.user_id = auth.uid() then
    perform public.ts_fail('validation_failed', 'This request names you: another member of staff decides it.');
  end if;
  if h.released_at is not null then
    perform public.ts_fail('validation_failed', 'The owner''s side has already approved this request.');
  end if;
  v_cause := public.organization_owner_cannot_approve(p_org);
  if v_cause is null then
    perform public.ts_fail('validation_failed', 'This organization''s owner can approve it themselves. Staff approve only for an owner whose account is deleted, deactivated or no longer verified.');
  end if;
  if v_reason is null or length(v_reason) < 10 then
    perform public.ts_fail('validation_failed', 'Write the reason you approve this in the owner''s place (10 characters or more).');
  end if;
  update public.organization_handovers
  set released_at = now(), released_by = auth.uid(), released_as = 'staff', release_cause = v_cause, release_reason = left(v_reason, 500)
  where organization_id = p_org;
  perform public.organization_transfer_audit(p_org, 'staff_approve', auth.uid(), v_role, left(v_reason, 500), jsonb_build_object('cause', v_cause));
  perform public.organization_transfer_tell(p_org, 'approved', auth.uid(), 'staff');
  return jsonb_build_object('status', 'approved', 'step', 'code', 'cause', v_cause, 'id', p_org);
end;
$$;
revoke all on function public.events_console_handover(uuid, boolean, text) from public, anon;
grant execute on function public.events_console_handover(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Hand-overs that were waiting under 82's rules end; the record's rules; the sweep's schedule
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in select h.organization_id from public.organization_handovers h where h.started_as is null loop
    perform public.organization_transfer_end(r.organization_id, 'voided', 'rules_changed');
  end loop;
end $$;

alter table public.organization_handovers alter column started_as set not null;
alter table public.organization_handovers alter column expires_at set not null;
alter table public.organization_handovers drop constraint if exists organization_handovers_started_as_check;
alter table public.organization_handovers add constraint organization_handovers_started_as_check check (started_as in ('account', 'owner'));
alter table public.organization_handovers drop constraint if exists organization_handovers_released_as_check;
alter table public.organization_handovers add constraint organization_handovers_released_as_check
  check (released_as is null or released_as in ('owner', 'staff'));
alter table public.organization_handovers drop constraint if exists organization_handovers_release_cause_check;
alter table public.organization_handovers add constraint organization_handovers_release_cause_check
  check (release_cause is null or release_cause in ('deleted', 'deactivated', 'unverified'));
-- Staff's approval always carries why the owner could not and the reason given; the code is confirmed only after the
-- owner's side approved. The order is held by the row itself, whatever a later function does.
alter table public.organization_handovers drop constraint if exists organization_handovers_staff_reason_check;
alter table public.organization_handovers add constraint organization_handovers_staff_reason_check
  check (released_as is distinct from 'staff' or (release_cause is not null and release_reason is not null and released_by is not null));
alter table public.organization_handovers drop constraint if exists organization_handovers_order_check;
alter table public.organization_handovers add constraint organization_handovers_order_check
  check ((released_at is null) = (released_as is null) and (code_verified_at is null or released_at is not null) and accepted_at is null);
create unique index if not exists organization_handovers_id_key on public.organization_handovers (id);

-- Every ten minutes where pg_cron is installed (it is on production). Without it a request still ends when one of its
-- people opens it or the account looks; only the notice of an expiry nobody looked at waits for another run.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron is not available: run public.organization_transfers_sweep() every ten minutes another way (%).', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'organization-transfers-sweep';
    perform cron.schedule('organization-transfers-sweep', '*/10 * * * *', 'select public.organization_transfers_sweep()');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. The organization's account after its owner changed
-- -----------------------------------------------------------------------------
-- The owner before may know the account's password, may be signed in to it on a phone or a browser, and may still
-- read the mailbox it is registered with. None of that may open the account once the organization is someone else's.
-- So the change of owner closes the account in its own transaction (organization_account_shut()): the password is
-- removed, Auth's sessions and second factors for it are deleted (a session's token outlives its session by up to an
-- hour, which is why the rules below ask the database and not only Auth), and the phones registered for its
-- notifications are forgotten. From then on a session of the account counts only if all of this holds
-- (organization_session_shut() is false):
--   * its owner approved a password for it, from their own account, with their own password typed again;
--   * the account's password is still that one (a fingerprint of Auth's own hash is kept, never a password);
--   * the session typed that password itself, after the approval. A session that began from an emailed link or code,
--     or before the approval, does not count, so reading the organization's mailbox opens nothing.
-- Approving: the account, signed in with the password just set, asks for a code (organization_account_code()),
-- which is kept with the fingerprint of the password that session typed; the owner types the code in their own
-- account with their own password (organization_account_approve()). What the owner approves is therefore the
-- password of the session that showed them the code, and no other: a password changed meanwhile stays unapproved.
-- A closed session is as shut out as an organization staff have not approved, and more: it changes nothing of the
-- organization, asks for no change of owner, registers no phone, reads no notification and cannot delete the account.

-- One row for an organization account whose organization changed its owner. Closed to the API.
create table if not exists public.organization_account_access (
  account_id uuid primary key references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  closed_at timestamptz not null default now(),
  sessions_after timestamptz not null default now(),
  approved_password text,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  password_seen text,
  password_changed_at timestamptz,
  pending_password text,
  pending_code text,
  pending_until timestamptz,
  pending_tries integer not null default 0,
  pending_asked_at timestamptz
);
comment on table public.organization_account_access is 'An organization account after a change of owner: which password its owner approved (a fingerprint of Auth''s hash), since when a session must have typed it, and the code an approval waits on. Closed to the API.';
comment on column public.organization_account_access.sessions_after is 'A session counts only if it typed the password at or after this moment: the change of owner, then each approval.';
comment on column public.organization_account_access.password_seen is 'The fingerprint of the password Auth last wrote for the account, and when (password_changed_at): kept by a trigger on auth.users, so a code is given only to a session that typed the password that is there now.';
alter table public.organization_account_access enable row level security;
revoke all on table public.organization_account_access from public, anon, authenticated;

-- A fingerprint of the hash Auth keeps for an account's password, or null when it has none. Internal.
create or replace function public.organization_password_print(p_account uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select encode(sha256(convert_to(to_jsonb(u) ->> 'encrypted_password', 'UTF8')), 'hex')
  from auth.users u
  where u.id = p_account and coalesce(to_jsonb(u) ->> 'encrypted_password', '') <> '';
$$;
revoke all on function public.organization_password_print(uuid) from public, anon, authenticated;

-- Whether the caller's session typed its password at or after a moment (to the second, as Auth writes it), by the
-- same record of the session organization_recent_password() reads.
create or replace function public.organization_password_typed_since(p_since timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) as m
    where jsonb_typeof(m) = 'object' and m ->> 'method' = 'password'
      and case when (m ->> 'timestamp') ~ '^[0-9]{1,11}$' then to_timestamp((m ->> 'timestamp')::bigint) end
          between date_trunc('second', p_since) and now() + interval '1 minute'
  );
$$;
revoke all on function public.organization_password_typed_since(timestamptz) from public, anon, authenticated;

-- Whether an organization account waits for its owner: its organization changed its owner, and no password was
-- approved since, or the password is no longer the approved one. Internal.
create or replace function public.organization_account_unapproved(p_account uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_account_access a
    where a.account_id = p_account
      and (a.approved_password is null or a.approved_password is distinct from public.organization_password_print(a.account_id))
  );
$$;
revoke all on function public.organization_account_unapproved(uuid) from public, anon, authenticated;

-- Whether the caller is an organization account's session that does not count: the account waits for its owner, or
-- this session did not type the approved password since it was approved. False for everyone else. Policies run it as
-- the person asking, so signed-in people may execute it; it answers only about the caller.
create or replace function public.organization_session_shut()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_account_access a
    where a.account_id = auth.uid()
      and (a.approved_password is null
           or a.approved_password is distinct from public.organization_password_print(a.account_id)
           or not public.organization_password_typed_since(a.sessions_after))
  );
$$;
revoke all on function public.organization_session_shut() from public, anon;
grant execute on function public.organization_session_shut() to authenticated;

-- Auth writes a new password: when, and its fingerprint, are kept for an account that has a row above. It never
-- stands in Auth's way: whatever goes wrong here is swallowed, and an account whose row was not kept up to date is
-- given no code (organization_account_code() compares the fingerprint), which fails closed.
create or replace function public.organization_password_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    update public.organization_account_access
    set password_changed_at = clock_timestamp(),
        password_seen = case when coalesce(new.encrypted_password, '') = '' then null
                             else encode(sha256(convert_to(new.encrypted_password, 'UTF8')), 'hex') end
    where account_id = new.id;
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke all on function public.organization_password_changed() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password') then
    execute 'drop trigger if exists organization_password_changed on auth.users';
    execute 'create trigger organization_password_changed after update of encrypted_password on auth.users
             for each row when (old.encrypted_password is distinct from new.encrypted_password)
             execute function public.organization_password_changed()';
  end if;
end $$;

-- Closes an organization's account, called by the change of owner in its own transaction. Should Auth's tables refuse
-- any of it, the change of owner fails with it: the organization never moves while its account stays open.
create or replace function public.organization_account_shut(p_account uuid, p_org uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_account is null then
    return;
  end if;
  insert into public.organization_account_access (account_id, organization_id, closed_at, sessions_after, password_changed_at)
  values (p_account, p_org, now(), now(), now())
  on conflict (account_id) do update
    set organization_id = excluded.organization_id, closed_at = now(), sessions_after = now(),
        approved_password = null, approved_by = null, approved_at = null, password_seen = null, password_changed_at = now(),
        pending_password = null, pending_code = null, pending_until = null, pending_tries = 0, pending_asked_at = null;
  -- The password the owner before may know stops working, and nothing takes its place until someone resets it.
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password') then
    execute 'update auth.users set encrypted_password = null where id = $1' using p_account;
  end if;
  -- Signed out everywhere: Auth's sessions (their refresh tokens go with them) and the account's second factors.
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using p_account;
  end if;
  if to_regclass('auth.mfa_factors') is not null then
    execute 'delete from auth.mfa_factors where user_id = $1' using p_account;
  end if;
  -- No phone of the owner before keeps receiving the account's notifications.
  delete from public.device_push_tokens where user_id = p_account;
end;
$$;
revoke all on function public.organization_account_shut(uuid, uuid) from public, anon, authenticated;

-- The account asks for the code its owner approves its password with. Only a session that typed the password that
-- is there now, after it was set (a session from an emailed link signs in with the new password first): the code is
-- kept with that password's fingerprint, so it approves that password and no other. Eight digits, good for ten
-- minutes, one every twenty seconds. Returns { status }: 'code' with the code, 'no_password' (set one with Forgot
-- password), 'sign_in' (already approved: sign in again with it), 'wait', or 'open'.
create or replace function public.organization_account_code()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  a public.organization_account_access;
  o public.organizations;
  v_print text;
  v_code text;
begin
  if v_me is null or public.role_of(v_me) <> 'organization' then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  select * into a from public.organization_account_access x where x.account_id = v_me for update;
  if a.account_id is null or not public.organization_session_shut() then
    return jsonb_build_object('status', 'open');
  end if;
  v_print := public.organization_password_print(v_me);
  if v_print is null then
    return jsonb_build_object('status', 'no_password');
  end if;
  if a.approved_password is not distinct from v_print then
    return jsonb_build_object('status', 'sign_in');
  end if;
  if a.password_seen is distinct from v_print or a.password_changed_at is null then
    return jsonb_build_object('status', 'no_password');
  end if;
  if not public.organization_password_typed_since(date_trunc('second', a.password_changed_at) + interval '1 second') then
    raise exception 'Enter this account''s password again.' using errcode = '42501', hint = 'reauthenticate';
  end if;
  if a.pending_asked_at is not null and a.pending_asked_at > now() - interval '20 seconds' then
    return jsonb_build_object('status', 'wait', 'seconds', greatest(1, ceil(extract(epoch from (a.pending_asked_at + interval '20 seconds' - now())))::int));
  end if;
  v_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int) % 100000000)::text, 8, '0');
  update public.organization_account_access
  set pending_password = v_print, pending_code = encode(sha256(convert_to(v_me::text || v_code, 'UTF8')), 'hex'),
      pending_until = now() + interval '10 minutes', pending_tries = 0, pending_asked_at = now()
  where account_id = v_me;
  select * into o from public.organizations x where x.account_id = v_me;
  perform public.ts_audit(v_me, 'organization_account', 'organization.account_code', 'organization', o.id::text, null, null, null, null,
    jsonb_build_object('name', o.name, 'owner', o.owner_id));
  if o.owner_id is not null then
    perform public.notify(o.owner_id, null, 'system', o.name || '''s account shows a code for you',
      'Enter it on the organization''s page with your own password, only if you set the account''s new password yourself. The code is good for ten minutes.',
      '/organizations/' || o.id::text, jsonb_build_object('event', 'organization_account_code', 'organizationId', o.id), 'organization-account:' || o.id::text);
  end if;
  return jsonb_build_object('status', 'code', 'code', v_code, 'minutes', 10);
end;
$$;
revoke all on function public.organization_account_code() from public, anon;
grant execute on function public.organization_account_code() to authenticated;

-- The owner approves the account's password, from their own account, with their own password typed in the last ten
-- minutes and the code the account showed them. Approved is the password the code was made for; every session of the
-- account from before this moment stops counting, so the owner signs in to it once more. A wrong code is counted and
-- the fifth voids the code. Returns { status }: 'approved', 'wrong' (with how many tries are left), 'no_code' (none
-- waits, it ran out, or the password changed since), or 'open' (nothing to approve).
create or replace function public.organization_account_approve(p_org uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  o public.organizations;
  a public.organization_account_access;
  v_code text := regexp_replace(coalesce(p_code, ''), '\s', '', 'g');
  v_tries integer;
begin
  select * into o from public.organizations x where x.id = p_org;
  if v_me is null or o.id is null or o.account_id is null or o.owner_id is distinct from v_me or o.owner_status <> 'accepted' then
    raise exception 'That organization''s account is not yours to open.' using errcode = '42501';
  end if;
  select * into a from public.organization_account_access x where x.account_id = o.account_id for update;
  if a.account_id is null or not public.organization_account_unapproved(o.account_id) then
    return jsonb_build_object('status', 'open');
  end if;
  if public.organization_owner_cannot_approve(p_org) is not null then
    raise exception 'Your account cannot open this organization''s account right now.' using errcode = '42501', hint = 'transfer_owner_unable';
  end if;
  if not public.organization_recent_password() then
    raise exception 'Enter your password again to open the account.' using errcode = '42501', hint = 'reauthenticate';
  end if;
  if a.pending_code is null or a.pending_until is null or a.pending_until <= now()
     or a.pending_password is distinct from public.organization_password_print(o.account_id) then
    return jsonb_build_object('status', 'no_code');
  end if;
  if v_code ~ '^[0-9]{8}$' and a.pending_code = encode(sha256(convert_to(o.account_id::text || v_code, 'UTF8')), 'hex') then
    update public.organization_account_access
    set approved_password = a.pending_password, approved_by = v_me, approved_at = now(), sessions_after = now(),
        pending_password = null, pending_code = null, pending_until = null, pending_tries = 0
    where account_id = o.account_id;
    perform public.ts_audit(v_me, 'organization_owner', 'organization.account_open', 'organization', p_org::text, null, null, null, null,
      jsonb_build_object('name', o.name, 'owner', v_me, 'closed_at', a.closed_at));
    perform public.notify(o.account_id, v_me, 'system', 'Your owner approved this account''s password',
      'The account is open again. Sign in with that password.',
      '/organization', jsonb_build_object('event', 'organization_account_open', 'organizationId', p_org), 'organization-account:' || p_org::text);
    return jsonb_build_object('status', 'approved');
  end if;
  update public.organization_account_access set pending_tries = pending_tries + 1 where account_id = o.account_id returning pending_tries into v_tries;
  perform public.ts_audit(v_me, 'organization_owner', 'organization.account_code_wrong', 'organization', p_org::text, null, null, null, null,
    jsonb_build_object('name', o.name, 'attempts', v_tries));
  if v_tries >= 5 then
    update public.organization_account_access set pending_password = null, pending_code = null, pending_until = null, pending_tries = 0
    where account_id = o.account_id;
    return jsonb_build_object('status', 'no_code');
  end if;
  return jsonb_build_object('status', 'wrong', 'left', 5 - v_tries);
end;
$$;
revoke all on function public.organization_account_approve(uuid, text) from public, anon;
grant execute on function public.organization_account_approve(uuid, text) to authenticated;

-- For the caller alone: the organizations they own whose account waits for them, with why ('owner_changed' or
-- 'password_changed'), since when, whether a password is set and whether a code waits.
create or replace function public.organization_accounts_to_open()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'name', o.name, 'since', a.closed_at,
           'why', case when a.approved_password is null then 'owner_changed' else 'password_changed' end,
           'has_password', public.organization_password_print(a.account_id) is not null,
           'code_waiting', a.pending_code is not null and a.pending_until > now()
                           and a.pending_password is not distinct from public.organization_password_print(a.account_id))
                            order by a.closed_at desc), '[]'::jsonb)
  from public.organization_account_access a
  join public.organizations o on o.id = a.organization_id and o.account_id = a.account_id
  where o.owner_id = auth.uid() and o.owner_status = 'accepted' and public.organization_account_unapproved(a.account_id);
$$;
revoke all on function public.organization_accounts_to_open() from public, anon;
grant execute on function public.organization_accounts_to_open() to authenticated;

-- 82's rule for the student side, with the closed session: it reads and does nothing there.
create or replace function public.student_side_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_business_account(auth.uid()) and not public.organization_account_closed(auth.uid())
    and not public.organization_session_shut();
$$;

-- 82's write block, with the closed session.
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
  if public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  return new;
end;
$$;

-- 82's role in an organization: its account is its owner there only while the session counts, so a closed session
-- changes neither the organization, its people nor its events.
create or replace function public.organization_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select 'owner' from public.organizations o where o.id = p_org and o.account_id = auth.uid() and not public.organization_session_shut()),
    (select m.role from public.organization_members m where m.organization_id = p_org and m.user_id = auth.uid())
  );
$$;

-- The organization's own row, whatever function writes it (organization_account_save() runs as the definer).
create or replace function public.organizations_block_shut_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account uuid;
begin
  if tg_op = 'INSERT' then
    v_account := new.account_id;
  else
    v_account := old.account_id;
  end if;
  if auth.uid() is not null and v_account = auth.uid() and public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function public.organizations_block_shut_account() from public, anon, authenticated;
drop trigger if exists organizations_block_shut_account on public.organizations;
create trigger organizations_block_shut_account before insert or update or delete on public.organizations
  for each row execute function public.organizations_block_shut_account();

-- 88's rule for a closed account's own picture: not for a closed session.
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
    and not public.organization_session_shut()
    and (select count(*) from storage.objects o
         where o.bucket_id = 'uploads' and o.name like 'organizations/' || auth.uid()::text || '/%') < 20;
$$;

-- A closed session deletes none of the account's files (its posts' photos are the organization's), reads none of its
-- notifications and registers no phone for them.
drop policy if exists "objects_organization_shut_delete" on storage.objects;
create policy "objects_organization_shut_delete" on storage.objects
  as restrictive for delete to authenticated using (not (select public.organization_session_shut()));
drop policy if exists notifications_organization_shut on public.notifications;
create policy notifications_organization_shut on public.notifications
  as restrictive for all to authenticated
  using (not (select public.organization_session_shut())) with check (not (select public.organization_session_shut()));
drop policy if exists device_push_tokens_organization_shut on public.device_push_tokens;
create policy device_push_tokens_organization_shut on public.device_push_tokens
  as restrictive for all to authenticated
  using (not (select public.organization_session_shut())) with check (not (select public.organization_session_shut()));

-- Deleting the account deletes its organization with it: not from a closed session. Asked where the account's row
-- goes, on Auth's table, so it holds whatever function deletes it (delete_my_account() differs between this repo's
-- order and production's, and is left as it is). Auth's own deletions carry no session and pass.
create or replace function public.organization_account_keep()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and auth.uid() = old.id and public.organization_session_shut() then
    raise exception 'This organization''s account is closed until its owner approves its password.' using errcode = '42501', hint = 'account_shut';
  end if;
  return old;
end;
$$;
revoke all on function public.organization_account_keep() from public, anon, authenticated;
drop trigger if exists organization_account_keep on auth.users;
create trigger organization_account_keep before delete on auth.users
  for each row execute function public.organization_account_keep();

notify pgrst, 'reload schema';
