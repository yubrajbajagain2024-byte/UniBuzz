-- Migration 86: a suggestion never tells what its owner's Classes setting hides. Follows
-- 20261219000000_buzz_professors.sql (85) in this folder and changes one function of migration 84
-- (20261218000000_signup_flow.sql): people_to_follow(). It needs 84 only.
-- Rollback: rollbacks/20261220000000_follow_course_privacy.down.sql (run it before 84's, which drops the function).
--
-- people_to_follow() ranks the people on the caller's campus by what the two share, courses among it, and says why as
-- far as the caller may already see. For courses migration 84 drew that line in two places that this migration moves
-- (the owner's decision, 2026-12-17):
--
--   * Classes kept to "Only me" were left out of the ranking altogether. They now rank like any others: a classmate
--     is a good suggestion whoever may read the class list. Nothing about them is returned.
--   * For Classes kept to "Friends" (the setting a profile starts with) the number of shared courses was returned to
--     anyone, without their names: "2 shared courses". A number is still something the owner did not show, so it is
--     now returned only together with the names, to someone who may open that person's Classes
--     (can_view_profile_section(): everyone for "Everyone", mutual followers for "Friends", nobody for "Only me").
--     Everyone else gets 0 and no names, and the apps then say nothing about courses.
--
-- So courses work like a hometown or a high school kept for suggestions only: they place a person in the list and are
-- never named there. The order itself is the one thing a hidden course still moves, as a hidden hometown does.
--
-- The columns and their types are unchanged, so no client and no type changes with it.
-- Replaces: people_to_follow(). Adds nothing. Safe to run more than once.

-- People at the caller's university whom they do not follow yet, ranked by what the two share, in this order: the
-- class year (students), the major or department, courses in a term that has not ended, the high school, the
-- hometown. Sharing an earlier thing always outranks sharing only later ones, and sharing more outranks sharing less;
-- the rest of the campus follows, newest first, so the list is never empty on a campus with people.
--
-- It runs with the definer's rights because it compares what the caller cannot read: other people's hometowns, high
-- schools and classes. So it says why only as far as the caller could already see:
--   * a high school or a hometown is named only when its owner shows it on their profile. One kept for suggestions
--     only still ranks its owner, and the row then says nothing about it;
--   * every shared course ranks, whoever may read its owner's Classes. How many are shared and which are returned
--     only to someone who may open that person's Classes (can_view_profile_section()); to anyone else the row says
--     nothing about courses: 0 and no codes;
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
      coalesce((
        select array_agg(distinct c.code order by c.code)
        from public.profile_classes c join mine m on m.term = c.term and m.code = c.code
        where c.user_id = p.id), '{}'::text[]) as codes,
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
  ), told as (
    -- Whether the caller may open this person's Classes: asked once, and only about someone who shares a course.
    select s.*, case when cardinality(s.codes) > 0 then public.can_view_profile_section(s.id, 'classes') else false end as courses_shown
    from scored s
  )
  select s.id, s.full_name, s.avatar_url, s.username, s.academic_role, s.program, s.graduation_year,
    s.same_class,
    s.same_major,
    case when s.courses_shown then cardinality(s.codes) else 0 end,
    case when s.courses_shown then s.codes else '{}'::text[] end,
    s.hs and s.hs_shown,
    case when s.hs and s.hs_shown then s.high_school end,
    s.town and s.town_shown,
    case when s.town and s.town_shown then s.hometown end
  from told s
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
