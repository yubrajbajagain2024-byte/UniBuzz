-- Migration 85: Buzz is students' own, and a member who signed up as a professor is not one. Follows
-- 20261218000000_signup_flow.sql (84), whose profiles.academic_role it reads, and changes one function of migration 83
-- (20261217000000_buzz_students.sql): buzz_v2_account_ok(), the question every Buzz function asks through
-- buzz_v2_me(), buzz_v2_viewer() and buzz_v2_assert_writer().
-- Rollback: rollbacks/20261219000000_buzz_professors.down.sql (run it before 84's: this function reads 84's column).
--
-- Migration 84 let a member say they are a professor. A professor is a student-side account (profiles.role stays
-- 'student') and keeps every other feature: Orbit, Stories, messages, events, Explore, classes. Buzz is the one place
-- they do not open (the owner's decision, 2026-12-17): it is the students' anonymous board, and a student does not
-- write there with the people who grade them reading along. Until this migration nothing kept a professor out; now
-- the database refuses, in Buzz's own words ('buzz:forbidden:Buzz is for students.'), whatever a screen offers: the
-- gate, the feed, a thread, replies, votes, polls, reports, the caller's own buzzes, and every moderated write the
-- server sends in their name.
--
-- What this rule can and cannot do, because "professor" is what the person says about themselves (84 verifies the
-- university email address, never who teaches):
--   * It keeps out everyone who says they are a professor. It cannot keep out a member of the faculty who signs up as
--     a student: nothing here knows who teaches. That needs the university's own records and is not built.
--   * Buzz follows the answer as it stands. It is the person's to change only while the sign-up flow is still open
--     (profiles_keep_onboarding(), set_academic_role()); once the flow is finished only the database's owner changes
--     it, so a professor does not become a student for an evening and back.
--   * It is a restriction and nothing else: academic_role still grants nothing. A student who chose Professor by
--     mistake is told at the choice, and again where Buzz would be, that support changes it.
--
-- Replaces: buzz_v2_account_ok(). Adds nothing. Safe to run more than once.

-- The account may use Buzz: not a business's, not an organization's, and not one whose member says they are a
-- professor. Internal.
create or replace function public.buzz_v2_account_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_business_account(p_user)
    and public.role_of(p_user) is distinct from 'organization'
    and not exists (select 1 from public.profiles p where p.id = p_user and p.academic_role = 'professor');
$$;
revoke all on function public.buzz_v2_account_ok(uuid) from public, anon, authenticated;
