-- Rollback of migration 84 (20261218000000_signup_flow.sql): handle_new_user() goes back to migration 82's text, and
-- everything the migration added is dropped: the suggestion, catalog, background and onboarding functions, the
-- course catalog, the hometowns and high schools people saved (profile_background: its rows are lost, take a backup
-- first), universities.term_system, and profiles.academic_role, start_year and onboarded_at. Classes people picked
-- from the catalog stay on their profiles: they are ordinary profile_classes rows.
-- Run it in one transaction with: delete from public._migrations where name = '20261218000000_signup_flow.sql';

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

drop function if exists public.organizations_to_follow(integer);
drop function if exists public.people_to_follow(integer);
drop function if exists public.suggestable_account(uuid);
drop function if exists public.onboarding_state();
drop function if exists public.course_catalog_import(uuid, jsonb, boolean);
drop function if exists public.course_catalog_search(text, integer);
drop table if exists public.course_catalog;
alter table public.universities drop constraint if exists universities_term_system_check;
alter table public.universities drop column if exists term_system;
drop function if exists public.shown_background(uuid);
drop function if exists public.set_background(text, text, boolean, boolean);
drop function if exists public.my_background();
drop table if exists public.profile_background;
drop function if exists public.profile_background_keys();
drop function if exists public.place_region(text);
drop function if exists public.us_state_code(text);
drop function if exists public.place_key(text);
drop function if exists public.school_key(text);
drop function if exists public.major_key(text);
drop function if exists public.fold_text(text);
drop function if exists public.finish_onboarding();
drop function if exists public.set_academic_role(text);
drop trigger if exists profiles_keep_onboarding on public.profiles;
drop function if exists public.profiles_keep_onboarding();
alter table public.profiles drop constraint if exists profiles_start_year_check;
alter table public.profiles drop constraint if exists profiles_academic_role_check;
alter table public.profiles drop column if exists onboarded_at;
alter table public.profiles drop column if exists start_year;
alter table public.profiles drop column if exists academic_role;

notify pgrst, 'reload schema';
