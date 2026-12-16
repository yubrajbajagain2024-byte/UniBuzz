# `buzz-students`

- **Owner:** Sunil. **As of 2026-12-16:** branched from `main` at `c390427`; PR #151, not merged. Written by an AI
  session.
- **Purpose:** Buzz is students' own in the database, not in the apps alone. Migration 83, its rollback, its suite and
  its staging rehearsal, and the record of its production rollout. Nothing else: no app code changes.
- **Why it has its own branch and pull request** (the owner, 2026-12-16): the fix is live on production, so its
  record should not wait behind organization accounts (`organization-accounts`, draft PR #150, never run end to end)
  or be tied to that feature in a rollback. `organization-accounts` takes `main` by a merge after this one merges (no
  rebase: that branch is pushed).
- It was kept local until the migration was live (root CLAUDE.md, "Security and privacy": the repository is public and
  this file says how the weakness worked). It went live on 2026-12-16 08:16 UTC; the branch was pushed after that.

## The finding (2026-12-16)

Found while writing organization accounts, whose brief gives them no Buzz. Every Buzz v2 function asks `buzz_v2_me()`
who is calling, and that asked only for a signed-in account with a profile; `buzz_v2_assert_writer()`, which the
server's moderated writes ask about the author, asked for the guidelines and the posting status, not the kind of
account; and the website's write API (`apps/web/src/lib/buzz-server`) does not look at the kind of account either. So
an account that was not a student's, with its own session and no screen offering it:

- accepted the guidelines and read Buzz: the feeds, the board's counts, any thread and its replies;
- posted through the website's write API like a student, anonymously: a reply in any thread and a Global buzz (a
  Campus buzz only if its profile had a university, which a business owner's does not). The text was moderated as any
  student's is;
- did not vote: migration 39's trigger on the Buzz tables refuses a business session's own inserts (the server's
  writes carry no session, so the trigger does not see them).

Seen offline on production's migration order (PGlite) and on staging through the real API. On production (read-only
count, 2026-12-16, after 83): one business account, which had accepted no guidelines, written no buzz or reply and
cast no vote, so nobody used this there. One of the 19 buzzes has an author who has since left; an account that is
gone cannot be counted.

## The fix

Migration 83, `supabase/migrations/20261217000000_buzz_students.sql`, with its rollback: `buzz_v2_account_ok()`
(internal: not a business's account, not an organization's), asked by `buzz_v2_me()` and `buzz_v2_assert_writer()`,
which answer `buzz:forbidden:Buzz is for students.` It needs only migrations 39 and 42. No app change is needed: the
apps already show Buzz's errors as sentences and offer these accounts no Buzz, and the website's write API answers a
refused account 403 (`forbidden` in `buzz-server/http.ts`).

The helper names the role `organization`, which no account has until migration 82: organization accounts are refused
from their first day, and 82 does not have to touch Buzz.

## State (as of 2026-12-16)

- **Live on production since 2026-12-16 08:16:13 UTC**, applied alone with the owner's approval after a full backup;
  the checks before and after are in [docs/migrations.md](../migrations.md). On staging: rehearsed twice and rolled
  back (staging does not have it).
- `supabase/tests/buzz-students.test.mjs` (in `db:test`): ✅ 68/68 in this repo's order and production's: before the
  migration a business account reads and the server stores its reply and Global buzz; with it, two business accounts
  (one that had accepted the guidelines) refused each call and each server write, nothing new of theirs kept, students
  and a staff admin untouched, every Buzz function the API can call either passing the gate or one of the first Buzz's
  retired functions (which only raise `buzz:update_required`), signed out unchanged, the rollback exact.
- `supabase/tests/staging/buzz-students.mjs [--restore]`: ✅ 15/15 on the second run (the first, 14/15: the script
  misread the shape of "my buzzes"), before 83 went to production.
- The five rollout rehearsals list 83 among the migrations that came later.
- The whole of `db:test` and `npm run check` on this branch: [docs/testing.md](../testing.md).

## Pending, and next steps

1. The owner merges PR #151 (it deploys both sites; neither changes: SQL, tests and docs only).
2. `main` is then merged into `organization-accounts`. That branch has more for this suite, written and passing on a
   local branch (`buzz-students-on-82`, not pushed): a closed and an open organization account refused Buzz, and
   production's real order rehearsed (83 without 82, then 82 on top, giving the schema the file order gives). It
   belongs to PR #150, since it needs 82's file.
3. Later, small: the website's write API could refuse a business or an organization account before moderating its
   text; the database refuses it either way.
