// Migration 85 (Buzz is students' own, and a professor is not a student) against PGlite, in this repo's order and
// production's. Before it a member who signed up as a professor read Buzz and the server stored their reply; with it
// every Buzz function a signed-in caller can run and every moderated write the server sends refuses them, in Buzz's own
// words. Students and staff use Buzz as before, a business and an organization account are refused still, and the
// professor keeps the rest of the student side (Orbit, follows, classes, suggestions). "Professor" is what the person
// says about themselves, so the suite also holds the limits of that in place: Buzz follows the answer while the
// sign-up flow is open, the answer cannot be changed by its owner once the flow is finished, and the database's owner
// can correct a mistaken one. The migration re-runs, and its rollback restores migration 84's schema exactly.
import { boot, read, expectOk, done, ok, fail } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const MIGRATION = "migrations/20261219000000_buzz_professors.sql";
const ROLLBACK = "rollbacks/20261219000000_buzz_professors.down.sql";
const BEFORE = "20261218000000_signup_flow.sql";
const check = (cond, message) => { if (!cond) throw new Error(message); };

for (const live of [false, true]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const t = (name) => tag + name;
  const { db, mk, as, asAnon, asService } = await boot({ upTo: BEFORE, live });
  const one = async (p) => (await p).rows[0];
  const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
  const asVal = (uid, q, params = []) => as(uid, () => val(q, params));
  const refusedWith = async (fn, code) => { try { await fn(); return "no error"; } catch (e) { return e.message.includes(`buzz:${code}:`) ? null : e.message; } };
  const mustRefuse = async (name, fn, code = "forbidden") => { const r = await refusedWith(fn, code); if (r === null) ok(name); else fail(name, r); };

  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  const VERSION = await val("select public.buzz_guidelines_version()");
  const signup = async (email, meta) => (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id", [email, JSON.stringify(meta)])).rows[0].id;
  // Thirty days old, like the accounts of migration 83's suite: a new account's first days have posting limits of their own.
  const aged = (id) => db.query("update public.profiles set university_id = $2, created_at = now() - interval '30 days' where id = $1", [id, TX]);
  const student = async (email, name) => { const id = await mk(email, name); await aged(id); return id; };
  const member = async (email, name, role) => { const id = await signup(email, { full_name: name, academic_role: role }); await aged(id); return id; };
  const academicRole = (id) => val("select academic_role from public.profiles where id = $1", [id]);
  const kept = async (uid) => (await db.query(`select
    (select count(*)::int from public.buzz_gate where user_id = $1) as gate, (select count(*)::int from public.buzz_votes where user_id = $1) as votes,
    (select count(*)::int from public.buzz_posts where author_id = $1) as buzzes, (select count(*)::int from public.buzz_comments where author_id = $1) as replies`, [uid])).rows[0];
  const create = (uid, input) => asService(() => val("select public.buzz_v2_create($1, $2::jsonb, 'active', false, null)", [uid, JSON.stringify(input)]));
  const reply = (uid, thread, text) => asService(() => val("select public.buzz_v2_reply($1, $2, $3::jsonb, 'active', false, null)", [uid, thread, JSON.stringify({ text })]));

  const ANN = await student("ann@txstate.edu", "Ann Student");
  const BOB = await student("bob@txstate.edu", "Bob Student");
  // Two professors whose sign-up flow is finished, one of whom used Buzz before the migration, and one still in the flow.
  const PROF = await member("prof@txstate.edu", "Pat Professor", "professor");
  const USED = await member("used@txstate.edu", "Uma Used", "professor");
  const OPEN = await member("open@txstate.edu", "Otis Open", "professor");
  for (const p of [PROF, USED]) await asVal(p, "select public.finish_onboarding()");

  // --- Before the migration: what it closes ---------------------------------------------------------------------------
  let thread;
  await expectOk(t("the accounts: two students, two professors whose flow is finished, one still in it; all are student-side accounts"), async () => {
    for (const p of [PROF, USED, OPEN]) check((await academicRole(p)) === "professor" && (await val("select public.role_of($1)", [p])) === "student", "not a professor on the student side");
    check((await val("select onboarded_at is not null from public.profiles where id = $1", [PROF])) === true && (await val("select onboarded_at is null from public.profiles where id = $1", [OPEN])) === true, "the flow's state");
    for (const s of [ANN, BOB]) await asVal(s, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    thread = await create(ANN, { text: "Is the midterm curved? Asking for everyone in the back row." });
    check(thread?.id, JSON.stringify(thread));
    await db.query("update public.buzz_posts set visible_at = now() - interval '1 minute' where id = $1", [thread.id]);
    check(JSON.stringify(await asVal(BOB, "select public.buzz_v2_feed()")).includes(thread.id), "Bob does not see Ann's buzz");
  });
  await expectOk(t("without the migration a professor accepts the guidelines and reads a student's buzz, and the server stores their reply"), async () => {
    await asVal(USED, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    check(JSON.stringify(await asVal(USED, "select public.buzz_v2_thread($1)", [thread.id])).includes("midterm"), "they do not read the thread");
    check((await reply(USED, thread.id, "It is not curved."))?.id, "no reply");
    check((await val("select public.buzz_v2_account_ok($1)", [USED])) === true, "the helper refused a professor already");
    await db.query("delete from public.buzz_rate_log");
  });

  await expectOk(t("the migration applies after 84 and re-runs cleanly"), async () => { await db.exec(read(MIGRATION)); await db.exec(read(MIGRATION)); });

  // --- A professor, with the migration --------------------------------------------------------------------------------
  const READS = [
    ["the guidelines' gate", "select public.buzz_v2_gate()", []],
    ["accepting the guidelines", "select public.buzz_v2_accept_gate($1)", [VERSION]],
    ["the feed", "select public.buzz_v2_feed()", []],
    ["the board's topics and counts", "select public.buzz_v2_meta()", []],
    ["a thread", "select public.buzz_v2_thread($1)", () => [thread.id]],
    ["its replies", "select public.buzz_v2_replies($1)", () => [thread.id]],
    ["their own buzzes", "select public.buzz_v2_mine()", []],
    ["their posting status", "select public.buzz_v2_posting_status()", []],
    ["a vote", "select public.buzz_v2_vote($1, 1)", () => [thread.id]],
  ];
  for (const [who, uid] of [["a professor", PROF], ["a professor who had accepted the guidelines and replied", USED], ["a professor still in the sign-up flow", OPEN]]) {
    for (const [what, sql, params] of READS) {
      await mustRefuse(t(`${who} is refused ${what}`), () => asVal(uid, sql, typeof params === "function" ? params() : params));
    }
    await mustRefuse(t("…and the server writes no buzz in their name"), () => create(uid, { text: "Office hours are moved to Thursday, posted anonymously." }));
    await mustRefuse(t("…nor a Global one"), () => create(uid, { text: "Office hours are moved to Thursday, posted anonymously.", scope: "global" }));
    await mustRefuse(t("…nor a reply"), () => reply(uid, thread.id, "See me after class."));
  }
  await expectOk(t("nothing new of theirs was kept: no acceptance, vote, buzz or reply beyond what one had before"), async () => {
    for (const uid of [PROF, OPEN]) check(JSON.stringify(await kept(uid)) === JSON.stringify({ gate: 0, votes: 0, buzzes: 0, replies: 0 }), JSON.stringify(await kept(uid)));
    check(JSON.stringify(await kept(USED)) === JSON.stringify({ gate: 1, votes: 0, buzzes: 0, replies: 1 }), JSON.stringify(await kept(USED)));
  });

  // --- Everyone else, as before ---------------------------------------------------------------------------------------
  await expectOk(t("students are not touched: a vote, a reply, and the feed still"), async () => {
    await asVal(BOB, "select public.buzz_v2_vote($1, 1)", [thread.id]);
    await db.query("delete from public.buzz_rate_log");
    check((await reply(BOB, thread.id, "Nobody knows. Bring a pencil."))?.id, "no reply");
    check(JSON.stringify(await asVal(ANN, "select public.buzz_v2_feed()")).includes(thread.id), "Ann lost the feed");
  });
  await expectOk(t("staff are not touched either: an admin by role accepts the guidelines and reads the feed"), async () => {
    const STAFF = await student("dana@txstate.edu", "Dana Staff");
    await db.query("select public.grant_role($1, 'admin')", [STAFF]);
    check((await val("select public.role_of($1)", [STAFF])) === "admin" && (await academicRole(STAFF)) === "student", "not an admin by role");
    await asVal(STAFF, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    check(JSON.stringify(await asVal(STAFF, "select public.buzz_v2_feed()")).includes(thread.id), "the admin does not see the feed");
  });
  await expectOk(t("a business account and an organization account are refused still"), async () => {
    const BIZ = await signup("shop@gmail.com", { full_name: "Sam Shop", account_type: "business", business_name: "Sam's Shop" });
    const ORG = await signup("chess@gmail.com", { full_name: "Chess Club", account_type: "organization", organization_name: "Chess Club", organization_kind: "club", organization_university_id: TX });
    check((await val("select public.is_business_account($1)", [BIZ])) === true && (await val("select public.role_of($1)", [ORG])) === "organization", "not a business and an organization account");
    for (const uid of [BIZ, ORG]) {
      check((await val("select public.buzz_v2_account_ok($1)", [uid])) === false, "the helper passes it");
      check((await refusedWith(() => asVal(uid, "select public.buzz_v2_gate()"), "forbidden")) === null, "it reads the gate");
    }
  });

  // --- The rest of the student side stays the professor's -------------------------------------------------------------
  await expectOk(t("a professor keeps everything else: a post on Orbit, a follow, a class, people to follow, the student and Explore sides"), async () => {
    check((await asVal(PROF, "select public.student_side_ok()")) === true && (await asVal(PROF, "select public.explore_side_ok()")) === true, "the student or the Explore side is closed to a professor");
    await as(PROF, () => db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Office hours moved to Thursday.')", [PROF]));
    await as(PROF, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [PROF, ANN]));
    await as(PROF, () => db.query("insert into public.profile_classes (user_id, term, code) values ($1, 'Fall 2099', 'CS 3358')", [PROF]));
    const suggested = await as(PROF, async () => (await db.query("select id from public.people_to_follow(60)")).rows.map((r) => r.id));
    check(suggested.includes(BOB) && !suggested.includes(ANN), "people to follow: " + suggested.length);
    check((await val("select count(*)::int from public.feed_posts where author_id = $1", [PROF])) === 1 && (await val("select count(*)::int from public.profile_classes where user_id = $1", [PROF])) === 1, "the post or the class was not kept");
  });

  // --- "Professor" is the person's own word: what that means for the rule ----------------------------------------------
  await expectOk(t("while the sign-up flow is open the answer is still the person's, and Buzz follows it as it stands"), async () => {
    check((await asVal(OPEN, "select public.set_academic_role('student')")) === "student", "the role step refused");
    await asVal(OPEN, "select public.buzz_v2_gate()");
    check((await asVal(OPEN, "select public.set_academic_role('professor')")) === "professor", "the role step refused");
    check((await refusedWith(() => asVal(OPEN, "select public.buzz_v2_gate()"), "forbidden")) === null, "a professor again reads the gate");
  });
  await expectOk(t("once the flow is finished a professor cannot call themselves a student: not by the role step, not by writing the profile"), async () => {
    let refusal = null;
    try { await asVal(PROF, "select public.set_academic_role('student')"); } catch (e) { refusal = e.message; }
    check(refusal && /Contact support to change it/.test(refusal), refusal ?? "the role step changed it");
    await as(PROF, () => db.query("update public.profiles set academic_role = 'student' where id = $1", [PROF]));
    check((await academicRole(PROF)) === "professor", "the profile's own update changed the answer");
    check((await refusedWith(() => asVal(PROF, "select public.buzz_v2_feed()"), "forbidden")) === null, "they read the feed");
  });
  await expectOk(t("a finished student cannot call themselves a professor either, and keeps Buzz"), async () => {
    await as(BOB, () => db.query("update public.profiles set academic_role = 'professor' where id = $1", [BOB]));
    check((await academicRole(BOB)) === "student", "the profile's own update changed the answer");
    await asVal(BOB, "select public.buzz_v2_gate()");
  });
  await expectOk(t("a mistaken answer is the database owner's to correct: the student who chose Professor then opens Buzz"), async () => {
    await db.exec(`begin; select set_config('app.role_change', 'on', true); update public.profiles set academic_role = 'student' where id = '${PROF}'; commit;`);
    check((await academicRole(PROF)) === "student", "the owner's change did not hold");
    await asVal(PROF, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    check(JSON.stringify(await asVal(PROF, "select public.buzz_v2_feed()")).includes(thread.id), "they do not read the feed");
    await db.exec(`begin; select set_config('app.role_change', 'on', true); update public.profiles set academic_role = 'professor' where id = '${PROF}'; commit;`);
    check((await refusedWith(() => asVal(PROF, "select public.buzz_v2_feed()"), "forbidden")) === null, "a professor again reads the feed");
  });

  // --- The one gate ---------------------------------------------------------------------------------------------------
  await expectOk(t("the question stays internal, and every Buzz function the API can call still asks it"), async () => {
    for (const role of ["anon", "authenticated"]) check((await val("select has_function_privilege($1, 'public.buzz_v2_account_ok(uuid)', 'execute')", [role])) === false, `${role} may call the helper`);
    let refused = false;
    try { await asAnon(() => db.query("select public.buzz_v2_feed()")); } catch { refused = true; }
    check(refused, "signed out, the feed answered");
    const rows = (await db.query(`
      select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosrc
      from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname like 'buzz%'
        and has_function_privilege('authenticated', p.oid, 'execute')`)).rows;
    // As in migration 83's suite: asked directly or through the viewer check; the first Buzz's functions only raise.
    const gated = (src) => /buzz_v2_me\(\)|buzz_v2_viewer\(\)/.test(src);
    const retired = (src) => /buzz:update_required:/.test(src) && !/\b(select|insert|update|delete|perform|execute)\b/i.test(src.replace(/'[^']*'/g, "''"));
    const open = rows.filter((r) => !gated(r.prosrc) && !retired(r.prosrc) && r.proname !== "buzz_guidelines_version").map((r) => `${r.proname}(${r.args})`);
    check(rows.some((r) => gated(r.prosrc)) && open.length === 0, `not gated: ${open.join(", ")}`);
    for (const fn of ["buzz_v2_me()", "buzz_v2_assert_writer(uuid)"]) {
      check(/buzz_v2_account_ok\(/.test(await val(`select prosrc from pg_proc where oid = 'public.${fn}'::regprocedure`)), `${fn} no longer asks the helper`);
    }
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 84's schema exactly, and a professor reads Buzz again; the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check(JSON.stringify(await asVal(USED, "select public.buzz_v2_thread($1)", [thread.id])).includes("midterm"), "still refused after the rollback");
    await db.exec(read(MIGRATION));
    check((await refusedWith(() => asVal(USED, "select public.buzz_v2_thread($1)", [thread.id]), "forbidden")) === null, "not applied again");
  });
  await db.close();
}

done("MIGRATION-85 BUZZ AND PROFESSORS");
