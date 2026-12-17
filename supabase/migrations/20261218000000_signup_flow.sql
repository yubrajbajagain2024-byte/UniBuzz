-- Migration 84: the sign-up flow for students and professors. Follows 20261217000000_buzz_students.sql (83) in this
-- folder and builds on the profiles and classes of migrations 14 and 24 (profile_classes, term_end(),
-- can_view_profile_section()), the roles of 39 and 82 (role_of(), student_side_ok(), explore_side_ok(), keep_role()'s
-- app.role_change flag) and the organizations of 61.
-- Rollback: rollbacks/20261218000000_signup_flow.down.sql.
--
-- Sign-up becomes a short ordered flow instead of one form: who you are (a student or a professor), the account, your
-- studies, your courses, where you come from, your profile, and then people and organizations to follow. This is what
-- the database keeps for it, and the rules it holds whatever a screen sends:
--
--   * A member is a student or a professor (profiles.academic_role). It is what the person says about themselves, not
--     a permission: both are student-side accounts (profiles.role stays 'student') and every access rule is unchanged.
--     It is chosen while signing up; once the flow is finished only the database's owner changes it.
--   * profiles.onboarded_at says the flow was finished (or left with "Finish later"). The apps send a new member to
--     the flow while it is null. Accounts from before this migration get the time it ran, so nobody is sent back.
--   * profiles.start_year: the year a student started, beside graduation_year (the class year).
--   * Hometown and high school are personal. They live in profile_background, closed to the API: the person reads
--     and writes their own through my_background() and set_background(), and chooses for each whether it shows on
--     their profile. Both start as "for suggestions only". shown_background() hands another person only what is
--     shown. A field that is not shown still ranks people_to_follow(), but is never named there.
--   * course_catalog: each university's courses, so a class is picked, not typed, and the same course has the same
--     code on every profile. Read by student-side accounts; written by no API role (course_catalog_import(), for the
--     service role and the database's owner). universities.term_system says which terms a school has.
--   * people_to_follow(): people at the caller's university they do not follow yet, ranked by what they share: the
--     class year, then the major, then courses, then the high school, then the hometown. It returns why, but only
--     what the caller may already see of the other person (see the function).
--   * organizations_to_follow(): the caller's campus's organizations, those matching their major first (departments
--     before clubs), then their class year, their hometown and their high school, then the rest.
--   * onboarding_state(): which steps the caller left empty, for the "finish your profile" prompt.
--
-- Adds: profiles.academic_role, start_year, onboarded_at; universities.term_system; profile_background;
-- course_catalog; fold_text(), major_key(), school_key(), place_key(), place_region(), us_state_code(),
-- suggestable_account(), profiles_keep_onboarding() and its trigger, profile_background_keys() and its trigger,
-- my_background(), set_background(), shown_background(), set_academic_role(), finish_onboarding(),
-- onboarding_state(), course_catalog_search(), course_catalog_import(), people_to_follow(), organizations_to_follow().
-- Replaces: handle_new_user(). Safe to run more than once.

-- -----------------------------------------------------------------------------
-- 1. The profile: student or professor, the year they started, and whether the flow is finished
-- -----------------------------------------------------------------------------
alter table public.profiles add column if not exists academic_role text not null default 'student';
alter table public.profiles drop constraint if exists profiles_academic_role_check;
alter table public.profiles add constraint profiles_academic_role_check check (academic_role in ('student', 'professor'));
alter table public.profiles add column if not exists start_year integer;
alter table public.profiles drop constraint if exists profiles_start_year_check;
alter table public.profiles add constraint profiles_start_year_check check (start_year is null or start_year between 1950 and 2100);

-- Added with a default so every account that exists gets the time this ran without a trigger firing, then the default
-- goes: a profile made from here on starts with none. Only the first run does this, so running the file again does not
-- mark the people who signed up in between.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'onboarded_at') then
    alter table public.profiles add column onboarded_at timestamptz default now();
    alter table public.profiles alter column onboarded_at drop default;
  end if;
end $$;

-- profiles is granted column by column since migration 22, to signed-in people only since 79.
grant select (academic_role, start_year, onboarded_at) on table public.profiles to authenticated;

-- Both are ordinary columns under profiles_update_own, so a trigger holds the rules: the flow is finished once and its
-- time is the database's; student or professor is the person's to say until then, and the owner's afterwards (the
-- transaction-local flag app.role_change, which the sign-up trigger and grant_role() raise). A business or an
-- organization account is neither.
create or replace function public.profiles_keep_onboarding()
returns trigger
language plpgsql
as $$
begin
  if current_setting('app.role_change', true) is distinct from 'on' then
    if old.onboarded_at is not null then
      new.onboarded_at := old.onboarded_at;
      new.academic_role := old.academic_role;
    elsif new.onboarded_at is not null then
      new.onboarded_at := now();
    end if;
    if old.role not in ('student', 'admin') then
      new.academic_role := 'student';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_keep_onboarding() from public, anon, authenticated;
drop trigger if exists profiles_keep_onboarding on public.profiles;
create trigger profiles_keep_onboarding
  before update of academic_role, onboarded_at on public.profiles
  for each row execute function public.profiles_keep_onboarding();

-- The role step of the flow for an account made without one (Google sign-in carries no form): the person says which
-- they are. Refused once the flow is finished, in words the apps show.
create or replace function public.set_academic_role(p_role text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v uuid := auth.uid();
  v_done timestamptz;
  v_kind text;
begin
  if v is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('student', 'professor') then
    raise exception 'Choose student or professor.' using errcode = '22023';
  end if;
  select p.onboarded_at, p.role into v_done, v_kind from public.profiles p where p.id = v;
  if v_kind is null or v_kind not in ('student', 'admin') then
    raise exception 'This account is not a student''s or a professor''s.' using errcode = '22023';
  end if;
  if v_done is not null then
    raise exception 'Your account type is set. Contact support to change it.' using errcode = '22023';
  end if;
  update public.profiles set academic_role = p_role where id = v;
  return p_role;
end;
$$;
revoke all on function public.set_academic_role(text) from public, anon;
grant execute on function public.set_academic_role(text) to authenticated;

-- The end of the flow, or "Finish later": from here on the apps open Home, and the prompt asks for what was skipped.
create or replace function public.finish_onboarding()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v uuid := auth.uid();
  v_at timestamptz;
begin
  if v is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;
  update public.profiles set onboarded_at = now() where id = v and onboarded_at is null;
  select p.onboarded_at into v_at from public.profiles p where p.id = v;
  return v_at;
end;
$$;
revoke all on function public.finish_onboarding() from public, anon;
grant execute on function public.finish_onboarding() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Text as it is compared: a major, a high school, a hometown
-- -----------------------------------------------------------------------------
-- Lower case, accents and punctuation gone, spaces collapsed: "São Paulo", "sao  paulo" and "Sao-Paulo" are one.
create or replace function public.fold_text(p text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(
    translate(lower(coalesce(p, '')), 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'),
    '[^a-z0-9]+', ' ', 'g'));
$$;

-- A major (a professor's department) as two people's are compared: "B.S. in Computer Science", "Computer Science
-- major" and "Department of Computer Science" are all "computer science". Null for none.
create or replace function public.major_key(p text)
returns text
language sql
immutable
as $$
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    public.fold_text(p),
    '^(bachelor|master)s? of [a-z ]+? in ', ''),
    '^((b|m) ?(s|a|f ?a|b ?a)|ph ?d|major|degree)( in)? ', ''),
    '^(department|dept|school|college) of ', ''),
    ' (major|department|dept)$', '')), '');
$$;

-- A high school without the words every school shares: "Westlake High School", "Westlake HS" and "westlake high" are one.
create or replace function public.school_key(p text)
returns text
language sql
immutable
as $$
  select nullif(coalesce(
    nullif(btrim(regexp_replace(public.fold_text(p), ' (senior )?(high school|secondary school|high|hs|school)$', '')), ''),
    public.fold_text(p)), '');
$$;

-- A hometown's city: what stands before the first comma. "Austin, TX", "Austin, Texas" and "Austin" are one city.
create or replace function public.place_key(p text)
returns text
language sql
immutable
as $$
  select nullif(public.fold_text(split_part(coalesce(p, ''), ',', 1)), '');
$$;

-- A U.S. state as its two letters, from its name or the letters themselves; anything else comes back folded, as typed.
create or replace function public.us_state_code(p text)
returns text
language sql
immutable
as $$
  select coalesce(
    (select s.code from (values
      ('alabama', 'al'), ('alaska', 'ak'), ('arizona', 'az'), ('arkansas', 'ar'), ('california', 'ca'), ('colorado', 'co'),
      ('connecticut', 'ct'), ('delaware', 'de'), ('florida', 'fl'), ('georgia', 'ga'), ('hawaii', 'hi'), ('idaho', 'id'),
      ('illinois', 'il'), ('indiana', 'in'), ('iowa', 'ia'), ('kansas', 'ks'), ('kentucky', 'ky'), ('louisiana', 'la'),
      ('maine', 'me'), ('maryland', 'md'), ('massachusetts', 'ma'), ('michigan', 'mi'), ('minnesota', 'mn'),
      ('mississippi', 'ms'), ('missouri', 'mo'), ('montana', 'mt'), ('nebraska', 'ne'), ('nevada', 'nv'),
      ('new hampshire', 'nh'), ('new jersey', 'nj'), ('new mexico', 'nm'), ('new york', 'ny'), ('north carolina', 'nc'),
      ('north dakota', 'nd'), ('ohio', 'oh'), ('oklahoma', 'ok'), ('oregon', 'or'), ('pennsylvania', 'pa'),
      ('rhode island', 'ri'), ('south carolina', 'sc'), ('south dakota', 'sd'), ('tennessee', 'tn'), ('texas', 'tx'),
      ('utah', 'ut'), ('vermont', 'vt'), ('virginia', 'va'), ('washington', 'wa'), ('west virginia', 'wv'),
      ('wisconsin', 'wi'), ('wyoming', 'wy'), ('district of columbia', 'dc')
    ) as s(name, code) where s.name = public.fold_text(p)),
    nullif(public.fold_text(p), ''));
$$;

-- A hometown's state or country: what stands after the first comma ("TX" and "Texas" are one). Null when only a city
-- was typed, which then matches that city anywhere.
create or replace function public.place_region(p text)
returns text
language sql
immutable
as $$
  select case when position(',' in coalesce(p, '')) > 0 then public.us_state_code(split_part(p, ',', 2)) end;
$$;

-- fold_text(), major_key() and school_key() only rewrite the text they are given and read nothing, and
-- organizations_to_follow() calls them with the caller's own rights: signed-in callers may run them. The rest are internal.
revoke all on function public.fold_text(text) from public, anon;
revoke all on function public.major_key(text) from public, anon;
revoke all on function public.school_key(text) from public, anon;
grant execute on function public.fold_text(text) to authenticated;
grant execute on function public.major_key(text) to authenticated;
grant execute on function public.school_key(text) to authenticated;
revoke all on function public.place_key(text) from public, anon, authenticated;
revoke all on function public.us_state_code(text) from public, anon, authenticated;
revoke all on function public.place_region(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Hometown and high school: personal, closed to the API
-- -----------------------------------------------------------------------------
-- *_visible: shown on the profile. False (the default) means the field is used for suggestions and nothing else.
-- The keys are what two people's fields are compared by, kept by a trigger so every writer agrees.
create table if not exists public.profile_background (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  high_school text check (high_school is null or char_length(high_school) between 2 and 120),
  hometown text check (hometown is null or char_length(hometown) between 2 and 120),
  high_school_visible boolean not null default false,
  hometown_visible boolean not null default false,
  high_school_key text,
  hometown_key text,
  hometown_region text,
  updated_at timestamptz not null default now()
);
create index if not exists profile_background_high_school_idx on public.profile_background (high_school_key) where high_school_key is not null;
create index if not exists profile_background_hometown_idx on public.profile_background (hometown_key) where hometown_key is not null;
alter table public.profile_background enable row level security;
revoke all on table public.profile_background from public, anon, authenticated;

create or replace function public.profile_background_keys()
returns trigger
language plpgsql
as $$
begin
  new.high_school := nullif(regexp_replace(btrim(coalesce(new.high_school, '')), '\s+', ' ', 'g'), '');
  new.hometown := nullif(regexp_replace(btrim(coalesce(new.hometown, '')), '\s+', ' ', 'g'), '');
  new.high_school_key := public.school_key(new.high_school);
  new.hometown_key := public.place_key(new.hometown);
  new.hometown_region := public.place_region(new.hometown);
  -- Nothing to show: the switch goes back to its default, so a field filled in later starts as suggestions-only again.
  if new.high_school is null then new.high_school_visible := false; end if;
  if new.hometown is null then new.hometown_visible := false; end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.profile_background_keys() from public, anon, authenticated;
drop trigger if exists profile_background_keys on public.profile_background;
create trigger profile_background_keys
  before insert or update on public.profile_background
  for each row execute function public.profile_background_keys();

-- The caller's own hometown and high school, with their two switches. Nobody else's.
create or replace function public.my_background()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object('high_school', b.high_school, 'hometown', b.hometown, 'high_school_visible', b.high_school_visible, 'hometown_visible', b.hometown_visible)
     from public.profile_background b where b.user_id = auth.uid()),
    jsonb_build_object('high_school', null, 'hometown', null, 'high_school_visible', false, 'hometown_visible', false));
$$;
revoke all on function public.my_background() from public, anon;
grant execute on function public.my_background() to authenticated;

-- Saves the caller's own. A blank field is none; a switch left out stays off. A business or an organization account
-- has no hometown.
create or replace function public.set_background(p_high_school text, p_hometown text, p_high_school_visible boolean default false, p_hometown_visible boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v uuid := auth.uid();
begin
  if v is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;
  if coalesce(public.role_of(v), '') not in ('student', 'admin') or not exists (select 1 from public.profiles p where p.id = v) then
    raise exception 'This account has no hometown or high school.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_high_school, ''))) = 1 or char_length(btrim(coalesce(p_high_school, ''))) > 120 then
    raise exception 'Enter your high school''s name, up to 120 characters.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_hometown, ''))) = 1 or char_length(btrim(coalesce(p_hometown, ''))) > 120 then
    raise exception 'Enter your hometown, like Austin, TX, up to 120 characters.' using errcode = '22023';
  end if;
  insert into public.profile_background (user_id, high_school, hometown, high_school_visible, hometown_visible)
  values (v, p_high_school, p_hometown, coalesce(p_high_school_visible, false), coalesce(p_hometown_visible, false))
  on conflict (user_id) do update
    set high_school = excluded.high_school, hometown = excluded.hometown,
        high_school_visible = excluded.high_school_visible, hometown_visible = excluded.hometown_visible;
  return public.my_background();
end;
$$;
revoke all on function public.set_background(text, text, boolean, boolean) from public, anon;
grant execute on function public.set_background(text, text, boolean, boolean) to authenticated;

-- What a profile shows of its owner's background: each field only where its switch is on (the owner sees both), and
-- nothing to someone blocked either way or to an account that may not read the student side.
create or replace function public.shown_background(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object(
       'high_school', case when b.high_school_visible or b.user_id = auth.uid() then b.high_school end,
       'hometown', case when b.hometown_visible or b.user_id = auth.uid() then b.hometown end)
     from public.profile_background b
     where b.user_id = p_user
       and auth.uid() is not null
       and (b.user_id = auth.uid() or (public.student_side_ok() and not public.is_blocked_either_way(b.user_id)))),
    jsonb_build_object('high_school', null, 'hometown', null));
$$;
revoke all on function public.shown_background(uuid) from public, anon;
grant execute on function public.shown_background(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Terms, and each university's course catalog
-- -----------------------------------------------------------------------------
-- 'semester': Fall, Spring, Summer. 'trimester': Fall, Winter, Spring, with Summer as the short session.
alter table public.universities add column if not exists term_system text not null default 'semester';
alter table public.universities drop constraint if exists universities_term_system_check;
alter table public.universities add constraint universities_term_system_check check (term_system in ('semester', 'trimester'));

-- code is written the way profile_classes writes it ("CS 3358"), so a class picked here is the same on every profile.
create table if not exists public.course_catalog (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities (id) on delete cascade,
  code text not null check (char_length(code) between 2 and 16 and code ~ '^[A-Z0-9][A-Z0-9 .&-]*[A-Z0-9]$'),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint course_catalog_once unique (university_id, code)
);
alter table public.course_catalog enable row level security;
revoke all on table public.course_catalog from public, anon, authenticated;
grant select on table public.course_catalog to authenticated;
-- Classes are students' and professors': a business account reads nothing here, and neither does an organization.
drop policy if exists course_catalog_read on public.course_catalog;
create policy course_catalog_read on public.course_catalog for select to authenticated
  using ((select public.student_side_ok()) and (select public.explore_side_ok()));

-- The picker's search, in the caller's own university's catalog: "cs 33" and "cs33" find CS 3358 by its code, "data
-- struct" by its title; codes that start with what was typed come first. An empty search lists the catalog's start, and
-- an empty answer to it means the university has no catalog yet (the apps then let the code be typed).
create or replace function public.course_catalog_search(p_q text default '', p_limit integer default 20)
returns setof public.course_catalog
language sql
stable
security invoker
set search_path = public
as $$
  with q as (
    select upper(regexp_replace(btrim(regexp_replace(coalesce(p_q, ''), '[%_\\]', ' ', 'g')), '\s+', ' ', 'g')) as raw
  ), n as (
    select raw, replace(raw, ' ', '') as tight from q
  )
  select c.*
  from public.course_catalog c, n
  where c.university_id = (select p.university_id from public.profiles p where p.id = auth.uid())
    and (n.raw = '' or replace(c.code, ' ', '') like n.tight || '%' or upper(c.title) like '%' || n.raw || '%')
  order by (n.raw <> '' and replace(c.code, ' ', '') like n.tight || '%') desc, c.code
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;
revoke all on function public.course_catalog_search(text, integer) from public, anon;
grant execute on function public.course_catalog_search(text, integer) to authenticated;

-- Loads a university's catalog: p_courses is [{"code": "CS 3358", "title": "Data Structures"}, …]. A course already
-- there gets its title; with p_replace, courses not in the list go. Codes are tidied as profile_classes tidies them,
-- and an entry the table would refuse is skipped and counted. For the service role and the database's owner
-- (scripts/import-course-catalog.mjs): no API role runs it.
create or replace function public.course_catalog_import(p_university uuid, p_courses jsonb, p_replace boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_saved integer := 0;
  v_skipped integer := 0;
  v_removed integer := 0;
  v_codes text[] := '{}';
  r record;
  v_code text;
  v_title text;
begin
  if not exists (select 1 from public.universities u where u.id = p_university) then
    raise exception 'No such university.' using errcode = '22023';
  end if;
  if p_courses is null or jsonb_typeof(p_courses) <> 'array' then
    raise exception 'The courses must be a JSON array.' using errcode = '22023';
  end if;
  for r in select x ->> 'code' as code, x ->> 'title' as title from jsonb_array_elements(p_courses) as x loop
    v_code := upper(regexp_replace(btrim(coalesce(r.code, '')), '\s+', ' ', 'g'));
    v_code := regexp_replace(v_code, '^([A-Z&]+)([0-9])', '\1 \2');
    v_title := left(regexp_replace(btrim(coalesce(r.title, '')), '\s+', ' ', 'g'), 160);
    if char_length(v_code) not between 2 and 16 or v_code !~ '^[A-Z0-9][A-Z0-9 .&-]*[A-Z0-9]$' or v_title = '' then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    insert into public.course_catalog (university_id, code, title) values (p_university, v_code, v_title)
    on conflict (university_id, code) do update set title = excluded.title, updated_at = now();
    v_saved := v_saved + 1;
    v_codes := v_codes || v_code;
  end loop;
  if coalesce(p_replace, false) then
    delete from public.course_catalog c where c.university_id = p_university and not (c.code = any (v_codes));
    get diagnostics v_removed = row_count;
  end if;
  return jsonb_build_object('saved', v_saved, 'skipped', v_skipped, 'removed', v_removed,
    'total', (select count(*) from public.course_catalog c where c.university_id = p_university));
end;
$$;
revoke all on function public.course_catalog_import(uuid, jsonb, boolean) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Sign-up: the role and the name the form sends
-- -----------------------------------------------------------------------------
-- Migration 82's trigger, with the flow: a student-side account is a professor's when the form says so
-- (academic_role), and its name may arrive as a first and a last name. A business or an organization account has no
-- flow. A student-side account starts with the flow unfinished when it came through the flow: the form always says
-- student or professor, and a provider sign-in (Google) carries no form, so the flow asks. Any other account (made
-- with the Admin API, as staff tooling and every test account is, or by an app from before the flow) starts finished;
-- what it left empty is asked for by the "finish your profile" prompt instead.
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
    nullif(left(btrim(concat_ws(' ', nullif(btrim(v_meta ->> 'first_name'), ''), nullif(btrim(v_meta ->> 'last_name'), ''))), 80), ''),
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
  insert into public.profiles (id, full_name, avatar_url, university_id, role, notify_nearby_listings, academic_role, onboarded_at)
  values (
    new.id,
    v_name,
    case when v_organization then null else v_meta ->> 'avatar_url' end,
    case when v_business then null when v_organization then v_campus else public.university_for_email(new.email) end,
    v_role,
    not v_organization,
    case when v_role = 'student' and v_meta ->> 'academic_role' = 'professor' then 'professor' else 'student' end,
    case
      when v_role <> 'student' then now()
      when v_meta ? 'academic_role' then null
      when coalesce(to_jsonb(new) -> 'raw_app_meta_data' ->> 'provider', 'email') <> 'email' then null
      else now()
    end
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
-- 6. What was skipped
-- -----------------------------------------------------------------------------
-- The caller's flow: whether it is finished, and the steps left empty, in the flow's order. 'academic': no major (a
-- professor: no department) or, for a student, no class year. 'courses': no class in a term that has not ended.
-- 'background': neither a hometown nor a high school. 'profile': no bio or no photo. An account with no flow (a
-- business, an organization) is finished and misses nothing.
create or replace function public.onboarding_state()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case when p.role not in ('student', 'admin') then jsonb_build_object('onboarded', true, 'academic_role', 'student', 'missing', '[]'::jsonb)
    else jsonb_build_object(
      'onboarded', p.onboarded_at is not null,
      'academic_role', p.academic_role,
      'missing', to_jsonb(array_remove(array[
        case when nullif(btrim(coalesce(p.program, '')), '') is null or (p.academic_role = 'student' and p.graduation_year is null) then 'academic' end,
        case when not exists (select 1 from public.profile_classes c where c.user_id = p.id and public.term_end(c.term) >= current_date) then 'courses' end,
        case when not exists (select 1 from public.profile_background b where b.user_id = p.id and (b.high_school is not null or b.hometown is not null)) then 'background' end,
        case when nullif(btrim(coalesce(p.bio, '')), '') is null or p.avatar_url is null then 'profile' end
      ], null)))
    end
    from public.profiles p where p.id = auth.uid()
  ), jsonb_build_object('onboarded', true, 'academic_role', 'student', 'missing', '[]'::jsonb));
$$;
revoke all on function public.onboarding_state() from public, anon;
grant execute on function public.onboarding_state() to authenticated;

-- -----------------------------------------------------------------------------
-- 7. People to follow
-- -----------------------------------------------------------------------------
-- An account that may be suggested: its address is confirmed, Auth has not banned it, and where CampConnect Admin's
-- schema is present it is not suspended. Internal.
create or replace function public.suggestable_account(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ok boolean;
  v_suspended boolean := false;
begin
  select u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until <= now()) into v_ok
  from auth.users u where u.id = p_user;
  if not coalesce(v_ok, false) then
    return false;
  end if;
  if to_regprocedure('public.is_suspended(uuid)') is not null then
    execute 'select public.is_suspended($1)' into v_suspended using p_user;
  end if;
  return not coalesce(v_suspended, false);
end;
$$;
revoke all on function public.suggestable_account(uuid) from public, anon, authenticated;

-- People at the caller's university whom they do not follow yet, ranked by what the two share, in this order: the
-- class year (students), the major or department, courses in a term that has not ended, the high school, the
-- hometown. Sharing an earlier thing always outranks sharing only later ones, and sharing more outranks sharing less;
-- the rest of the campus follows, newest first, so the list is never empty on a campus with people.
--
-- It runs with the definer's rights because it compares what the caller cannot read: other people's hometowns, high
-- schools and classes. So it says why only as far as the caller could already see:
--   * a high school or a hometown is named only when its owner shows it on their profile. One kept for suggestions
--     only still ranks its owner, and the row then says nothing about it;
--   * classes count unless their owner keeps Classes to "Only me"; the shared codes are named only for someone who may
--     open that person's Classes (can_view_profile_section()), otherwise the number alone is returned;
--   * the rank itself is not returned.
-- Not listed: business and organization accounts, anyone blocked either way, unconfirmed or suspended accounts.
create or replace function public.people_to_follow(p_limit integer default 30)
returns table (
  id uuid,
  full_name text,
  avatar_url text,
  username text,
  academic_role text,
  program text,
  graduation_year integer,
  same_class boolean,
  same_major boolean,
  shared_courses integer,
  course_codes text[],
  same_high_school boolean,
  high_school text,
  same_hometown boolean,
  hometown text
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select p.id, p.university_id, p.graduation_year, p.academic_role, public.major_key(p.program) as major,
           b.high_school_key, b.hometown_key, b.hometown_region
    from public.profiles p
    left join public.profile_background b on b.user_id = p.id
    where p.id = auth.uid() and p.role in ('student', 'admin') and p.university_id is not null
  ), mine as (
    select c.term, c.code from public.profile_classes c where c.user_id = auth.uid() and public.term_end(c.term) >= current_date
  ), scored as (
    select p.id, p.full_name, p.avatar_url, p.username, p.academic_role, p.program, p.graduation_year, p.created_at,
      (me.academic_role = 'student' and p.academic_role = 'student' and me.graduation_year is not null and p.graduation_year = me.graduation_year) as same_class,
      (me.major is not null and public.major_key(p.program) = me.major) as same_major,
      case when p.classes_visibility = 'private' then '{}'::text[] else coalesce((
        select array_agg(distinct c.code order by c.code)
        from public.profile_classes c join mine m on m.term = c.term and m.code = c.code
        where c.user_id = p.id), '{}'::text[]) end as codes,
      (me.high_school_key is not null and b.high_school_key = me.high_school_key) as hs,
      (me.hometown_key is not null and b.hometown_key = me.hometown_key
        and (me.hometown_region is null or b.hometown_region is null or b.hometown_region = me.hometown_region)) as town,
      b.high_school, b.hometown, coalesce(b.high_school_visible, false) as hs_shown, coalesce(b.hometown_visible, false) as town_shown,
      exists (select 1 from public.follows f where f.follower_id = p.id and f.followee_id = me.id) as follows_me
    from me
    join public.profiles p on p.university_id = me.university_id and p.id <> me.id and p.role in ('student', 'admin')
    left join public.profile_background b on b.user_id = p.id
    where not public.is_blocked_either_way(p.id)
      and not exists (select 1 from public.follows f where f.follower_id = me.id and f.followee_id = p.id)
      and public.suggestable_account(p.id)
  )
  select s.id, s.full_name, s.avatar_url, s.username, s.academic_role, s.program, s.graduation_year,
    s.same_class,
    s.same_major,
    coalesce(cardinality(s.codes), 0),
    case when cardinality(s.codes) > 0 and public.can_view_profile_section(s.id, 'classes') then s.codes else '{}'::text[] end,
    s.hs and s.hs_shown,
    case when s.hs and s.hs_shown then s.high_school end,
    s.town and s.town_shown,
    case when s.town and s.town_shown then s.hometown end
  from scored s
  order by
    (case when s.same_class then 16 else 0 end + case when s.same_major then 8 else 0 end + case when cardinality(s.codes) > 0 then 4 else 0 end
      + case when s.hs then 2 else 0 end + case when s.town then 1 else 0 end) desc,
    coalesce(cardinality(s.codes), 0) desc,
    s.follows_me desc,
    (s.avatar_url is not null) desc,
    s.created_at desc,
    s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 60);
$$;
revoke all on function public.people_to_follow(integer) from public, anon;
grant execute on function public.people_to_follow(integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Organizations to follow
-- -----------------------------------------------------------------------------
-- The caller's campus's organizations they do not follow yet, by what the caller told us: one whose name, description
-- or services name their major comes first (a department before a club), then one for their class year, then one
-- that names their hometown (its city, state or country: a cultural or regional club) or their high school, then the
-- rest, verified and followed ones first. `reason` says which: 'major', 'class', 'hometown', 'high_school' or null.
-- It runs with the caller's own rights, so it lists only organizations they may read; the hometown and high school it
-- matches by are the caller's own (my_background()), and words of the university's own name and city are left out of
-- the hometown's, or every organization at Texas State would match a hometown in Texas.
create or replace function public.organizations_to_follow(p_limit integer default 20)
returns table (
  id uuid,
  name text,
  kind text,
  description text,
  avatar_url text,
  verified boolean,
  follower_count integer,
  reason text
)
language sql
stable
security invoker
set search_path = public
as $$
  with me as (
    select p.id, p.university_id, public.major_key(p.program) as major, p.graduation_year,
           public.fold_text(coalesce(u.name, '') || ' ' || coalesce(u.city, '') || ' ' || coalesce(u.country, '')) as campus_words,
           public.my_background() as bg
    from public.profiles p left join public.universities u on u.id = p.university_id
    where p.id = auth.uid() and p.university_id is not null
  ), place as (
    select w as word
    from me, regexp_split_to_table(public.fold_text(me.bg ->> 'hometown'), ' ') as w
    where char_length(w) >= 4
      and w not in ('city', 'town', 'north', 'south', 'east', 'west', 'saint', 'fort', 'port', 'lake', 'mount', 'united', 'states', 'county')
      and position(' ' || w || ' ' in ' ' || me.campus_words || ' ') = 0
  ), school as (
    select public.school_key(me.bg ->> 'high_school') as key from me
  ), orgs as (
    select o.id, o.name, o.kind, o.description, o.avatar_url, o.verified, o.follower_count,
           ' ' || public.fold_text(o.name || ' ' || coalesce(o.description, '') || ' ' || coalesce(to_jsonb(o) ->> 'services', '')) || ' ' as words
    from public.organizations o, me
    where o.university_id = me.university_id and o.status = 'active'
      and not exists (select 1 from public.organization_follows f where f.organization_id = o.id and f.user_id = me.id)
  ), matched as (
    select o.*,
      case
        when me.major is not null and position(' ' || me.major || ' ' in o.words) > 0 then 'major'
        when me.graduation_year is not null and position(' ' || me.graduation_year::text || ' ' in o.words) > 0 then 'class'
        when exists (select 1 from place pl where position(' ' || pl.word in o.words) > 0) then 'hometown'
        when (select char_length(coalesce(s.key, '')) >= 4 and position(' ' || s.key || ' ' in o.words) > 0 from school s) then 'high_school'
      end as reason
    from orgs o, me
  )
  select m.id, m.name, m.kind, m.description, m.avatar_url, m.verified, m.follower_count, m.reason
  from matched m
  order by
    case m.reason when 'major' then case when m.kind in ('department', 'university') then 0 else 1 end when 'class' then 2 when 'hometown' then 3 when 'high_school' then 4 else 5 end,
    m.verified desc,
    m.follower_count desc,
    m.name,
    m.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;
revoke all on function public.organizations_to_follow(integer) from public, anon;
grant execute on function public.organizations_to_follow(integer) to authenticated;

notify pgrst, 'reload schema';
