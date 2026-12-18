-- Rollback of migration 86 (20261220000000_follow_course_privacy.sql): people_to_follow() goes back to migration 84's
-- text, so Classes kept to "Only me" no longer rank and the number of shared courses is returned again for Classes
-- kept to "Friends". No data changes. Run it before 84's rollback, which drops the function.
-- Run it in one transaction with: delete from public._migrations where name = '20261220000000_follow_course_privacy.sql';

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
