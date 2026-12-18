// Buzz without professors (migration 85) on the staging project, through the real Supabase stack the apps use: Auth
// (the sign-up trigger makes each profile from the metadata the sign-up form sends), the REST API, the apps' own Buzz
// queries for every read and vote, and the service role for the two writes the website's moderated API makes. Never
// runs against production: it refuses production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/buzz-professors.mjs [--restore]
//
// Two students, a professor whose sign-up flow is finished and one still in it (made by the admin API, confirmed, no
// email sent). First the state production has: what a professor reaches in Buzz without 85. Then 85 on its own (the
// file and its public._migrations row, as db:setup records them): both professors refused everywhere with Buzz's own
// error, the server storing nothing in their names, the students untouched, and everything else on the student side
// still the professor's. Then what "professor" being the person's own word means: the answer moves Buzz while the flow
// is open, is fixed once it is finished, and is the database owner's to correct. Then the rollback (the one function
// back to its text, to the byte) and 85 again. Everything made is deleted at the end and every table's row count
// compared with the start. With --restore, 85 is rolled back once more afterwards, so staging ends as it started.
// It needs migrations 83 and 84 on staging first (production has both), and refuses without them.
// mail: none: every account is made with the admin API, confirmed, and nothing here makes Auth send an email.
import fs from "node:fs";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";

// The shared sources import their siblings without an extension, as the bundlers resolve them; this hook adds it (as the
// unit tests in packages/shared/tests do), so the apps' own queries run here against staging.
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      const bare = !/\\.[cm]?[jt]sx?$/.test(specifier);
      if (relative && bare && context.parentURL?.includes("/packages/shared/src/")) {
        try { return await next(specifier + ".ts", context); } catch { return next(specifier + "/index.ts", context); }
      }
      return next(specifier, context);
    }
  `)}`,
  import.meta.url,
);

const PRODUCTION = "dskbzoqreandwwpxiplh";
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
const RESTORE = process.argv.includes("--restore");
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === PRODUCTION) throw new Error("This test writes, deletes and rolls a migration back: it never runs against production.");

const ROOT = new URL("../../../", import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), "utf8");
const MIGRATION = "20261219000000_buzz_professors.sql";
const ROLLBACK = "supabase/rollbacks/20261219000000_buzz_professors.down.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { acceptBuzzGate, getBuzzFeed, getBuzzGate, getBuzzKarma, getBuzzMeta, getBuzzPostingStatus, getBuzzReplies, getBuzzThread, listMyBuzz, voteBuzzItem } = await S("buzz/queries.ts");
const { buzzErrorMessage, isBuzzError, toBuzzError } = await S("buzz/helpers.ts");
const { finishOnboarding, listPeopleToFollow, setAcademicRole } = await S("queries/onboarding.ts");
const { currentTermFor, signUpMetadata } = await S("onboarding.ts");
const { accountAccess, buzzNoticeBody } = await S("account-access.ts");
const { addProfileClass } = await S("queries/profile-page.ts");
const { createFeedPost } = await S("queries/feed.ts");
const { followUser } = await S("queries/follows.ts");

async function mgmt(method, path, body) {
  const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${text.slice(0, 600)}`);
  return text ? JSON.parse(text) : null;
}
const sql = (query) => mgmt("POST", `/v1/projects/${REF}/database/query`, { query });
const project = await mgmt("GET", `/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const keys = await mgmt("GET", `/v1/projects/${REF}/api-keys?reveal=true`);
const URL_ = `https://${REF}.supabase.co`;
const ANON = keys.find((k) => k.name === "anon").api_key;
const SERVICE = keys.find((k) => k.name === "service_role").api_key;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SERVICE, opts);

const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const val = async (q) => { const row = (await sql(q))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0, passes = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 500)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((r) => r.relname);
  return Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
}
// The one function 85 replaces, as the database holds it, and who may call it.
const helper = async () => (await sql(`select
  md5(pg_get_functiondef('public.buzz_v2_account_ok(uuid)'::regprocedure)) as text,
  pg_get_functiondef('public.buzz_v2_account_ok(uuid)'::regprocedure) ~ 'academic_role' as asks_the_role,
  has_function_privilege('authenticated', 'public.buzz_v2_account_ok(uuid)', 'execute') as signed_in,
  has_function_privilege('anon', 'public.buzz_v2_account_ok(uuid)', 'execute') as signed_out`))[0];
const apply = async () => {
  await sql(`begin;\n${read(`supabase/migrations/${MIGRATION}`)}\n;\ninsert into public._migrations (name) values (${lit(MIGRATION)}) on conflict do nothing;\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(4000);
};
const rollBack = async () => {
  await sql(`begin;\n${read(ROLLBACK)}\n;\ndelete from public._migrations where name = ${lit(MIGRATION)};\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(4000);
};

const run = Date.now().toString(36);
const accounts = [];
console.log(`Staging project ${project.name} (${REF}): Buzz without professors (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

// 85 replaces 83's helper and reads the answer 84 added: both are on production, and staging must have them.
if (!(await val("select to_regprocedure('public.buzz_v2_account_ok(uuid)') is not null and to_regprocedure('public.set_academic_role(text)') is not null"))) {
  throw new Error("Staging lacks migration 83 or 84: apply 83, then 82, then 84 (supabase/tests/staging/signup-flow.mjs), and roll them back after 85.");
}
if ((await sql("select name from public._migrations")).some((r) => r.name === MIGRATION)) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
const original = await helper();
await check("staging starts as production is: Buzz's one question about the account does not ask whether its owner teaches", async () => {
  expect(original.asks_the_role === false && original.signed_in === false && original.signed_out === false, JSON.stringify(original));
});
const baseline = await counts();

// --- People --------------------------------------------------------------------------------------------------------------------
/** An account made with the admin API (confirmed, no email sent), with the metadata the sign-up form sends. */
async function account(name, professor = false) {
  const email = `st-prof-${run}-${name}@txstate.edu`;
  const password = `Pf-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: signUpMetadata({ firstName: `${name[0].toUpperCase()}${name.slice(1)}`, lastName: "Rehearsal", role: professor ? "professor" : "student" }) });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(s.error.message);
  return { id: data.user.id, c };
}
const person = async (id) => (await sql(`select role, academic_role, onboarded_at is not null as finished from public.profiles where id = ${lit(id)}`))[0];
/** What the database holds of an account's in Buzz. */
const kept = async (id) => (await sql(`select
  (select count(*)::int from public.buzz_gate where user_id = ${lit(id)}) as gate, (select count(*)::int from public.buzz_votes where user_id = ${lit(id)}) as votes,
  (select count(*)::int from public.buzz_posts where author_id = ${lit(id)}) as buzzes, (select count(*)::int from public.buzz_comments where author_id = ${lit(id)}) as replies`))[0];
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const VERSION = await val("select public.buzz_guidelines_version()");
let ann, bob, prof, late;
await check("two students, a professor whose sign-up flow is finished and one still in it sign in; all four are student-side accounts", async () => {
  [ann, bob, prof, late] = [await account("ann"), await account("bob"), await account("prof", true), await account("late", true)];
  await sql(`update public.profiles set university_id = ${lit(TX)}, created_at = now() - interval '3 days' where id in (${accounts.map(lit).join(", ")})`);
  for (const a of [ann, bob, prof]) await finishOnboarding(a.c);
  for (const [a, role, finished] of [[ann, "student", true], [bob, "student", true], [prof, "professor", true], [late, "professor", false]]) {
    const p = await person(a.id);
    expect(p.role === "student" && p.academic_role === role && p.finished === finished, JSON.stringify(p));
  }
});

// The website's moderated API stores a buzz or a reply with the service role, naming the author (apps/web buzz-server).
const serverWrite = async (fn, args) => {
  const { data, error } = await admin.rpc(fn, { ...args, p_status: "active", p_support_link: false, p_moderation: null });
  if (error) throw toBuzzError(error);
  return data;
};
const serverBuzz = (author, text, scope) => serverWrite("buzz_v2_create", { p_author: author, p_input: scope ? { text, scope } : { text } });
const serverReply = (author, thread, text) => serverWrite("buzz_v2_reply", { p_author: author, p_thread: thread, p_input: { text } });

let thread;
await check("students use Buzz: both accept the guidelines, the server stores Ann's buzz, Bob opens it", async () => {
  for (const s of [ann, bob]) expect((await acceptBuzzGate(s.c, VERSION)).accepted === true, "not accepted");
  thread = (await serverBuzz(ann.id, `Is the midterm curved? (rehearsal ${run})`)).id;
  expect(thread, "no buzz");
  // Past Buzz's publishing delay, which hides a new buzz from everyone but its author for a while.
  await sql(`update public.buzz_posts set visible_at = now() - interval '1 minute' where id = ${lit(thread)}`);
  expect((await getBuzzThread(bob.c, thread)).root.text.includes(run), "Bob does not read it");
});

// --- Without 85: what production's rules let a professor reach ------------------------------------------------------------------
let before;
await check("without 85, a professor accepts the guidelines, opens the student's buzz, reads the feed and votes, and the server stores a reply in their name", async () => {
  expect((await acceptBuzzGate(prof.c, VERSION)).accepted === true, "refused already");
  expect((await getBuzzThread(prof.c, thread)).root.text.includes(run), "they do not read the buzz");
  await getBuzzFeed(prof.c, { scope: "campus", sort: "new" });
  await voteBuzzItem(prof.c, thread, 1);
  expect((await serverReply(prof.id, thread, `It is not curved. (rehearsal ${run})`)).id, "no reply");
  before = await kept(prof.id);
  expect(before.gate === 1 && before.votes === 1 && before.replies === 1, JSON.stringify(before));
});

// --- 85 on staging, as production takes it ---------------------------------------------------------------------------------------
await check(`${MIGRATION} applies on its own and is recorded; the question stays internal`, async () => {
  const t0 = Date.now();
  await apply();
  console.log(`    applied in ${Date.now() - t0 - 4000} ms`);
  const now = await helper();
  expect(now.asks_the_role === true && now.text !== original.text && now.signed_in === false && now.signed_out === false, JSON.stringify(now));
  expect((await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 1, "not recorded");
});

const CALLS = [
  ["the guidelines", (c) => getBuzzGate(c)],
  ["accepting them", (c) => acceptBuzzGate(c, VERSION)],
  ["the campus feed", (c) => getBuzzFeed(c, { scope: "campus", sort: "new" })],
  ["the global feed", (c) => getBuzzFeed(c, { scope: "global", sort: "hot" })],
  ["a search", (c) => getBuzzFeed(c, { scope: "global", sort: "new", q: "midterm" })],
  ["the board's counts", (c) => getBuzzMeta(c, "campus")],
  ["a thread", (c) => getBuzzThread(c, thread)],
  ["its replies", (c) => getBuzzReplies(c, thread, 0)],
  ["their own buzzes", (c) => listMyBuzz(c, "threads")],
  ["their own replies", (c) => listMyBuzz(c, "replies")],
  ["their karma", (c) => getBuzzKarma(c)],
  ["their posting status", (c) => getBuzzPostingStatus(c)],
  ["a vote", (c) => voteBuzzItem(c, thread, -1)],
];
const refusedEverywhere = async (c) => {
  const wrong = [];
  for (const [what, call] of CALLS) {
    try { await call(c); wrong.push(`${what}: allowed`); } catch (e) { if (!isBuzzError(e, "forbidden")) wrong.push(`${what}: ${e?.code} ${e?.message}`); }
  }
  return wrong;
};
await check(`with 85, the professor who used Buzz is refused all ${CALLS.length} of the apps' Buzz calls, each with Buzz's own "forbidden"`, async () => {
  const wrong = await refusedEverywhere(prof.c);
  expect(wrong.length === 0, wrong.join("; "));
});
await check("…and so is the professor still in the sign-up flow", async () => {
  const wrong = await refusedEverywhere(late.c);
  expect(wrong.length === 0, wrong.join("; "));
});
await check('…in words the apps already show as a notice: "Buzz is for students."', async () => {
  let e = null;
  try { await getBuzzFeed(prof.c, { scope: "global", sort: "new" }); } catch (x) { e = x; }
  expect(e && buzzErrorMessage(e) === "Buzz is for students.", `${e?.message}`);
});
await check("…and the server stores nothing in their names: no buzz, no Global buzz, no reply; what one had before is as it was", async () => {
  for (const p of [prof, late]) {
    for (const [what, write] of [["a buzz", () => serverBuzz(p.id, `Office hours moved to Thursday. (rehearsal ${run})`)], ["a Global buzz", () => serverBuzz(p.id, `Office hours moved to Thursday. (rehearsal ${run})`, "global")], ["a reply", () => serverReply(p.id, thread, `See me after class. (rehearsal ${run})`)]]) {
      let e = null;
      try { await write(); } catch (x) { e = x; }
      expect(isBuzzError(e, "forbidden"), `${what}: ${e ? `${e.code} ${e.message}` : "stored"}`);
    }
  }
  expect(JSON.stringify(await kept(prof.id)) === JSON.stringify(before), JSON.stringify(await kept(prof.id)));
  expect(JSON.stringify(await kept(late.id)) === JSON.stringify({ gate: 0, votes: 0, buzzes: 0, replies: 0 }), JSON.stringify(await kept(late.id)));
});
await check("the apps ask the same question before any of it: their own rule gives a professor no Buzz and the professor's notice", async () => {
  const p = await person(prof.id), s = await person(ann.id);
  expect(accountAccess(p.role, undefined, p.academic_role).buzz === false && accountAccess(s.role, undefined, s.academic_role).buzz === true, "the apps' rule and the database's disagree");
  expect(/professors do not open it/.test(buzzNoticeBody(p.academic_role)), buzzNoticeBody(p.academic_role));
});
await check("students are not touched: the gate, the feeds, a thread, a vote, a reply through the server, their own lists", async () => {
  expect((await getBuzzGate(bob.c)).accepted === true, "Bob's acceptance is gone");
  await getBuzzFeed(bob.c, { scope: "campus", sort: "new" });
  await getBuzzFeed(bob.c, { scope: "global", sort: "hot" });
  await getBuzzMeta(bob.c, "campus");
  expect((await getBuzzThread(bob.c, thread)).root.text.includes(run), "Bob lost the thread");
  await voteBuzzItem(bob.c, thread, 1);
  expect((await serverReply(bob.id, thread, `Nobody knows. Bring a pencil. (rehearsal ${run})`)).id, "no reply");
  expect((await listMyBuzz(ann.c, "threads")).items.some((b) => b.item.id === thread), "Ann's own list lost her buzz");
  await getBuzzPostingStatus(ann.c);
});
await check("a professor keeps everything else: a post on Orbit, a follow, a course on their profile, people to follow", async () => {
  const post = await createFeedPost(prof.c, prof.id, { body: `Office hours moved to Thursday. (rehearsal ${run})`, universityId: TX, images: [], imageMeta: [], videos: [] });
  expect(post?.id, "no post");
  await followUser(prof.c, prof.id, ann.id);
  await addProfileClass(prof.c, prof.id, { term: currentTermFor("semester"), code: "MGEO 3358" });
  const suggested = (await listPeopleToFollow(prof.c, 60)).map((p) => p.id);
  expect(suggested.includes(bob.id) && !suggested.includes(ann.id), `people to follow: ${suggested.length}`);
  const rows = (await sql(`select (select count(*)::int from public.feed_posts where author_id = ${lit(prof.id)}) as posts, (select count(*)::int from public.follows where follower_id = ${lit(prof.id)}) as follows, (select count(*)::int from public.profile_classes where user_id = ${lit(prof.id)}) as classes`))[0];
  expect(rows.posts === 1 && rows.follows === 1 && rows.classes === 1, JSON.stringify(rows));
});
await check("signed out, Buzz answers nothing, as before", async () => {
  let e = null;
  try { await getBuzzFeed(createClient(URL_, ANON, opts), { scope: "global", sort: "new" }); } catch (x) { e = x; }
  expect(e && !isBuzzError(e, "forbidden"), e ? "the signed-out answer changed" : "allowed");
});

// --- "Professor" is the person's own word ----------------------------------------------------------------------------------------
await check("while the sign-up flow is open the answer is still the person's, and Buzz follows it as it stands", async () => {
  expect((await setAcademicRole(late.c, "student")) === "student", "the role step refused");
  await getBuzzGate(late.c);
  expect((await setAcademicRole(late.c, "professor")) === "professor", "the role step refused");
  expect((await refusedEverywhere(late.c)).length === 0, "a professor again reaches Buzz");
});
await check("once the flow is finished nobody renames themselves: a professor stays out, a student stays in", async () => {
  expect(await setAcademicRole(prof.c, "student").then(() => false, () => true), "the role step changed a finished professor");
  await prof.c.from("profiles").update({ academic_role: "student" }).eq("id", prof.id);
  await bob.c.from("profiles").update({ academic_role: "professor" }).eq("id", bob.id);
  expect((await person(prof.id)).academic_role === "professor" && (await person(bob.id)).academic_role === "student", "a profile update rewrote the answer");
  expect((await refusedEverywhere(prof.c)).length === 0, "the professor reaches Buzz");
  await getBuzzGate(bob.c);
});
await check("a mistaken answer is the database owner's to correct: the student who chose Professor then opens Buzz", async () => {
  const set = (role) => sql(`begin; select set_config('app.role_change', 'on', true); update public.profiles set academic_role = ${lit(role)} where id = ${lit(prof.id)}; commit;`);
  await set("student");
  expect((await getBuzzThread(prof.c, thread)).root.text.includes(run), "they do not read the buzz");
  await set("professor");
  expect((await refusedEverywhere(prof.c)).length === 0, "a professor again reaches Buzz");
});

// --- The rollback, and 85 again ------------------------------------------------------------------------------------------------
await check("the rollback puts the function back as it was, to the byte, and drops the record; a professor reads Buzz again", async () => {
  await rollBack();
  const now = await helper();
  expect(now.text === original.text && now.signed_in === false && now.signed_out === false, JSON.stringify({ original, now }));
  expect((await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 0, "still recorded");
  expect((await getBuzzGate(prof.c)).accepted === true, "the professor's acceptance is gone");
});
await check("85 applies again; both professors are refused again", async () => {
  await apply();
  expect((await refusedEverywhere(prof.c)).length === 0 && (await refusedEverywhere(late.c)).length === 0, "not refused");
});

// --- Cleanup -----------------------------------------------------------------------------------------------------------------
await check("everything made is deleted; every table's row count is as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
  const replies = (await sql(`select id from public.buzz_comments where author_id in (${ours})`)).map((r) => r.id);
  const entities = [thread, ...replies].filter(Boolean).map(lit).join(", ") || "null";
  for (const t of ["mod_queue", "moderation_events", "report_auto_hides"]) {
    if (await val(`select to_regclass('public.${t}') is not null`)) await sql(`delete from public.${t} where entity_id in (${entities})`).catch(() => undefined);
  }
  await sql(`delete from public.buzz_posts where author_id in (${ours})`);
  await sql(`delete from public.buzz_comments where author_id in (${ours})`);
  await sql(`delete from public.buzz_rate_log where user_id in (${ours})`).catch(() => undefined);
  await sql(`delete from public.feed_posts where author_id in (${ours})`);
  if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  // The audit logs are append-only: this run's rows stay, and are counted so the comparison allows for them.
  const logs = {};
  for (const log of ["staff_audit_log", "audit_log"]) {
    if (await val(`select to_regclass('public.${log}') is not null`)) logs[log] = await val(`select count(*)::int from public.${log} where actor_id in (${ours}) or target_id in (${ours})`);
  }
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
  await sleep(2000);
  const after = await counts();
  const expected = { ...baseline };
  for (const [log, n] of Object.entries(logs)) expected[log] = baseline[log] + n;
  // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds 85's row while it is applied.
  const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
  const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  console.log(`    ${Object.values(logs).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
  expect(drift.length === 0, drift.join(", "));
});
if (RESTORE) {
  await check("85 rolled back: staging is as it started", async () => {
    await rollBack();
    const now = await helper();
    expect(now.text === original.text && now.asks_the_role === false, JSON.stringify({ original, now }));
  });
}
const recorded = (await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 1;
console.log(`  85 is ${recorded ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} Buzz without professors on staging: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
