// Buzz is students' own (migration 83) on the staging project, through the real Supabase stack the apps use: Auth (the
// sign-up trigger makes the business account from its metadata), the REST API, the apps' own Buzz queries for every
// read and vote, and the service role for the two writes the website's moderated API makes. Never runs against
// production: it refuses production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/buzz-students.mjs [--restore]
//
// Two students of one campus and a business owner (made by the admin API, confirmed, no email sent). First the state
// production has: what the business account reaches in Buzz without 83. Then 83 on its own (the file and its
// public._migrations row, as db:setup records them): the business account refused everywhere with Buzz's own error,
// the students untouched. Then the rollback (the two functions back to their text, to the byte) and 83 again.
// Everything made is deleted at the end and every table's row count compared with the start. With --restore, 83 is
// rolled back once more afterwards, so staging ends as it started. It needs migrations 39 and 42 only.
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
const MIGRATION = "20261217000000_buzz_students.sql";
const ROLLBACK = "supabase/rollbacks/20261217000000_buzz_students.down.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { acceptBuzzGate, getBuzzFeed, getBuzzGate, getBuzzKarma, getBuzzMeta, getBuzzPostingStatus, getBuzzReplies, getBuzzThread, listMyBuzz, voteBuzzItem } = await S("buzz/queries.ts");
const { buzzErrorMessage, isBuzzError, toBuzzError } = await S("buzz/helpers.ts");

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
// The two functions 83 replaces, as the database holds them, and whether its helper exists.
const functions = async () => (await sql(`select
  md5(pg_get_functiondef('public.buzz_v2_me()'::regprocedure)) as me,
  md5(pg_get_functiondef('public.buzz_v2_assert_writer(uuid)'::regprocedure)) as writer,
  to_regprocedure('public.buzz_v2_account_ok(uuid)') is not null as helper`))[0];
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
console.log(`Staging project ${project.name} (${REF}): Buzz is students' own (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

const had = (await sql("select name from public._migrations")).some((r) => r.name === MIGRATION);
if (had) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
const original = await functions();
await check("staging starts as production is: the two Buzz functions as migration 42 wrote them, no helper", async () => {
  expect(original.helper === false, "buzz_v2_account_ok() is there without the migration");
  expect(!/buzz_v2_account_ok/.test(await val("select pg_get_functiondef('public.buzz_v2_me()'::regprocedure)")), "buzz_v2_me() already asks the kind of account");
});
const baseline = await counts();

// --- People --------------------------------------------------------------------------------------------------------------------
async function account(name, { email, meta } = {}) {
  const address = email ?? `st-buzz-${run}-${name}@txstate.edu`;
  const password = `Bz-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email: address, password, email_confirm: true, user_metadata: meta ?? { full_name: `${name[0].toUpperCase()}${name.slice(1)} Rehearsal` } });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email: address, password });
  if (s.error) throw new Error(s.error.message);
  return { id: data.user.id, c };
}
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const VERSION = await val("select public.buzz_guidelines_version()");
let ann, bob, biz, businessId;
await check("two students of one campus and a business owner sign in", async () => {
  [ann, bob] = [await account("ann"), await account("bob")];
  await sql(`update public.profiles set university_id = ${lit(TX)}, created_at = now() - interval '3 days' where id in (${accounts.map(lit).join(", ")})`);
  biz = await account("shop", { email: `st-buzz-${run}@shop-staging.example`, meta: { account_type: "business", full_name: "Sam Rehearsal", business_name: `Rehearsal Coffee ${run}`, business_category: "food", business_university_id: TX } });
  businessId = await val(`select id from public.businesses where owner_id = ${lit(biz.id)}`);
  expect((await val(`select public.is_business_account(${lit(biz.id)})`)) === true && businessId, "the business account was not made as one");
});

// The website's moderated API stores a buzz or a reply with the service role, naming the author (apps/web buzz-server).
const serverWrite = async (fn, args) => {
  const { data, error } = await admin.rpc(fn, { ...args, p_status: "active", p_support_link: false, p_moderation: null });
  if (error) throw toBuzzError(error);
  return data;
};
const serverBuzz = (author, text) => serverWrite("buzz_v2_create", { p_author: author, p_input: { text } });
const serverReply = (author, thread, text) => serverWrite("buzz_v2_reply", { p_author: author, p_thread: thread, p_input: { text } });

let thread;
await check("students use Buzz: both accept the guidelines, the server stores Ann's buzz, Bob opens it", async () => {
  for (const s of [ann, bob]) expect((await acceptBuzzGate(s.c, VERSION)).accepted === true, "not accepted");
  thread = (await serverBuzz(ann.id, `Where is everyone studying tonight? (rehearsal ${run})`)).id;
  expect(thread, "no buzz");
  // Past Buzz's publishing delay, which hides a new buzz from everyone but its author for a while.
  await sql(`update public.buzz_posts set visible_at = now() - interval '1 minute' where id = ${lit(thread)}`);
  expect((await getBuzzThread(bob.c, thread)).root.text.includes(run), "Bob does not read it");
});

// --- Without 83: what production's rules let a business account reach -----------------------------------------------------------
let before = 0;
await check("without 83, the business account accepts the guidelines, opens the student's buzz and reads the feed and its counts", async () => {
  expect((await acceptBuzzGate(biz.c, VERSION)).accepted === true, "refused already");
  expect((await getBuzzThread(biz.c, thread)).root.text.includes(run), "it does not read the buzz");
  await getBuzzFeed(biz.c, { scope: "global", sort: "new" });
  await getBuzzMeta(biz.c, "global");
});
await check("…and the server stores a reply in its name; only its vote is refused (migration 39's trigger)", async () => {
  expect((await serverReply(biz.id, thread, `Come by our shop instead. (rehearsal ${run})`)).id, "no reply");
  before = await val(`select count(*)::int from public.buzz_comments where author_id = ${lit(biz.id)}`);
  expect(before === 1, `${before} replies`);
  let refused = null;
  try { await voteBuzzItem(biz.c, thread, 1); } catch (e) { refused = e; }
  expect(refused && !isBuzzError(refused, "forbidden"), "its vote was allowed, or 83 is already answering");
});

// --- 83 on staging, as production takes it ---------------------------------------------------------------------------------------
await check(`${MIGRATION} applies on its own and is recorded; its helper is internal`, async () => {
  const t0 = Date.now();
  await apply();
  console.log(`    applied in ${Date.now() - t0 - 4000} ms`);
  const o = (await sql(`select
    has_function_privilege('authenticated', 'public.buzz_v2_account_ok(uuid)', 'execute') as signed_in,
    has_function_privilege('anon', 'public.buzz_v2_account_ok(uuid)', 'execute') as signed_out,
    has_function_privilege('authenticated', 'public.buzz_v2_me()', 'execute') as me_before_and_after,
    (select count(*)::int from public._migrations where name = ${lit(MIGRATION)}) as recorded`))[0];
  expect(o.signed_in === false && o.signed_out === false && o.recorded === 1, JSON.stringify(o));
  const now = await functions();
  expect(now.helper && now.me !== original.me && now.writer !== original.writer, JSON.stringify(now));
});

const CALLS = [
  ["the guidelines", (c) => getBuzzGate(c)],
  ["accepting them", (c) => acceptBuzzGate(c, VERSION)],
  ["the campus feed", (c) => getBuzzFeed(c, { scope: "campus", sort: "new" })],
  ["the global feed", (c) => getBuzzFeed(c, { scope: "global", sort: "hot" })],
  ["a search", (c) => getBuzzFeed(c, { scope: "global", sort: "new", q: "studying" })],
  ["the board's counts", (c) => getBuzzMeta(c, "campus")],
  ["a thread", (c) => getBuzzThread(c, thread)],
  ["its replies", (c) => getBuzzReplies(c, thread, 0)],
  ["its own buzzes", (c) => listMyBuzz(c, "threads")],
  ["its own replies", (c) => listMyBuzz(c, "replies")],
  ["its karma", (c) => getBuzzKarma(c)],
  ["its posting status", (c) => getBuzzPostingStatus(c)],
  ["a vote", (c) => voteBuzzItem(c, thread, 1)],
];
const refusedEverywhere = async (c) => {
  const wrong = [];
  for (const [what, call] of CALLS) {
    try { await call(c); wrong.push(`${what}: allowed`); } catch (e) { if (!isBuzzError(e, "forbidden")) wrong.push(`${what}: ${e?.code} ${e?.message}`); }
  }
  return wrong;
};
await check(`with 83, the business account is refused all ${CALLS.length} of the apps' Buzz calls, each with Buzz's own "forbidden"`, async () => {
  const wrong = await refusedEverywhere(biz.c);
  expect(wrong.length === 0, wrong.join("; "));
});
await check('…in words the apps already show: "Buzz is for students."', async () => {
  let e = null;
  try { await getBuzzFeed(biz.c, { scope: "global", sort: "new" }); } catch (x) { e = x; }
  expect(e && buzzErrorMessage(e) === "Buzz is for students.", `${e?.message}`);
});
await check("…and the server stores nothing in its name: no buzz, no reply", async () => {
  for (const [what, write] of [["a buzz", () => serverBuzz(biz.id, `Half-price coffee today. (rehearsal ${run})`)], ["a global buzz", () => serverWrite("buzz_v2_create", { p_author: biz.id, p_input: { text: `Half-price coffee today. (rehearsal ${run})`, scope: "global" } })], ["a reply", () => serverReply(biz.id, thread, `Still half price. (rehearsal ${run})`)]]) {
    let e = null;
    try { await write(); } catch (x) { e = x; }
    expect(isBuzzError(e, "forbidden"), `${what}: ${e ? `${e.code} ${e.message}` : "stored"}`);
  }
  const rows = (await sql(`select (select count(*)::int from public.buzz_posts where author_id = ${lit(biz.id)}) as buzzes, (select count(*)::int from public.buzz_comments where author_id = ${lit(biz.id)}) as replies, (select count(*)::int from public.buzz_votes where user_id = ${lit(biz.id)}) as votes`))[0];
  expect(rows.buzzes === 0 && rows.replies === before && rows.votes === 0, JSON.stringify(rows));
});
await check("students are not touched: the gate, the feeds, a thread, a vote, a reply through the server, their own lists", async () => {
  expect((await getBuzzGate(bob.c)).accepted === true, "Bob's acceptance is gone");
  await getBuzzFeed(bob.c, { scope: "campus", sort: "new" });
  await getBuzzFeed(bob.c, { scope: "global", sort: "hot" });
  await getBuzzMeta(bob.c, "campus");
  expect((await getBuzzThread(bob.c, thread)).root.text.includes(run), "Bob lost the thread");
  await voteBuzzItem(bob.c, thread, 1);
  expect((await serverReply(bob.id, thread, `Alkek's fourth floor is quiet. (rehearsal ${run})`)).id, "no reply");
  expect((await listMyBuzz(ann.c, "threads")).items.some((b) => b.item.id === thread), "Ann's own list lost her buzz");
  await getBuzzPostingStatus(ann.c);
});
await check("signed out, Buzz answers nothing, as before", async () => {
  let e = null;
  try { await getBuzzFeed(createClient(URL_, ANON, opts), { scope: "global", sort: "new" }); } catch (x) { e = x; }
  expect(e && !isBuzzError(e, "forbidden"), e ? "the signed-out answer changed" : "allowed");
});

// --- The rollback, and 83 again ------------------------------------------------------------------------------------------------
await check("the rollback puts both functions back as they were, to the byte, drops the helper and the record", async () => {
  await rollBack();
  const now = await functions();
  expect(now.me === original.me && now.writer === original.writer && now.helper === false, JSON.stringify({ original, now }));
  expect((await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 0, "still recorded");
  await getBuzzGate(biz.c);
});
await check("83 applies again; the business account is refused again", async () => {
  await apply();
  expect((await refusedEverywhere(biz.c)).length === 0, "not refused");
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
  if (businessId) await sql(`delete from public.businesses where id = ${lit(businessId)}`);
  if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  // The audit logs are append-only: this run's rows stay, and are counted so the comparison allows for them.
  const kept = {};
  for (const log of ["staff_audit_log", "audit_log"]) {
    if (await val(`select to_regclass('public.${log}') is not null`)) kept[log] = await val(`select count(*)::int from public.${log} where actor_id in (${ours}) or target_id in (${ours})${businessId ? ` or target_id = ${lit(businessId)}` : ""}`);
  }
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
  await sleep(2000);
  const after = await counts();
  const expected = { ...baseline };
  for (const [log, n] of Object.entries(kept)) expected[log] = baseline[log] + n;
  // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds 83's row while it is applied.
  const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
  const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  console.log(`    ${Object.values(kept).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
  expect(drift.length === 0, drift.join(", "));
});
if (RESTORE) {
  await check("83 rolled back: staging is as it started", async () => {
    await rollBack();
    const now = await functions();
    expect(now.me === original.me && now.writer === original.writer && now.helper === false, JSON.stringify({ original, now }));
  });
}
const recorded = (await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 1;
console.log(`  83 is ${recorded ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} Buzz is students' own on staging: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
