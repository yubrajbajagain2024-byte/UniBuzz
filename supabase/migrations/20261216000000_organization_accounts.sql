-- Migration 82: organization accounts, and events from students. Follows 20261215000000_uploads_bucket_private.sql (81).
-- Rollback: rollbacks/20261216000000_organization_accounts.down.sql.
--
-- Until now an organization was a page a student made and its members published events for (migration 61), and an
-- event came from a calendar feed or from such an organization, nothing else. The owner's brief of 2026-12-15:
--
--   * A club, a department or the university itself signs up for its own account, beside the student sign-up, with
--     any address (many clubs have only a Gmail or Outlook mailbox; the owner's choice, 2026-12-15), as a business
--     does: the sign-up says account_type = 'organization', which can never become a student account, and names its
--     campus, since its address proves none. The account's profile gets the role 'organization' and its details live
--     on the organizations row it is tied to (account_id): contact email, phone, location, hours (the business hours
--     format of migration 57), services, and the person who answers for it (owner_id). Staff see the address it signed
--     up with when they review it.
--   * The named owner must be a confirmed student or staff account, is told, and accepts or declines. Nobody is made an
--     owner without agreeing. Staff then verify the organization as they always did (events_console_set_organization),
--     which now needs that acceptance.
--   * Until an organization is verified, active and has its owner, its account is as closed on the student side as a
--     business account (student_side_ok()), and its profile shows to itself, its owner and staff alone. An account
--     that was open and is closed again takes what it posted with it: its posts, Reels, Stories and comments show
--     where its profile does (organization_author_visible()), and come back with it. Hidden, they take nothing new
--     either: no like, comment, reply, vote, save, view, report, card in a chat or follow from a person who may not
--     read them (block_hidden_organization_writes()). The screens already open are told once, as it happens, and
--     take that content off (organizations_announce_visibility(), on Realtime's private topic).
--   * An approved organization uses the feed, posts, Stories, Reels, Events and its profile like a student. It is
--     refused the listings (apartments, roommate posts, the Marketplace, saved listings), classes and course chats;
--     it never opens a conversation (it answers people who wrote first) and joins no group.
--   * Students publish events too: on their verified campus, visible at once, five a day. events.source gains
--     'student' and events gain author_id. A feed's or a verified organization's event is official; a student's is not.
--     Who posted an event is always shown: the organization and its owner, or the student.
--   * 'event' joins the report types; a reported event that staff remove is hidden (events are never deleted by staff).
--
-- The brief as the owner revised it the same day:
--
--   * Orbit by address. An organization whose account is registered with a confirmed address at its own campus's
--     domain posts and interacts on Orbit like a student, whose campus is proved the same way. With any other address
--     it reads Orbit and posts events, nothing else: no post, Reel, Story, like or comment (organization_orbit_ok(),
--     asked at each write). It may change its address to a university one; Supabase Auth changes auth.users.email only
--     once the new address is confirmed, so the next write after that is allowed, with nothing to switch.
--   * A university address is kept (the owner, 2026-12-16). Once an organization account is registered with an address
--     at its own campus's domain, the address changes only to another one there, never back to another kind. The
--     database says so, not the apps alone, since Supabase Auth changes any signed-in account's address when called
--     directly (organization_email_guard(), on auth.users).
--   * Handing the account over. A verified organization names another verified student or staff account to answer for
--     it. Two people must agree (the owner, 2026-12-16; as first written the person named alone did, so whoever held
--     the organization's login could move the account to someone of their choosing): the person named, and the owner
--     in place. Where the owner cannot be reached (graduated, the account lost, gone), a member of staff who may
--     verify that organization (a campus admin for their campus, or the platform's staff) agrees in their place, never
--     for a hand-over that names themselves. Until both have agreed, the owner people see and the account's standing
--     stay as they are; then the new owner replaces the old one on its profile and events. One request an hour, taken
--     back at any time before that. Who was asked is nobody else's business: organization_handovers is closed to the
--     API.
--
-- Adds: the role; organizations.account_id, owner_id, owner_status, owner_invited_at, owner_invites, contact_email,
-- phone, address, hours, services and the kind 'university'; events.author_id; organization_account_closed(),
-- organization_profile_visible(), organization_author_visible() and its policies on feed_posts, post_comments and
-- stories, organization_target_visible(), block_hidden_organization_writes() and its triggers,
-- organizations_announce_visibility() and its trigger, organization_visibility_listener() and the policy
-- organization_visibility_select on realtime.messages (where Realtime is), explore_side_ok(),
-- organization_owner_eligible(); the API's organization_account_open(),
-- organization_account_save(), organization_account_set_owner() and organization_owner_respond(); ts_event_snapshot();
-- the lockouts' triggers and policies (block_organization_explore_writes(), block_organization_saved_listings(),
-- conversations_block_organization(), conversation_members_skip_organization(), organizations_account_scope);
-- organization_orbit_ok(), block_organization_orbit_writes() and its triggers; organization_email_guard() and its
-- triggers on auth.users; organization_handovers, organization_handover_asks (the clock of one request an hour),
-- organization_handovers_mine(), organization_handover_respond(), organization_handover_settle() and the staff's
-- events_console_handover().
-- Replaces: enforce_university_email(), handle_new_user(), verified_university(), student_side_ok(),
-- block_business_social_writes(), can_view_profile_section(), organization_role(), organizations_before_write(),
-- organization_members_guard(), events_before_write(), the events policies, events_console_events(),
-- events_console_organizations(), events_console_set_organization(), ts_snapshot(), ts_author_of() and
-- ts_set_content_status(). Safe to run more than once.

-- -----------------------------------------------------------------------------
-- 1. The role
-- -----------------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('student', 'business_owner', 'business_staff', 'admin', 'organization'));

-- -----------------------------------------------------------------------------
-- 2. What an organization says about itself, its account and its owner
-- -----------------------------------------------------------------------------
alter table public.organizations
  add column if not exists account_id uuid references public.profiles (id) on delete cascade,
  add column if not exists owner_id uuid references public.profiles (id) on delete set null,
  add column if not exists owner_status text not null default 'none',
  add column if not exists owner_invited_at timestamptz,
  add column if not exists owner_invites integer not null default 0,
  add column if not exists contact_email text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists hours jsonb,
  add column if not exists services text[] not null default '{}'::text[];

alter table public.organizations drop constraint if exists organizations_kind_check;
alter table public.organizations add constraint organizations_kind_check
  check (kind in ('club', 'department', 'organization', 'university'));
alter table public.organizations drop constraint if exists organizations_owner_status_check;
alter table public.organizations add constraint organizations_owner_status_check
  check (owner_status in ('none', 'invited', 'accepted', 'declined'));
alter table public.organizations drop constraint if exists organizations_contact_check;
alter table public.organizations add constraint organizations_contact_check check (
  (contact_email is null or (char_length(contact_email) <= 320 and contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'))
  and (phone is null or char_length(phone) <= 40)
  and (address is null or char_length(address) <= 240)
);
-- An organization's hours have a business's shape and take the same check (migration 57's business_hours_valid()),
-- so 57's rollback is refused while this migration stays: rollbacks run newest first.
alter table public.organizations drop constraint if exists organizations_hours_check;
alter table public.organizations add constraint organizations_hours_check check (hours is null or public.business_hours_valid(hours));
-- Twenty services of up to eighty characters each: a list for a profile, not a catalogue.
alter table public.organizations drop constraint if exists organizations_services_check;
alter table public.organizations add constraint organizations_services_check
  check (cardinality(services) <= 20 and char_length(array_to_string(services, '')) <= 1600);
-- One organization per account.
create unique index if not exists organizations_account_once on public.organizations (account_id) where account_id is not null;
create index if not exists organizations_owner_idx on public.organizations (owner_id) where owner_id is not null;

-- A hand-over not finished yet: who a verified organization asked to answer for it next, and who has agreed so far.
-- `accepted_at`: the person asked agreed. `released_at`: the owner in place agreed, or a member of staff in their
-- place (`released_by` says who). Both set, the hand-over happens and the row goes. One at a time. Closed to the API
-- (the account reads its own through organization_account_open(), the two people through
-- organization_handovers_mine()), and its people are auth.users rows, so PostgREST sees no path through it.
create table if not exists public.organization_handovers (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  invited_at timestamptz not null default now(),
  accepted_at timestamptz,
  released_at timestamptz,
  released_by uuid references auth.users (id) on delete set null
);
create index if not exists organization_handovers_user_idx on public.organization_handovers (user_id);
alter table public.organization_handovers enable row level security;
revoke all on public.organization_handovers from public, anon, authenticated;

-- When each organization last asked someone to take its account over: the clock of "one request an hour". It is kept
-- apart from the request itself, whose row goes when the request is taken back, declined or done (so none of those
-- starts the hour again), and apart from the owner's first invitation (organizations.owner_invited_at), which is not
-- a hand-over: an organization opened minutes ago may ask at once. Closed to the API: that an organization asked for
-- a hand-over is nobody else's business, and organizations' own columns are read by everyone.
create table if not exists public.organization_handover_asks (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  asked_at timestamptz not null default now()
);
alter table public.organization_handover_asks enable row level security;
revoke all on public.organization_handover_asks from public, anon, authenticated;

-- The organizations students made before: their first owner is the person who answers for them.
update public.organizations o
set owner_id = m.user_id, owner_status = 'accepted'
from (
  select distinct on (organization_id) organization_id, user_id
  from public.organization_members where role = 'owner' order by organization_id, created_at, user_id
) m
where m.organization_id = o.id and o.account_id is null and o.owner_id is null;

-- -----------------------------------------------------------------------------
-- 3. Who is an organization account, and when it is open
-- -----------------------------------------------------------------------------
-- An organization's account is closed until staff verified the organization, it is not hidden, and its owner accepted.
-- Closed, it sees and does nothing on the student side, like a business account. Internal: policies reach it through
-- student_side_ok().
create or replace function public.organization_account_closed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.role_of(p_user) = 'organization' and not exists (
    select 1 from public.organizations o
    where o.account_id = p_user and o.verified and o.status = 'active' and o.owner_status = 'accepted'
  );
$$;
revoke all on function public.organization_account_closed(uuid) from public, anon, authenticated;

-- Migration 39's rule, with the organization accounts that are not open yet.
create or replace function public.student_side_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_business_account(auth.uid()) and not public.organization_account_closed(auth.uid());
$$;

-- Migration 43's verified campus. A student's is still the campus of their confirmed address. An organization's
-- address proves nothing, so its campus is the one staff verified its organization on, and only while its account is
-- open. Internal, as before.
create or replace function public.verified_university(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case when public.role_of(u.id) = 'organization'
    then (select o.university_id from public.organizations o
          where o.account_id = u.id and o.verified and o.status = 'active' and o.owner_status = 'accepted')
    else public.university_for_email(u.email) end
  from auth.users u
  where u.id = p_user
    and u.email_confirmed_at is not null
    and not public.is_business_account(u.id);
$$;
revoke all on function public.verified_university(uuid) from public, anon, authenticated;

-- Migration 39's write block (posts, comments, likes, follows, Buzz, listings, classes, saved listings), which asked
-- only whether the caller is a business: a closed organization account writes none of them either.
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

-- An organization account's profile shows to everyone signed in once the account is open; before that, to its owner
-- and to staff (the account reads its own row through the policy's first test). Tells the caller nothing else.
create or replace function public.organization_profile_visible(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organizations o
    where o.account_id = p_profile
      and ((o.verified and o.status = 'active' and o.owner_status = 'accepted') or o.owner_id = auth.uid())
  ) or public.ts_role_of(auth.uid()) is not null;
$$;
revoke all on function public.organization_profile_visible(uuid) from public, anon;
grant execute on function public.organization_profile_visible(uuid) to authenticated;

drop policy if exists "profiles_organization_scope" on public.profiles;
create policy "profiles_organization_scope" on public.profiles as restrictive for select to authenticated
  using (role <> 'organization' or id = (select auth.uid()) or public.organization_profile_visible(id));

-- What an organization account posted shows with its profile. An open account posts, comments and shares Stories on
-- Orbit; closed again (its owner stepped down, or staff unverified or hid its organization) its profile is hidden, and
-- what it posted goes with it: left readable, the feed handed students a post whose author they may not read, which
-- the apps cannot draw. It all comes back with the profile once the account is open again. Everyone who is not an
-- organization account passes. Tells the caller what organization_profile_visible() already does, nothing else.
create or replace function public.organization_author_visible(p_author uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.role_of(p_author) is distinct from 'organization'
    or p_author = auth.uid()
    or public.organization_profile_visible(p_author);
$$;
revoke all on function public.organization_author_visible(uuid) from public, anon;
grant execute on function public.organization_author_visible(uuid) to authenticated;

do $$
declare
  t text[];
begin
  foreach t slice 1 in array array[['feed_posts', 'author_id'], ['post_comments', 'user_id'], ['stories', 'author_id']] loop
    if to_regclass('public.' || t[1]) is not null then
      execute format('drop policy if exists %I on public.%I', t[1] || '_organization_scope', t[1]);
      execute format('create policy %I on public.%I as restrictive for select to authenticated using (public.organization_author_visible(%I))', t[1] || '_organization_scope', t[1], t[2]);
    end if;
  end loop;
end $$;

-- Migration 37's rule for a part of a profile (the Liked, Saved, Listings and Classes lists), with the organization
-- accounts: a part shows only where the profile does. It is also what decides whose face stands under a post as
-- "Liked by" (post_likers_many()), so a closed organization's name does not show there either.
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
    when not public.organization_author_visible(p_owner) then false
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

-- What a closed organization posted takes nothing new. The read rule above hides the rows; it does not refuse a write
-- aimed at one by a person who still holds its id (a screen opened before the account closed, an old link, a call
-- to the API), and the older checks (can_see_feed_post(), CampConnect Admin's target_visible()) run with the
-- definer's rights and know nothing of this rule. So every table that holds an interaction asks, as the row is
-- written, whether its writer may read what the row points at.
--
-- Whether the caller may read the post, the comment or the Story a row points at, as far as the organization rule
-- goes; a comment also needs the post it stands under. Any other type, and a row that is gone, is not this rule's
-- to answer. Internal: the triggers below ask it.
create or replace function public.organization_target_visible(p_type text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case p_type
    when 'post' then coalesce((
      select public.organization_author_visible(f.author_id) from public.feed_posts f where f.id = p_id), true)
    when 'comment' then coalesce((
      select public.organization_author_visible(c.user_id)
        and (c.target_type <> 'post' or coalesce((
          select public.organization_author_visible(f.author_id) from public.feed_posts f where f.id = c.target_id), true))
      from public.post_comments c where c.id = p_id), true)
    when 'story' then coalesce((
      select public.organization_author_visible(s.author_id) from public.stories s where s.id = p_id), true)
    else true
  end;
$$;
revoke all on function public.organization_target_visible(text, uuid) from public, anon, authenticated;

-- What is refused: a like, a comment, a save or a view of the hidden post; a reply to the hidden comment, or to anyone's
-- comment under the hidden post, and a vote on either; a like or a view of the hidden Story; a report of the post, the
-- comment or the Story; a card of the post or the Story sent into a chat (guard_message_story_card() would write the
-- account's name and picture into it with the definer's rights); and a follow of the hidden account. The account,
-- the person it named and staff read all of it, so they pass and moderation goes on; a write aimed at anything else
-- passes untouched; taking a like, a save, a vote or a follow back is a delete and is never refused; a report of the
-- account's profile or of a message it sent, which its reader still holds, is left to Trust & Safety as before. A
-- view is dropped without a word, as post_views_check_post() drops the view of a post its viewer may not see; a
-- report is refused in Trust & Safety's own words; the rest in the sentences the older checks use, with the hint
-- 'content_unavailable' beside them: the sentences are other rules' too and the code is every refused write's, so
-- the hint is how an app knows to say the post is gone and take it off the screen (isContentUnavailable() in
-- packages/shared). The inner tests sit in their own IFs, since the tables' columns differ.
create or replace function public.block_hidden_organization_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean := true;
  v_what text := 'This post is not available.';
  v_id text;
begin
  -- Nobody is signed in behind the write (the database's owner, the server's own): no screen that kept an id.
  if auth.uid() is null then
    return new;
  end if;
  if tg_table_name in ('post_likes', 'saved_listings', 'post_views') then
    v_ok := public.organization_target_visible(new.target_type, new.target_id);
  elsif tg_table_name = 'post_comments' then
    v_ok := public.organization_target_visible(new.target_type, new.target_id);
    if v_ok and new.parent_id is not null then
      v_ok := public.organization_target_visible('comment', new.parent_id);
      v_what := 'The comment you are answering is gone';
    end if;
  elsif tg_table_name = 'post_comment_votes' then
    v_ok := public.organization_target_visible('comment', new.comment_id);
    v_what := 'Comment not found';
  elsif tg_table_name in ('story_likes', 'story_views') then
    v_ok := public.organization_target_visible('story', new.story_id);
    v_what := 'This story is no longer available.';
  elsif tg_table_name = 'follows' then
    v_ok := public.organization_author_visible(new.followee_id);
    v_what := 'This account is not available.';
  elsif tg_table_name = 'reports' then
    if not public.organization_target_visible(new.target_type, new.target_id) then
      perform public.ts_fail_for(new.target_type, 'not_found', 'That content isn''t available.');
    end if;
  elsif tg_table_name = 'messages' then
    if new.shared_post is null or jsonb_typeof(new.shared_post) <> 'object' then
      return new;
    end if;
    if tg_op = 'UPDATE' and new.shared_post is not distinct from old.shared_post then
      return new;
    end if;
    v_id := new.shared_post ->> 'target_id';
    if v_id is null or v_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      -- Malformed: messages_shared_post_check refuses it.
      return new;
    end if;
    v_ok := public.organization_target_visible(new.shared_post ->> 'target_type', v_id::uuid);
    if new.shared_post ->> 'target_type' = 'story' then
      v_what := 'This story is no longer available.';
    end if;
  end if;
  if coalesce(v_ok, false) then
    return new;
  end if;
  if tg_table_name in ('post_views', 'story_views') then
    return null;
  end if;
  raise exception '%', v_what using errcode = '42501', hint = 'content_unavailable';
end;
$$;
revoke all on function public.block_hidden_organization_writes() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['post_likes', 'post_comments', 'post_comment_votes', 'saved_listings', 'post_views',
                           'story_likes', 'story_views', 'reports', 'follows', 'messages'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_block_hidden_organization', t);
      execute format('create trigger %I before insert%s on public.%I for each row execute function public.block_hidden_organization_writes()',
                     t || '_block_hidden_organization', case when t = 'messages' then ' or update of shared_post' else '' end, t);
    end if;
  end loop;
end $$;

-- The screens already open. The read rule keeps a closed account's rows out of the next query and the write rule
-- refuses what is aimed at them, but a feed, a Reel or a Story drawn before the account closed stays on its screen
-- until that screen asks again, and asking again on a timer would cost every open app a query a minute for something
-- that happens a few times a term. So the database says it once, as it happens: when an account's organization
-- stops being open (staff hid or unverified it, its owner went) or opens again, one small message goes out on
-- Supabase Realtime's private topic 'organizations:visibility', and each app takes that account's posts, Reels,
-- Stories and comments off its screens, or lets them back, without asking the database anything. The message names
-- the account, the person who answers for it (who still reads all of it, so their own screens keep it) and whether
-- it is open: nothing a student could not see on the account's profile a moment before. A screen that missed it (the
-- app was closed, the connection down) is caught by the two rules above as before. Sent through dynamic SQL, and only
-- where Realtime's function exists: the offline suites and a database without Realtime have nobody to tell. A
-- message that cannot be sent never undoes what staff did.
create or replace function public.organizations_announce_visibility()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_was boolean;
  v_is boolean := false;
  v_row public.organizations;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
    v_is := new.verified and new.status = 'active' and new.owner_status = 'accepted';
  end if;
  v_was := old.verified and old.status = 'active' and old.owner_status = 'accepted';
  -- Organizations students made have no account and post nothing under their own name.
  if v_row.account_id is null or v_was = v_is then
    return null;
  end if;
  if to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, true)'
        using jsonb_build_object('account_id', v_row.account_id, 'owner_id', v_row.owner_id, 'open', v_is),
              'visibility', 'organizations:visibility';
    exception when others then
      raise warning 'organizations_announce_visibility: %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;
revoke all on function public.organizations_announce_visibility() from public, anon, authenticated;
drop trigger if exists organizations_announce_visibility on public.organizations;
create trigger organizations_announce_visibility after update or delete on public.organizations
  for each row execute function public.organizations_announce_visibility();

-- Who may listen: an account on the student side that is not staff. A business account and a closed organization read
-- none of this content, so they have nothing to take off a screen; staff read a hidden account's content (moderation
-- goes on), so their screens keep it. Tells the caller only about themselves.
create or replace function public.organization_visibility_listener()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.student_side_ok() and public.ts_role_of(auth.uid()) is null;
$$;
revoke all on function public.organization_visibility_listener() from public, anon;
grant execute on function public.organization_visibility_listener() to authenticated;

-- Realtime asks, when a client joins a private channel, whether it may read a broadcast message on the topic
-- (migration 40 met that check). Reading is all there is: no policy lets a client write to the topic, so only the
-- trigger above speaks on it. Skipped where there is no realtime schema.
do $$
begin
  if to_regclass('realtime.messages') is null then
    return;
  end if;
  drop policy if exists "organization_visibility_select" on realtime.messages;
  create policy "organization_visibility_select" on realtime.messages
    for select to authenticated
    using (
      (select realtime.topic()) = 'organizations:visibility'
      and realtime.messages.extension = 'broadcast'
      and (select public.organization_visibility_listener())
    );
end
$$;

-- The caller is not an organization account: the test of everything an organization is kept out of (the listings and
-- classes). Tells the caller only about themselves.
create or replace function public.explore_side_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.role_of(auth.uid()) <> 'organization';
$$;
revoke all on function public.explore_side_ok() from public, anon;
grant execute on function public.explore_side_ok() to authenticated;

-- An organization's place on Orbit depends on the address its account is registered with: confirmed and at its own
-- campus's domain, it posts and interacts like a student (whose campus is proved the same way); with any other
-- address it reads. Everyone who is not an organization account passes. Read at each write, so a confirmed change of
-- address counts from the next one. Internal: the account reads its own answer in organization_account_open().
create or replace function public.organization_orbit_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.role_of(p_user) is distinct from 'organization' or exists (
    select 1 from auth.users u
    join public.organizations o on o.account_id = u.id
    where u.id = p_user and u.email_confirmed_at is not null and public.university_for_email(u.email) = o.university_id
  );
$$;
revoke all on function public.organization_orbit_ok(uuid) from public, anon, authenticated;

-- What a reading organization is refused: a post, a Reel or a repost (feed_posts), a Story, a like, a comment, a vote
-- on a comment. Events are its own ground, so a like or a comment on an event (migration 69 keeps them in the posts'
-- tables) and a vote on such a comment pass. Its saved posts, its follows and its answers in chats are not Orbit and
-- stay. The inner tests sit in their own IFs, since only two of the tables have a target_type.
create or replace function public.block_organization_orbit_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.organization_orbit_ok(auth.uid()) then
    return new;
  end if;
  if tg_table_name in ('post_likes', 'post_comments') then
    if new.target_type = 'event' then
      return new;
    end if;
  elsif tg_table_name = 'post_comment_votes' then
    if exists (select 1 from public.post_comments c where c.id = new.comment_id and c.target_type = 'event') then
      return new;
    end if;
  end if;
  raise exception 'Your organization reads Orbit and posts events. To post and interact on Orbit, change its email to a university address.'
    using errcode = '42501';
end;
$$;
revoke all on function public.block_organization_orbit_writes() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['feed_posts', 'post_comments', 'post_likes', 'post_comment_votes', 'stories', 'story_likes'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_block_organization_orbit', t);
      execute format('create trigger %I before insert on public.%I for each row execute function public.block_organization_orbit_writes()', t || '_block_organization_orbit', t);
    end if;
  end loop;
end $$;

-- A university address is kept: once an organization account is registered with an address at its own campus's
-- domain, the address changes only to another one there, never back to another kind (the account would read Orbit
-- again, its earlier posts staying). Supabase Auth changes a signed-in account's address for whoever calls it, so the
-- rule is here and not in the apps alone. Auth keeps the address asked for in auth.users.email_change until its codes
-- are entered: refused there already, where the column exists, so no code is sent for an address that cannot be taken.
-- An account on an outside address has nothing to lose and is not held (the apps offer it a university address only).
-- The owner, fixing an account by hand in SQL, sets app.organization_email to 'on' for that transaction; the API
-- cannot set it.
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
drop trigger if exists organization_email_guard on auth.users;
create trigger organization_email_guard before update of email on auth.users
  for each row execute function public.organization_email_guard();
do $$
begin
  execute 'drop trigger if exists organization_email_change_guard on auth.users';
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email_change') then
    execute 'create trigger organization_email_change_guard before update of email_change on auth.users
             for each row execute function public.organization_email_guard()';
  end if;
end $$;

-- Who may answer for an organization: a confirmed student (a verified campus) or a member of staff, never a business
-- or another organization.
create or replace function public.organization_owner_eligible(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null
    and public.account_confirmed(p_user)
    and public.role_of(p_user) in ('student', 'admin')
    and (public.verified_university(p_user) is not null or public.staff_role_of(p_user) is not null);
$$;
revoke all on function public.organization_owner_eligible(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Sign-up
-- -----------------------------------------------------------------------------
-- Sign-ups stay limited to university addresses, with migration 39's exceptions (a business sign-up, and an invited
-- member of staff where the staff tables exist) and one more: an organization sign-up, which like a business's can
-- never become a student account.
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
     and coalesce(new.raw_user_meta_data ->> 'account_type', '') not in ('business', 'organization')$f$ || v_staff || $f$ then
    raise exception 'Please sign up with your university email address (for example you@txstate.edu).'
      using errcode = 'P0001';
  end if;
  return new;
end;
$body$;
$f$;
end $$;

-- Migration 51's trigger, with the organization sign-up: the profile is an organization's, on the campus it names
-- (one that is open for sign-ups), and its details are kept from the sign-up form. The owner it names is looked up quietly (a signed-out
-- visitor learns nothing about who exists) and told only once the account's address is confirmed and it signs in
-- (organization_account_open). A name already taken on the campus leaves the details for the account to finish.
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
  v_organization boolean := coalesce(v_meta ->> 'account_type', '') = 'organization';
  v_role text := 'student';
  v_business_id uuid;
  v_campus uuid;
  v_owner uuid;
  v_services text[];
begin
  v_name := coalesce(
    nullif(v_meta ->> 'full_name', ''),
    nullif(v_meta ->> 'name', ''),
    split_part(v_email, '@', 1)
  );
  if v_business then
    v_role := case when coalesce(v_meta ->> 'business_invite', '') <> '' then 'business_staff' else 'business_owner' end;
  elsif v_organization then
    v_role := 'organization';
    v_name := coalesce(nullif(left(btrim(v_meta ->> 'organization_name'), 80), ''), v_name);
    -- Its campus is the one it names; an address at a university's own domain needs no naming.
    if (v_meta ->> 'organization_university_id') ~ '^[0-9a-fA-F-]{36}$' then
      select id into v_campus from public.universities where id = (v_meta ->> 'organization_university_id')::uuid and email_domain is not null;
    end if;
    v_campus := coalesce(v_campus, public.university_for_email(new.email));
  end if;

  perform set_config('app.role_change', 'on', true);
  insert into public.profiles (id, full_name, avatar_url, university_id, role, notify_nearby_listings)
  values (
    new.id,
    v_name,
    case when v_organization then null else v_meta ->> 'avatar_url' end,
    case when v_business then null when v_organization then v_campus else public.university_for_email(new.email) end,
    v_role,
    not v_organization
  )
  on conflict (id) do nothing;

  if v_role = 'business_owner' then
    v_campus := null;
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
  elsif v_role = 'organization' then
    if v_campus is not null and char_length(v_name) >= 2 then
      select p.id into v_owner from public.profiles p
      where lower(p.username) = lower(ltrim(btrim(coalesce(v_meta ->> 'organization_owner', '')), '@'))
        and public.organization_owner_eligible(p.id);
      if jsonb_typeof(v_meta -> 'organization_services') = 'array' then
        select coalesce(array_agg(s), '{}'::text[]) into v_services from (
          select left(btrim(x), 80) as s from jsonb_array_elements_text(v_meta -> 'organization_services') as x
          where btrim(x) <> '' limit 20
        ) t;
      end if;
      begin
        insert into public.organizations (university_id, name, kind, description, website, contact_email, phone, address, services, account_id, owner_id, owner_status, created_by)
        values (
          v_campus,
          v_name,
          case when v_meta ->> 'organization_kind' in ('club', 'department', 'organization', 'university') then v_meta ->> 'organization_kind' else 'organization' end,
          nullif(left(btrim(v_meta ->> 'organization_about'), 1000), ''),
          case when (v_meta ->> 'organization_website') ~* '^https://' then left(btrim(v_meta ->> 'organization_website'), 500) end,
          nullif(v_email, ''),
          nullif(left(btrim(v_meta ->> 'organization_phone'), 40), ''),
          nullif(left(btrim(v_meta ->> 'organization_address'), 240), ''),
          coalesce(v_services, '{}'::text[]),
          new.id,
          v_owner,
          case when v_owner is null then 'none' else 'invited' end,
          null
        );
      exception when unique_violation or check_violation then
        -- The account exists and finishes its details once signed in, where it can be told what was wrong.
        null;
      end;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. The organization's row: who may change what
-- -----------------------------------------------------------------------------
-- The caller's role in an organization: 'owner' for its own account and for its owners, 'editor', or null.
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

-- Migration 61's rule, with the account and the owner: a client sets the words, the picture, the contact details, the
-- hours and the services. The campus, the verification, the status, the counter, the account and the owner are the
-- server's. A verified organization keeps its name and kind (staff verified that name; they change it), and an
-- organization account's name, picture and words are copied to its profile, which shows them.
create or replace function public.organizations_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_account boolean;
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  new.contact_email := nullif(lower(btrim(new.contact_email)), '');
  new.phone := nullif(btrim(new.phone), '');
  new.address := nullif(btrim(new.address), '');
  new.services := coalesce(new.services, '{}'::text[]);
  if v_me is null or public.events_console_write() then
    return new;
  end if;
  v_account := public.role_of(v_me) = 'organization';
  if tg_op = 'INSERT' then
    new.verified := false;
    new.verified_at := null;
    new.verified_by := null;
    new.status := 'active';
    new.follower_count := 0;
    new.created_at := now();
    new.owner_invited_at := null;
    new.owner_invites := 0;
    if v_account then
      -- The account's own organization, on the campus it named; its owner is named separately.
      new.created_by := null;
      new.account_id := v_me;
      new.owner_id := null;
      new.owner_status := 'none';
      select p.university_id into new.university_id from public.profiles p where p.id = v_me;
      if new.university_id is null then
        raise exception 'Choose your campus first.' using errcode = '22023';
      end if;
    else
      new.created_by := v_me;
      new.account_id := null;
      new.owner_id := v_me;
      new.owner_status := 'accepted';
      -- The creator's own campus: an organization lives where its owner studies.
      select p.university_id into new.university_id from public.profiles p where p.id = v_me;
      if new.university_id is null then
        raise exception 'Join a campus before creating an organization.' using errcode = '22023';
      end if;
    end if;
  else
    new.university_id := old.university_id;
    new.verified := old.verified;
    new.verified_at := old.verified_at;
    new.verified_by := old.verified_by;
    new.status := old.status;
    new.follower_count := old.follower_count;
    -- An account that is deleted clears its own column here (the foreign keys' "set null"), and that is kept: putting
    -- the old value back would leave the row pointing at nobody, since Postgres does not check a referential action's
    -- result again. It matters when someone deletes their own account, whose session this trigger then runs in.
    new.created_by := case when new.created_by is null and not exists (select 1 from auth.users u where u.id = old.created_by) then null else old.created_by end;
    new.created_at := old.created_at;
    new.account_id := old.account_id;
    new.owner_id := case when new.owner_id is null and not exists (select 1 from public.profiles p where p.id = old.owner_id) then null else old.owner_id end;
    new.owner_status := old.owner_status;
    new.owner_invited_at := old.owner_invited_at;
    new.owner_invites := old.owner_invites;
    if old.verified and (new.name is distinct from old.name or new.kind is distinct from old.kind) then
      raise exception 'A verified organization''s name and kind are changed by UniBuzz staff.' using errcode = '22023';
    end if;
  end if;
  -- The picture must be the caller's own upload in the organizations folder (migration 60's rule for a post's photos).
  if new.avatar_url is not null and (tg_op = 'INSERT' or new.avatar_url is distinct from old.avatar_url) and not public.own_upload_ok(new.avatar_url, v_me, 'organizations') then
    raise exception 'Upload the picture first.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- An organization account's profile says what its organization says: the name staff verify is the name people see.
create or replace function public.organizations_sync_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.account_id is not null and (tg_op = 'INSERT' or new.name is distinct from old.name
      or new.avatar_url is distinct from old.avatar_url or new.description is distinct from old.description) then
    perform set_config('app.organization_sync', 'on', true);
    update public.profiles set full_name = new.name, avatar_url = new.avatar_url, bio = new.description where id = new.account_id;
    perform set_config('app.organization_sync', '', true);
  end if;
  return null;
end;
$$;
revoke all on function public.organizations_sync_profile() from public, anon, authenticated;
drop trigger if exists organizations_sync_profile on public.organizations;
create trigger organizations_sync_profile after insert or update on public.organizations
  for each row execute function public.organizations_sync_profile();

-- …and the profile cannot say otherwise: an organization account's name, picture, words and campus change through its
-- organization (which staff verified), and it is never told about listings.
create or replace function public.profiles_keep_organization()
returns trigger
language plpgsql
as $$
begin
  if old.role = 'organization' and coalesce(current_setting('app.organization_sync', true), '') <> 'on' then
    new.full_name := old.full_name;
    new.avatar_url := old.avatar_url;
    new.bio := old.bio;
    new.university_id := old.university_id;
    new.program := null;
    new.graduation_year := null;
    new.notify_nearby_listings := false;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_keep_organization() from public, anon, authenticated;
drop trigger if exists profiles_keep_organization on public.profiles;
create trigger profiles_keep_organization before update on public.profiles
  for each row execute function public.profiles_keep_organization();

-- Migration 61's guard. An organization with an account always has that account, so its people may all leave; and a
-- member is a student: neither a business nor another organization.
create or replace function public.organization_members_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_flag text;
  v_next uuid;
begin
  if tg_op in ('DELETE', 'UPDATE') and old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (select 1 from public.organization_members m where m.organization_id = old.organization_id and m.user_id <> old.user_id and m.role = 'owner')
     -- Not while the organization or the person is being deleted (the cascade must go through).
     and exists (select 1 from public.organizations o where o.id = old.organization_id and o.account_id is null)
     and exists (select 1 from public.profiles p where p.id = old.user_id) then
    raise exception 'An organization needs at least one owner.' using errcode = '22023';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (public.is_business_account(new.user_id) or public.role_of(new.user_id) = 'organization') then
    raise exception 'Only students can be members.' using errcode = '22023';
  end if;
  -- A student-made organization shows one owner as the person who answers for it: when that one leaves or steps down,
  -- the next owner is shown.
  if tg_op in ('DELETE', 'UPDATE') and old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.organizations o where o.id = old.organization_id and o.account_id is null and o.owner_id = old.user_id) then
    select m.user_id into v_next from public.organization_members m
    where m.organization_id = old.organization_id and m.user_id <> old.user_id and m.role = 'owner' order by m.created_at, m.user_id limit 1;
    if v_next is not null then
      v_flag := current_setting('app.events_console', true);
      perform set_config('app.events_console', 'on', true);
      update public.organizations set owner_id = v_next, owner_status = 'accepted' where id = old.organization_id;
      perform set_config('app.events_console', coalesce(v_flag, ''), true);
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

-- An account's organization shows with its account: to everyone signed in once the owner accepted and staff verified
-- it; before that to the account, to the person it named (who must read it to answer) and to staff. Otherwise anyone
-- could put a student's name beside an organization they never agreed to answer for. Organizations students made
-- themselves (no account) show as before.
drop policy if exists organizations_account_scope on public.organizations;
create policy organizations_account_scope on public.organizations as restrictive for select to authenticated
  using (
    account_id is null
    or (verified and owner_status = 'accepted')
    or account_id = (select auth.uid())
    or owner_id = (select auth.uid())
    or (select public.events_staff())
  );

-- -----------------------------------------------------------------------------
-- 6. The organization account's own functions
-- -----------------------------------------------------------------------------
-- Tell the named owner (once per naming). Internal.
create or replace function public.organization_invite_owner(p_org uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.organizations;
  v_flag text := current_setting('app.events_console', true);
begin
  select * into o from public.organizations x where x.id = p_org;
  if o.id is null or o.owner_id is null or o.owner_status <> 'invited' or o.owner_invited_at is not null then
    return;
  end if;
  perform set_config('app.events_console', 'on', true);
  update public.organizations set owner_invited_at = now(), owner_invites = owner_invites + 1 where id = p_org;
  perform set_config('app.events_console', coalesce(v_flag, ''), true);
  perform public.notify(o.owner_id, null, 'system', o.name || ' named you as its owner',
    'Accept only if you run this organization on UniBuzz: your name is shown on its profile and events.',
    '/organizations/' || o.id::text, jsonb_build_object('event', 'organization_owner_invite', 'organizationId', o.id),
    'organization-owner:' || o.id::text);
end;
$$;
revoke all on function public.organization_invite_owner(uuid) from public, anon, authenticated;

-- What an organization account reads when it signs in: its organization (null when the sign-up could not keep the
-- details, so it finishes them), its owner, whether the account is open, whether it posts on Orbit or only reads it,
-- the address it is registered with, and whoever it asked to take the account over (with who has agreed so far: the
-- person asked, `accepted`; the owner in place or staff for them, `released`). The owner's invitation is sent here, the
-- first time the account signs in: only a confirmed address can sign in, so a sign-up nobody confirmed tells no one.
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

-- The account makes its organization (when the sign-up could not) or changes its details. Everything goes through the
-- row's own trigger, which keeps what is the server's.
create or replace function public.organization_account_save(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_services text[];
begin
  if v_me is null or public.role_of(v_me) <> 'organization' then
    raise exception 'Only an organization account can do this.' using errcode = '42501';
  end if;
  if not public.account_confirmed(v_me) then
    raise exception 'Confirm your email address first.' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'services') = 'array' then
    select coalesce(array_agg(s), '{}'::text[]) into v_services from (
      select left(btrim(x), 80) as s from jsonb_array_elements_text(p -> 'services') as x where btrim(x) <> '' limit 20
    ) t;
  end if;
  select o.id into v_id from public.organizations o where o.account_id = v_me;
  if v_id is null and (p ->> 'university_id') ~ '^[0-9a-fA-F-]{36}$' then
    -- No organization yet: the campus may still be chosen (one that is open for sign-ups).
    perform set_config('app.organization_sync', 'on', true);
    update public.profiles set university_id = (select u.id from public.universities u where u.id = (p ->> 'university_id')::uuid and u.email_domain is not null)
    where id = v_me;
    perform set_config('app.organization_sync', '', true);
  end if;
  begin
    if v_id is null then
      insert into public.organizations (university_id, name, kind, description, website, avatar_url, contact_email, phone, address, hours, services)
      values (null, p ->> 'name', coalesce(nullif(p ->> 'kind', ''), 'organization'), nullif(btrim(p ->> 'description'), ''),
        nullif(btrim(p ->> 'website'), ''), nullif(p ->> 'avatar_url', ''), p ->> 'contact_email', p ->> 'phone', p ->> 'address',
        case when jsonb_typeof(p -> 'hours') = 'object' then p -> 'hours' end, coalesce(v_services, '{}'::text[]))
      returning id into v_id;
    else
      update public.organizations set
        name = coalesce(nullif(btrim(p ->> 'name'), ''), name),
        kind = coalesce(nullif(p ->> 'kind', ''), kind),
        description = case when p ? 'description' then nullif(btrim(p ->> 'description'), '') else description end,
        website = case when p ? 'website' then nullif(btrim(p ->> 'website'), '') else website end,
        avatar_url = case when p ? 'avatar_url' then nullif(p ->> 'avatar_url', '') else avatar_url end,
        contact_email = case when p ? 'contact_email' then p ->> 'contact_email' else contact_email end,
        phone = case when p ? 'phone' then p ->> 'phone' else phone end,
        address = case when p ? 'address' then p ->> 'address' else address end,
        hours = case when p ? 'hours' then (case when jsonb_typeof(p -> 'hours') = 'object' then p -> 'hours' end) else hours end,
        services = case when p ? 'services' then coalesce(v_services, '{}'::text[]) else services end
      where id = v_id;
    end if;
  exception
    when unique_violation then
      raise exception 'An organization on your campus already has that name.' using errcode = '23505';
    when check_violation or not_null_violation then
      raise exception 'Check the details: a name of 2 to 80 characters, a website starting with https://, and valid hours.' using errcode = '22023';
  end;
  return v_id;
end;
$$;
revoke all on function public.organization_account_save(jsonb) from public, anon;
grant execute on function public.organization_account_save(jsonb) to authenticated;

-- The account names the person who answers for it, by username. Before staff verified the organization the name
-- replaces the last one (five times at most, so nobody is pestered with invitations). A verified organization hands
-- its account over instead: the person it names and the owner in place are both asked, and until both agreed
-- (organization_handover_respond(); staff for an owner who cannot be reached, events_console_handover()), the owner
-- people see and the account's standing stay as they are; once an hour at most, counted from the last request to
-- hand over alone (organization_handover_asks), never from the owner's first invitation. An empty name withdraws a
-- hand-over that has not happened yet, whoever agreed so far.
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

-- The named owner accepts, declines, or later steps down. Accepting makes them an owner among the organization's
-- people; stepping down from a verified organization unverifies it (its events wait again), since nobody answers for
-- it any more, and ends a hand-over that was waiting. The account is told either way. A hand-over's two people
-- answer in organization_handover_respond().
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

-- A hand-over that both people agreed to happens: the person asked takes the owner's place, the organization stays
-- verified, the owner before is no longer among its people, and all three are told. One side alone: the account is
-- told who is still awaited. Internal: the two people reach it through organization_handover_respond(), staff
-- through events_console_handover().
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

-- The two people of a hand-over answer: the person asked to take the account, and the owner in place. Either one
-- declining ends it, and nothing changes. It happens once both agreed, in either order.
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

-- The hand-overs waiting on the caller, for the caller alone: as the person asked to take an account (`side`
-- 'incoming'), or as the owner in place (`side` 'current'), with who has agreed so far and who was asked.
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

-- -----------------------------------------------------------------------------
-- 7. What an organization account is kept out of
-- -----------------------------------------------------------------------------
-- The listings and classes: nothing of them reaches an organization's session, and it writes none.
create or replace function public.block_organization_explore_writes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.role_of(auth.uid()) = 'organization' then
    raise exception 'Organization accounts do not use listings, saved listings or classes.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.block_organization_explore_writes() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['apartments', 'roommate_posts', 'items', 'profile_classes'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_block_organization', t);
      execute format('create trigger %I before insert on public.%I for each row execute function public.block_organization_explore_writes()', t || '_block_organization', t);
    end if;
  end loop;
  foreach t in array array['apartments', 'roommate_posts', 'items', 'profile_classes', 'course_groups'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_no_organization_session', t);
      execute format('create policy %I on public.%I as restrictive for select to authenticated using ((select public.explore_side_ok()))', t || '_no_organization_session', t);
    end if;
  end loop;
end $$;

-- saved_listings holds saved posts too (target_type 'post'), which an organization account keeps like anyone: only a
-- saved listing is refused and hidden.
create or replace function public.block_organization_saved_listings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.target_type <> 'post' and public.role_of(auth.uid()) = 'organization' then
    raise exception 'Organization accounts do not use listings, saved listings or classes.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.block_organization_saved_listings() from public, anon, authenticated;
drop trigger if exists saved_listings_block_organization on public.saved_listings;
create trigger saved_listings_block_organization before insert on public.saved_listings
  for each row execute function public.block_organization_saved_listings();
drop policy if exists saved_listings_no_organization_session on public.saved_listings;
create policy saved_listings_no_organization_session on public.saved_listings as restrictive for select to authenticated
  using (target_type = 'post' or (select public.explore_side_ok()));

-- Conversations: an organization answers people who wrote to it first. It opens no conversation of any kind (a direct
-- one, a group, a listing's inquiry, a reply to a story: every one starts with this insert), and nobody puts it in a
-- group (the row is skipped, so the rest of the group is still made). A closed account is in no new conversation at
-- all (to the person writing, it is not there), and writes no message in one it had while it was open: the chat's own
-- rule (chat_write_problem()) asks student_side_ok(), which a closed account fails. That refusal keeps the sentence a
-- missing account gets and carries the write rule's hint, 'content_unavailable': a Message button or a Story's reply
-- row left on a screen from before the account closed says "no longer available" by it, as a refused like does.
create or replace function public.conversations_block_organization()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.role_of(auth.uid()) = 'organization' then
    raise exception 'Organizations reply to people who message them first.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.conversations_block_organization() from public, anon, authenticated;
drop trigger if exists conversations_block_organization on public.conversations;
create trigger conversations_block_organization before insert on public.conversations
  for each row execute function public.conversations_block_organization();

create or replace function public.conversation_members_skip_organization()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.role_of(new.user_id) = 'organization' then
    if exists (select 1 from public.conversations c where c.id = new.conversation_id and c.type = 'group') then
      return null;
    end if;
    if public.organization_account_closed(new.user_id) then
      raise exception 'User not found' using hint = 'content_unavailable';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.conversation_members_skip_organization() from public, anon, authenticated;
drop trigger if exists conversation_members_skip_organization on public.conversation_members;
create trigger conversation_members_skip_organization before insert on public.conversation_members
  for each row execute function public.conversation_members_skip_organization();

-- A vote in a Buzz poll is a Buzz write like a vote on a post: it joins the tables migration 39's trigger guards.
do $$
begin
  if to_regclass('public.buzz_poll_votes') is not null then
    drop trigger if exists buzz_poll_votes_block_business on public.buzz_poll_votes;
    create trigger buzz_poll_votes_block_business before insert on public.buzz_poll_votes
      for each row execute function public.block_business_social_writes();
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 8. Events from students
-- -----------------------------------------------------------------------------
alter table public.events add column if not exists author_id uuid references public.profiles (id) on delete cascade;
alter table public.events drop constraint if exists events_source_check;
alter table public.events add constraint events_source_check check (source in ('feed', 'organization', 'student'));
-- A feed's event may name an organization; an organization's always does; a student's never does and names its author.
alter table public.events drop constraint if exists events_needs_organization_check;
alter table public.events add constraint events_needs_organization_check
  check (source = 'feed' or (source = 'organization' and organization_id is not null) or (source = 'student' and organization_id is null));
alter table public.events drop constraint if exists events_author_check;
alter table public.events add constraint events_author_check check ((source = 'student') = (author_id is not null));
create index if not exists events_author_idx on public.events (author_id, starts_at) where author_id is not null;

-- Migration 61's rule for an organization's event, and a student's own beside it: on the campus their address proves,
-- theirs to schedule and cancel, shown at once, five a day. An organization account's event is its organization's
-- without saying so. An event never changes kind.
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
  if tg_op = 'UPDATE' then
    new.organization_id := old.organization_id;
    new.author_id := old.author_id;
    new.source := case when old.source = 'student' then 'student' else 'organization' end;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.save_count := old.save_count;
    new.click_count := old.click_count;
  else
    if new.organization_id is null and public.role_of(v_me) = 'organization' then
      select o.id into new.organization_id from public.organizations o where o.account_id = v_me;
      if new.organization_id is null then
        raise exception 'Finish your organization''s details first.' using errcode = '22023';
      end if;
    end if;
    new.source := case when new.organization_id is null then 'student' else 'organization' end;
    new.author_id := case when new.organization_id is null then v_me end;
    new.created_by := v_me;
    new.created_at := now();
    new.save_count := 0;
    new.click_count := 0;
  end if;
  new.feed_id := null;
  new.external_uid := null;
  if new.source = 'student' then
    if tg_op = 'INSERT' then
      new.university_id := public.verified_university(v_me);
      if new.university_id is null then
        raise exception 'Confirm your university email address before posting an event.' using errcode = '22023';
      end if;
      if (select count(*) from public.events e where e.author_id = v_me and e.created_at > now() - interval '1 day') >= 5 then
        raise exception 'You have posted five events today. Try again tomorrow.' using errcode = '22023';
      end if;
    else
      new.university_id := old.university_id;
    end if;
    -- The author chooses between scheduled and cancelled; hidden stays hidden once staff hid it.
    if tg_op = 'UPDATE' and old.status = 'hidden' then
      new.status := 'hidden';
    elsif new.status not in ('scheduled', 'cancelled') then
      new.status := 'scheduled';
    end if;
  else
    select o.verified, o.university_id into v_verified, new.university_id from public.organizations o where o.id = new.organization_id;
    -- Members choose between scheduled and cancelled; the rest is the server's: pending until the organization is
    -- verified, and hidden stays hidden once staff hid it.
    if tg_op = 'UPDATE' and old.status = 'hidden' then
      new.status := 'hidden';
    elsif not coalesce(v_verified, false) then
      new.status := 'pending';
    elsif new.status not in ('scheduled', 'cancelled') then
      new.status := 'scheduled';
    end if;
  end if;
  if new.image_url is not null and (tg_op = 'INSERT' or new.image_url is distinct from old.image_url) and not public.own_upload_ok(new.image_url, v_me, 'events') then
    raise exception 'Upload the photo first.' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- A muted, suspended or banned student posts no event, as they post nothing else (migration 41's guard; an
-- organization's event has no author_id and is let through, as before).
drop trigger if exists ts_guard_write on public.events;
create trigger ts_guard_write before insert on public.events
  for each row execute function public.ts_guard_public_write('author_id', 'public');

-- Who sees an event: as before, and a student's event not across a block; its author always sees their own.
drop policy if exists "events_read" on public.events;
create policy "events_read" on public.events for select
  using (
    (status in ('scheduled', 'cancelled')
      and (organization_id is null or exists (select 1 from public.organizations o where o.id = organization_id and o.status = 'active'))
      and (author_id is null or not public.is_blocked_either_way(author_id)))
    or public.organization_can_edit(organization_id)
    or author_id = (select auth.uid())
    or (select public.events_staff())
  );
drop policy if exists "events_write_member" on public.events;
create policy "events_write_member" on public.events for insert to authenticated
  with check ((select public.student_side_ok())
    and (public.organization_can_edit(organization_id) or (organization_id is null and author_id = (select auth.uid()))));
drop policy if exists "events_update_member" on public.events;
create policy "events_update_member" on public.events for update to authenticated
  using (public.organization_can_edit(organization_id) or author_id = (select auth.uid()))
  with check (public.organization_can_edit(organization_id) or author_id = (select auth.uid()));
drop policy if exists "events_delete_member" on public.events;
create policy "events_delete_member" on public.events for delete to authenticated
  using (public.organization_can_edit(organization_id) or author_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 9. Staff: the review sees the new details, and verifying needs the owner
-- -----------------------------------------------------------------------------
-- Migration 75's list, with who posted a student's event.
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
      e.organization_id, o.name as organization_name, o.verified as organization_verified, e.feed_id, f.name as feed_name,
      e.author_id, a.username as author_username, a.full_name as author_name
    from public.events e
    join public.universities u on u.id = e.university_id
    left join public.organizations o on o.id = e.organization_id
    left join public.event_feeds f on f.id = e.feed_id
    left join public.profiles a on a.id = e.author_id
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

-- Migration 75's list, with the account, the contact details, the owner, and a hand-over that is waiting (the filter
-- `handover` lists those alone).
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

-- Migration 75's function. An organization with an account is verified only once the person it named accepted; the
-- account is told when it is approved, taken back or hidden.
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
  if v_verified and not v_old.verified and v_old.account_id is not null and v_old.owner_status <> 'accepted' then
    perform public.ts_fail('validation_failed', 'The person this organization named as its owner has not accepted yet.');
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
  if v_old.account_id is not null and (v_verified <> v_old.verified or v_status <> v_old.status) then
    perform public.notify(v_old.account_id, null, 'system',
      case when v_verified and v_status = 'active' then 'Your organization is approved' else 'Your organization is under review' end,
      case when v_verified and v_status = 'active' then 'Your account is open: post, share stories and publish official events.'
           else 'Your account is closed while UniBuzz staff review it.' end,
      '/organization', jsonb_build_object('event', 'organization_review', 'organizationId', p_org), 'organization-review:' || p_org::text);
  end if;
  perform public.ts_audit(auth.uid(), v_role, 'organization.' || case when v_verified <> v_old.verified then (case when v_verified then 'verify' else 'unverify' end) else v_status end,
    'organization', p_org::text, null, null, null, nullif(btrim(coalesce(p_note, '')), ''), jsonb_build_object('name', v_old.name, 'verified', v_verified, 'status', v_status));
  return jsonb_build_object('id', p_org, 'verified', v_verified, 'status', v_status);
end;
$$;

-- Staff agree to a hand-over in place of an owner who cannot be reached (graduated, the account lost, gone), or end
-- it. Whoever may verify the organization may: the platform's staff, or a campus admin for their campus. Never for a
-- hand-over that names the member of staff themselves: that one takes a colleague. The person asked still has to
-- accept. Audited.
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

-- -----------------------------------------------------------------------------
-- 10. Reports: 'event' joins the types (every type allowed today stays)
-- -----------------------------------------------------------------------------
do $$
declare
  v_have text[];
  v_all text[];
begin
  select array_agg(distinct m[1]) into v_have
  from pg_constraint c cross join lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
  where c.conrelid = 'public.reports'::regclass and c.conname = 'reports_target_type_check';
  select array_agg(distinct t order by t) into v_all
  from unnest(coalesce(v_have, '{}'::text[]) || array['event']) as t;
  alter table public.reports drop constraint if exists reports_target_type_check;
  execute format('alter table public.reports add constraint reports_target_type_check check (target_type in (%s))',
                 (select string_agg(quote_literal(t), ', ' order by t) from unnest(v_all) as t));
end
$$;

-- What a moderator sees of a reported event. Staff functions only: no API role may call it.
create or replace function public.ts_event_snapshot(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e public.events;
  v_host text;
begin
  select * into e from public.events x where x.id = p_id;
  if not found then
    return null;
  end if;
  v_host := case e.source
    when 'student' then 'A student''s event (unofficial)'
    when 'organization' then 'From ' || coalesce((select o.name from public.organizations o where o.id = e.organization_id), 'an organization')
    else 'From a campus calendar' end;
  return jsonb_build_object(
    'entityType', 'event', 'entityId', p_id, 'status', case when e.status = 'hidden' then 'hidden' else 'active' end,
    'universityId', e.university_id, 'surface', 'event', 'label', 'event',
    'autoHideImmune', false, 'createdAt', public.ts_ms(e.created_at), 'href', '/events/' || p_id::text,
    'fields', jsonb_build_array(
      jsonb_build_object('field', 'title', 'text', e.title),
      jsonb_build_object('field', 'body', 'text', coalesce(e.description, '')),
      jsonb_build_object('field', 'host', 'text', v_host),
      jsonb_build_object('field', 'place', 'text', coalesce(e.location, ''))),
    'media', case when coalesce(e.image_url, '') <> '' then jsonb_build_array(jsonb_build_object('url', e.image_url, 'kind', 'image')) else '[]'::jsonb end,
    'parent', null);
end;
$$;
revoke all on function public.ts_event_snapshot(uuid) from public, anon, authenticated;

-- Migration 64's ts_snapshot(), with an event read first; every other type goes on exactly as before.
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
  if p_type = 'event' then
    return public.ts_event_snapshot(p_id);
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

-- Migration 62's ts_author_of(), with an event: the student who posted it, or the organization's account (its owner
-- where it has none). A calendar's event has no author.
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
  if p_type = 'event' then
    return (select coalesce(e.author_id, o.account_id, o.owner_id)
            from public.events e left join public.organizations o on o.id = e.organization_id where e.id = p_id);
  end if;
  if public.ts_is_anon(p_type) then
    return public.buzz_v2_author_of(case when p_type = 'buzz_comment' then 'buzz_reply' else p_type end, p_id);
  end if;
  return public.ts_public_author_of(p_type, p_id);
end;
$$;

-- Migration 64's ts_set_content_status(), with an event: hidden or removed, it is hidden (staff never delete an
-- event); made active again, it is scheduled. Every other type goes on exactly as before.
create or replace function public.ts_set_content_status(p_type text, p_id uuid, p_status text, p_immune boolean default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hidden timestamptz;
  v_flag text;
begin
  if public.ts_is_anon(p_type) then
    perform public.buzz_v2_set_status(case when p_type = 'buzz_comment' then 'buzz_reply' else p_type end, p_id, p_status, p_immune);
  elsif p_type = 'event' then
    v_flag := current_setting('app.events_console', true);
    perform set_config('app.events_console', 'on', true);
    if p_status in ('hidden', 'removed') then
      update public.events set status = 'hidden' where id = p_id and status <> 'hidden';
    elsif p_status = 'active' then
      update public.events set status = 'scheduled' where id = p_id and status = 'hidden';
    end if;
    perform set_config('app.events_console', coalesce(v_flag, ''), true);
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

notify pgrst, 'reload schema';
