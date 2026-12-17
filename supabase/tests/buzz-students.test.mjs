// Migration 83 (Buzz is students' own) against PGlite, in this repo's order and production's: a business account is
// refused by every Buzz function a signed-in caller can run and by the server's moderated writes, where before the
// migration it read Buzz and the server stored its reply; students and staff use Buzz as before; every Buzz function
// the API can call passes through the one gate; the migration re-runs, and its rollback restores migration 81's
// schema exactly. Each database here is production's as it stands since 2026-12-16: 83 without 82, which went live
// ahead of it. Last, migration 82 (organization accounts) on top, as production will take it: a closed organization
// account and an open one are refused like a business, and the schema is the one the file order gives.
import { boot, read, expectOk, done, ok, fail } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const MIGRATION = "migrations/20261217000000_buzz_students.sql";
const ROLLBACK = "rollbacks/20261217000000_buzz_students.down.sql";
const BEFORE = "20261215000000_uploads_bucket_private.sql";
const ORGANIZATIONS = "migrations/20261216000000_organization_accounts.sql";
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
  const student = async (email, name) => {
    const id = await mk(email, name);
    await db.query("update public.profiles set university_id = $2, created_at = now() - interval '30 days' where id = $1", [id, TX]);
    return id;
  };
  const ANN = await student("ann@txstate.edu", "Ann Student");
  const BOB = await student("bob@txstate.edu", "Bob Student");
  const BIZ = await signup("shop@gmail.com", { full_name: "Sam Shop", account_type: "business", business_name: "Sam's Shop" });
  const OTHER = await signup("grill@gmail.com", { full_name: "Gus Grill", account_type: "business", business_name: "Gus's Grill" });
  const create = (uid, input) => asService(() => val("select public.buzz_v2_create($1, $2::jsonb, 'active', false, null)", [uid, JSON.stringify(input)]));
  const reply = (uid, thread, text) => asService(() => val("select public.buzz_v2_reply($1, $2, $3::jsonb, 'active', false, null)", [uid, thread, JSON.stringify({ text })]));

  // --- Before the migration: what it closes ---------------------------------------------------------------------------
  let thread;
  await expectOk(t("students use Buzz: both accept the guidelines, the server stores a buzz, another student reads it"), async () => {
    check((await val("select public.is_business_account($1)", [BIZ])) === true && (await val("select public.is_business_account($1)", [OTHER])) === true, "not business accounts");
    for (const s of [ANN, BOB]) await asVal(s, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    thread = await create(ANN, { text: "Where is everyone studying tonight? The library is packed." });
    check(thread?.id, JSON.stringify(thread));
    await db.query("update public.buzz_posts set visible_at = now() - interval '1 minute' where id = $1", [thread.id]);
    check(JSON.stringify(await asVal(BOB, "select public.buzz_v2_feed()")).includes(thread.id), "Bob does not see Ann's buzz");
    await asVal(BOB, "select public.buzz_v2_thread($1)", [thread.id]);
    await asVal(BOB, "select public.buzz_v2_meta()");
  });
  await expectOk(t("without the migration a business account accepts the guidelines and reads a student's buzz, and the server stores its reply and its Global buzz"), async () => {
    await asVal(OTHER, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    check(JSON.stringify(await asVal(OTHER, "select public.buzz_v2_thread($1)", [thread.id])).includes("studying"), "it does not read the thread");
    check((await reply(OTHER, thread.id, "Come to our grill instead."))?.id, "no reply");
    check((await create(OTHER, { text: "Half-price wings tonight.", scope: "global" }))?.id, "no Global buzz");
    // Its own vote was refused already: migration 39's trigger on the Buzz tables sees a business session's inserts.
    let voted = true;
    try { await asVal(OTHER, "select public.buzz_v2_vote($1, 1)", [thread.id]); } catch { voted = false; }
    check(!voted, "its vote was stored");
    await db.query("delete from public.buzz_rate_log");
  });

  await expectOk(t("the migration applies after 81 and re-runs cleanly"), async () => { await db.exec(read(MIGRATION)); await db.exec(read(MIGRATION)); });

  // --- A business account, with the migration -------------------------------------------------------------------------
  const READS = [
    ["the guidelines' gate", "select public.buzz_v2_gate()", []],
    ["accepting the guidelines", "select public.buzz_v2_accept_gate($1)", [VERSION]],
    ["the feed", "select public.buzz_v2_feed()", []],
    ["the board's topics and counts", "select public.buzz_v2_meta()", []],
    ["a thread", "select public.buzz_v2_thread($1)", () => [thread.id]],
    ["its replies", "select public.buzz_v2_replies($1)", () => [thread.id]],
    ["its own buzzes", "select public.buzz_v2_mine()", []],
    ["its posting status", "select public.buzz_v2_posting_status()", []],
    ["a vote", "select public.buzz_v2_vote($1, 1)", () => [thread.id]],
  ];
  for (const [who, uid] of [["a business account", BIZ], ["a business account that had accepted the guidelines", OTHER]]) {
    for (const [what, sql, params] of READS) {
      await mustRefuse(t(`${who} is refused ${what}`), () => asVal(uid, sql, typeof params === "function" ? params() : params));
    }
    await mustRefuse(t("…and the server writes no buzz in its name"), () => create(uid, { text: "An announcement nobody asked for, posted anonymously." }));
    await mustRefuse(t("…nor a Global one"), () => create(uid, { text: "An announcement nobody asked for, posted anonymously.", scope: "global" }));
    await mustRefuse(t("…nor a reply"), () => reply(uid, thread.id, "Come to our event instead."));
  }
  await expectOk(t("nothing new of theirs was kept: no acceptance, vote, buzz or reply beyond what the second account had before"), async () => {
    const rows = async (uid) => (await db.query(`select
      (select count(*)::int from public.buzz_gate where user_id = $1) as gate, (select count(*)::int from public.buzz_votes where user_id = $1) as votes,
      (select count(*)::int from public.buzz_posts where author_id = $1) as buzzes, (select count(*)::int from public.buzz_comments where author_id = $1) as replies`, [uid])).rows[0];
    check(JSON.stringify(await rows(BIZ)) === JSON.stringify({ gate: 0, votes: 0, buzzes: 0, replies: 0 }), JSON.stringify(await rows(BIZ)));
    check(JSON.stringify(await rows(OTHER)) === JSON.stringify({ gate: 1, votes: 0, buzzes: 1, replies: 1 }), JSON.stringify(await rows(OTHER)));
  });
  await expectOk(t("students are not touched: a vote, a reply, and the feed still"), async () => {
    await asVal(BOB, "select public.buzz_v2_vote($1, 1)", [thread.id]);
    await db.query("delete from public.buzz_rate_log");
    check((await reply(BOB, thread.id, "Alkek's fourth floor is quiet."))?.id, "no reply");
    check(JSON.stringify(await asVal(ANN, "select public.buzz_v2_feed()")).includes(thread.id), "Ann lost the feed");
  });
  await expectOk(t("staff are not touched either: an admin by role accepts the guidelines and reads the feed"), async () => {
    const STAFF = await student("dana@txstate.edu", "Dana Staff");
    await db.query("select public.grant_role($1, 'admin')", [STAFF]);
    check((await val("select public.role_of($1)", [STAFF])) === "admin", "not an admin by role");
    await asVal(STAFF, "select public.buzz_v2_accept_gate($1)", [VERSION]);
    check(JSON.stringify(await asVal(STAFF, "select public.buzz_v2_feed()")).includes(thread.id), "the admin does not see the feed");
  });
  await expectOk(t("the helper answers by the kind of account: students and staff yes, business accounts no, and no for the role organization accounts will have"), async () => {
    check((await val("select public.buzz_v2_account_ok($1)", [ANN])) === true, "a student is refused");
    check((await val("select public.buzz_v2_account_ok($1)", [BIZ])) === false, "a business account passes");
    // No account has that role before the organization accounts migration; the helper's second test reads role_of().
    check(/role_of\(p_user\) is distinct from 'organization'/.test(await val("select prosrc from pg_proc where oid = 'public.buzz_v2_account_ok(uuid)'::regprocedure")), "the helper no longer names organization accounts");
  });

  // --- The one gate ---------------------------------------------------------------------------------------------------
  await expectOk(t("every Buzz function the API can call asks who is calling: none reaches Buzz around buzz_v2_me()"), async () => {
    const rows = (await db.query(`
      select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosrc
      from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname like 'buzz%'
        and has_function_privilege('authenticated', p.oid, 'execute')`)).rows;
    check(rows.length > 0, "no Buzz function is callable: the test reads the wrong catalog");
    // Asked directly, or through the viewer check that starts with it. buzz_guidelines_version() is a constant. The
    // first Buzz's functions (migration 42 kept their signatures for old builds) read and write nothing: each only
    // raises 'buzz:update_required'.
    const gated = (src) => /buzz_v2_me\(\)|buzz_v2_viewer\(\)/.test(src);
    const retired = (src) => /buzz:update_required:/.test(src) && !/\b(select|insert|update|delete|perform|execute)\b/i.test(src.replace(/'[^']*'/g, "''"));
    const constant = new Set(["buzz_guidelines_version"]);
    const open = rows.filter((r) => !gated(r.prosrc) && !retired(r.prosrc) && !constant.has(r.proname)).map((r) => `${r.proname}(${r.args})`);
    check(rows.some((r) => retired(r.prosrc)) && rows.some((r) => gated(r.prosrc)), "the test no longer tells the retired functions from the gated ones");
    check(open.length === 0, `not gated: ${open.join(", ")}`);
  });
  await expectOk(t("signed out, Buzz answers nothing, as before"), async () => {
    for (const q of ["select public.buzz_v2_feed()", "select public.buzz_v2_gate()", "select public.buzz_v2_account_ok(gen_random_uuid())"]) {
      let refused = false;
      try { await asAnon(() => db.query(q)); } catch { refused = true; }
      check(refused, `anon ran: ${q}`);
    }
    let own = false;
    try { await as(ANN, () => db.query("select public.buzz_v2_account_ok($1)", [ANN])); } catch { own = true; }
    check(own, "a signed-in caller asks about any account");
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 81's schema exactly; the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check((await refusedWith(() => asVal(BIZ, "select public.buzz_v2_gate()"), "forbidden")) !== null, "still refused after the rollback");
    await db.exec(read(MIGRATION));
    check((await refusedWith(() => asVal(BIZ, "select public.buzz_v2_feed()"), "forbidden")) === null, "not applied again");
  });

  // --- Migration 82 on top, as production will take it ----------------------------------------------------------------
  // 83 went live ahead of 82 (it needs nothing of it), so 82 arrives on a database that already refuses the role it
  // adds: organization accounts have no Buzz from their first day, and 82 does not have to touch Buzz.
  const orgMeta = (name) => ({ full_name: name, account_type: "organization", organization_name: name, organization_kind: "club", organization_university_id: TX });
  const kept = async (uid) => (await db.query(`select
    (select count(*)::int from public.buzz_gate where user_id = $1) as gate, (select count(*)::int from public.buzz_votes where user_id = $1) as votes,
    (select count(*)::int from public.buzz_posts where author_id = $1) as buzzes, (select count(*)::int from public.buzz_comments where author_id = $1) as replies`, [uid])).rows[0];
  let CLOSED, OPEN;
  await expectOk(t("migration 82 applies on top of 83: a closed organization account, and an open one that posts on Orbit"), async () => {
    check((await val("select to_regprocedure('public.organization_orbit_ok(uuid)') is null")) === true, "82 was in this database already");
    await db.exec(read(ORGANIZATIONS));
    CLOSED = await signup("chess@gmail.com", orgMeta("Chess Club"));
    OPEN = await signup("robotics@txstate.edu", orgMeta("Robotics Club"));
    // Open, as staff's approval and the owner's acceptance leave it (82's own suite walks those steps).
    await db.query("update public.organizations set owner_id = $2, owner_status = 'accepted', verified = true, verified_at = now() where account_id = $1", [OPEN, ANN]);
    check((await val("select public.role_of($1)", [CLOSED])) === "organization" && (await val("select public.role_of($1)", [OPEN])) === "organization", "not organization accounts");
    check((await val("select public.organization_account_closed($1)", [CLOSED])) === true && (await val("select public.organization_account_closed($1)", [OPEN])) === false, "open and closed");
    check((await val("select public.organization_orbit_ok($1)", [OPEN])) === true, "the open one only reads Orbit");
    await as(OPEN, () => db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Robot night')", [OPEN]));
    check((await val("select public.buzz_v2_account_ok($1)", [CLOSED])) === false && (await val("select public.buzz_v2_account_ok($1)", [OPEN])) === false, "the helper passes an organization account");
  });
  for (const [who, uid] of [["a closed organization account", () => CLOSED], ["an open organization account, though it posts on Orbit,", () => OPEN]]) {
    for (const [what, sql, params] of READS) {
      await mustRefuse(t(`${who} is refused ${what}`), () => asVal(uid(), sql, typeof params === "function" ? params() : params));
    }
    await mustRefuse(t("…and the server writes no buzz in its name"), () => create(uid(), { text: "An announcement nobody asked for, posted anonymously." }));
    await mustRefuse(t("…nor a Global one"), () => create(uid(), { text: "An announcement nobody asked for, posted anonymously.", scope: "global" }));
    await mustRefuse(t("…nor a reply"), () => reply(uid(), thread.id, "Come to our event instead."));
  }
  await expectOk(t("nothing of the organizations' was kept; a business is refused still, and students are not"), async () => {
    for (const uid of [CLOSED, OPEN]) check(JSON.stringify(await kept(uid)) === JSON.stringify({ gate: 0, votes: 0, buzzes: 0, replies: 0 }), JSON.stringify(await kept(uid)));
    check((await refusedWith(() => asVal(BIZ, "select public.buzz_v2_gate()"), "forbidden")) === null, "the business account reads the gate");
    await asVal(ANN, "select public.buzz_v2_gate()");
    check(JSON.stringify(await asVal(BOB, "select public.buzz_v2_feed()")).includes(thread.id), "Bob lost the feed");
  });
  await expectOk(t("83 first and 82 on top give the schema the file order gives (82, then 83)"), async () => {
    // The file order up to 83 itself: later migrations (84, the sign-up flow) are not part of this comparison.
    const reference = await boot({ upTo: MIGRATION.split("/").pop(), live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
  });
  await db.close();
}

done("MIGRATION-83 BUZZ IS STUDENTS' OWN");
