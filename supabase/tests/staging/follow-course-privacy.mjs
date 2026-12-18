// A suggestion never tells what its owner's Classes setting hides (migration 86) on the staging project, through the
// real Supabase stack the apps use: Auth, the REST API, and the apps' own queries for every course, setting, follow
// and list of people to follow, with the words the apps print as the reason. Never runs against production: it refuses
// production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/follow-course-privacy.mjs [--restore]
//
// One student with two courses this term and the people around them (made by the admin API, confirmed, no email sent):
// classmates in both courses whose Classes are open to everyone, kept to friends and kept to themselves, one who shares
// one course and keeps it to themselves, a professor who teaches one and keeps it to themselves, and someone who shares
// nothing. First the state production has: what migration 84's list returns. Then 86 on its own (the file and its
// public._migrations row, as db:setup records them): every shared course ranks, and how many are shared and which are
// returned only for Classes the caller may open. Then the rollback (the function back to its text, to the byte) and 86
// again. Everything made is deleted at the end and every table's row count compared with the start. With --restore,
// 86 is rolled back once more afterwards, so staging ends as it started. It needs migration 84 on staging first
// (production has it), and refuses without it; on production 86 follows 85, which touches nothing of this.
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
const MIGRATION = "20261220000000_follow_course_privacy.sql";
const ROLLBACK = "supabase/rollbacks/20261220000000_follow_course_privacy.down.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { listPeopleToFollow } = await S("queries/onboarding.ts");
const { currentTermFor, followReason, signUpMetadata } = await S("onboarding.ts");
const { addProfileClass, setProfileVisibility } = await S("queries/profile-page.ts");
const { followUser, unfollowUser } = await S("queries/follows.ts");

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
// The one function 86 replaces, as the database holds it, and who may call it.
const list = async () => (await sql(`select
  md5(pg_get_functiondef('public.people_to_follow(integer)'::regprocedure)) as text,
  has_function_privilege('authenticated', 'public.people_to_follow(integer)', 'execute') as signed_in,
  has_function_privilege('anon', 'public.people_to_follow(integer)', 'execute') as signed_out`))[0];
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
console.log(`Staging project ${project.name} (${REF}): suggestions and hidden courses (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

if (!(await val("select to_regprocedure('public.people_to_follow(integer)') is not null"))) {
  throw new Error("Staging lacks migration 84: apply 83, then 82, then 84 (supabase/tests/staging/signup-flow.mjs), and roll them back after 86.");
}
if ((await sql("select name from public._migrations")).some((r) => r.name === MIGRATION)) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
const original = await list();
const baseline = await counts();
const CAMPUS = await val("select name from public.universities where email_domain = 'txstate.edu'");
const TERM = currentTermFor("semester");
const BOTH = ["MGEO 2471", "MGEO 3358"];

// --- People --------------------------------------------------------------------------------------------------------------------
/** An account made with the admin API (confirmed, no email sent), with the metadata the sign-up form sends. */
async function account(name, professor = false) {
  const email = `st-courses-${run}-${name}@txstate.edu`;
  const password = `Cp-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: signUpMetadata({ firstName: `${name[0].toUpperCase()}${name.slice(1)}`, lastName: "Rehearsal", role: professor ? "professor" : "student" }) });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(s.error.message);
  return { id: data.user.id, c };
}
const P = {};
/** A person on the campus: who may open their Classes tab (set as the app's Privacy screen does) and their courses this term. */
const person = async (key, { codes = [], classes = null, professor = false } = {}) => {
  const a = (P[key] = await account(key, professor));
  if (classes) await setProfileVisibility(a.c, a.id, "classes", classes);
  for (const code of codes) await addProfileClass(a.c, a.id, { term: TERM, code });
};
await check("a student with two courses this term and seven people around them sign in; a profile's Classes start as friends-only", async () => {
  await person("me", { codes: BOTH });
  await person("open2", { codes: [...BOTH, "MGEO 1310"], classes: "public" });
  await person("friends2", { codes: BOTH });
  await person("private2", { codes: BOTH, classes: "private" });
  await person("private1", { codes: ["MGEO 2471"], classes: "private" });
  await person("teaches", { codes: ["MGEO 3358"], classes: "private", professor: true });
  await person("filler");
  const settings = Object.fromEntries((await sql(`select id, classes_visibility from public.profiles where id in (${accounts.map(lit).join(", ")})`)).map((r) => [r.id, r.classes_visibility]));
  expect(settings[P.me.id] === "friends" && settings[P.friends2.id] === "friends" && settings[P.open2.id] === "public" && settings[P.private2.id] === "private", JSON.stringify(Object.values(settings)));
});
const HIDDEN = ["friends2", "private2", "private1", "teaches"];
const nameOf = (id) => Object.keys(P).find((k) => P[k].id === id) ?? id;
/** The caller's list as the apps read it, this run's people only (staging holds other sessions' people too). */
const suggestions = async (who) => (await listPeopleToFollow(who.c, 60)).filter((r) => accounts.includes(r.id));
const row = (rows, key) => rows.find((r) => r.id === P[key].id);
/** Each tier's people are all listed, and after everyone of the tier before. */
const tiersHold = (rows, tiers) => {
  const names = rows.map((r) => nameOf(r.id));
  let floor = -1;
  for (const tier of tiers) {
    const places = tier.map((k) => names.indexOf(k));
    expect(places.every((p) => p >= 0), `${tier.join("/")} is missing: ${names.join(" > ")}`);
    expect(Math.min(...places) > floor, `${tier.join("/")} is not after the tier before it: ${names.join(" > ")}`);
    floor = Math.max(...places);
  }
};
/** Everything a row says about what the two share. */
const shared = (r) => JSON.stringify([r.sameClass, r.sameMajor, r.sharedCourses, r.courseCodes, r.sameHighSchool, r.highSchool, r.sameHometown, r.hometown]);
const NOTHING = JSON.stringify([false, false, 0, [], false, null, false, null]);

// --- Without 86: what production's list returns -----------------------------------------------------------------------------------
let columns;
await check("without 86, Classes kept to Only me do not rank, and the number of shared courses is returned for Classes kept to Friends", async () => {
  const rows = await suggestions(P.me);
  expect(row(rows, "open2").sharedCourses === 2 && row(rows, "open2").courseCodes.join() === BOTH.join(), shared(row(rows, "open2")));
  expect(row(rows, "friends2").sharedCourses === 2 && row(rows, "friends2").courseCodes.length === 0, shared(row(rows, "friends2")));
  expect(row(rows, "private2").sharedCourses === 0 && row(rows, "private1").sharedCourses === 0, "Only-me classes were counted");
  tiersHold(rows, [["open2", "friends2"], ["private2", "private1", "teaches", "filler"]]);
  const raw = await P.me.c.rpc("people_to_follow", { p_limit: 5 });
  expect(!raw.error && raw.data.length > 0, raw.error?.message ?? "an empty list");
  columns = Object.keys(raw.data[0]).join(",");
});

// --- 86 on staging, as production takes it ---------------------------------------------------------------------------------------
await check(`${MIGRATION} applies on its own and is recorded; the columns and who may call it are the same`, async () => {
  const t0 = Date.now();
  await apply();
  console.log(`    applied in ${Date.now() - t0 - 4000} ms`);
  const now = await list();
  expect(now.text !== original.text && now.signed_in === true && now.signed_out === false, JSON.stringify(now));
  expect((await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 1, "not recorded");
  const raw = await P.me.c.rpc("people_to_follow", { p_limit: 5 });
  expect(!raw.error && Object.keys(raw.data[0]).join(",") === columns, raw.error?.message ?? `the columns changed: ${Object.keys(raw.data[0]).join(",")}`);
});
let rows;
await check("with 86, every shared course ranks, whoever may read it: two shared before one, both before the rest of the campus", async () => {
  rows = await suggestions(P.me);
  tiersHold(rows, [["open2", "friends2", "private2"], ["private1", "teaches"], ["filler"]]);
});
await check("Classes open to everyone: the shared courses are counted and named, no others, and the apps print them as the reason", async () => {
  const r = row(rows, "open2");
  expect(r.sharedCourses === 2 && r.courseCodes.join() === BOTH.join(), shared(r));
  expect(followReason(r, CAMPUS) === BOTH.join(", "), followReason(r, CAMPUS));
});
await check("Classes kept to Friends or to Only me: no number and no names, for a student and for a professor; the row says what the rest of the campus's rows say", async () => {
  for (const key of HIDDEN) expect(shared(row(rows, key)) === NOTHING, `${key} tells its courses: ${shared(row(rows, key))}`);
  expect(shared(row(rows, "filler")) === NOTHING, shared(row(rows, "filler")));
  for (const key of ["friends2", "private2", "private1"]) expect(followReason(row(rows, key), CAMPUS) === `At ${CAMPUS}`, `${key}: ${followReason(row(rows, key), CAMPUS)}`);
  expect(followReason(row(rows, "teaches"), CAMPUS) === `Professor (self-reported) at ${CAMPUS}`, followReason(row(rows, "teaches"), CAMPUS));
});
await check("the REST API's own answer holds no more than that: nothing in a hidden row names or counts a course", async () => {
  const raw = await P.me.c.rpc("people_to_follow", { p_limit: 60 });
  expect(!raw.error, raw.error?.message);
  for (const key of HIDDEN) {
    const r = raw.data.find((x) => x.id === P[key].id);
    expect(r && r.shared_courses === 0 && Array.isArray(r.course_codes) && r.course_codes.length === 0 && !/MGEO/.test(JSON.stringify(r)), `${key}: ${JSON.stringify(r)}`);
  }
  expect(!Object.keys(raw.data[0]).some((k) => /score|rank|count|visib/.test(k)), `a rank or a setting is returned: ${Object.keys(raw.data[0]).join(",")}`);
});
await check("someone who follows the caller is not their friend yet: still nothing", async () => {
  await followUser(P.friends2.c, P.friends2.id, P.me.id);
  expect(shared(row(await suggestions(P.me), "friends2")) === NOTHING, "a one-way follow told the courses");
  await unfollowUser(P.friends2.c, P.friends2.id, P.me.id);
});
await check("the other way round: the person who hides their courses is suggested the classmate, and told only what that classmate shows", async () => {
  const theirs = await suggestions(P.private2);
  expect(shared(row(theirs, "me")) === NOTHING, `friends-only courses were told: ${shared(row(theirs, "me"))}`);
  expect(row(theirs, "open2").sharedCourses === 2 && row(theirs, "open2").courseCodes.join() === BOTH.join(), shared(row(theirs, "open2")));
  tiersHold(theirs, [["me", "open2", "friends2"], ["filler"]]);
});
await check("opening Classes to everyone on the Privacy screen is what tells them; closing them again takes it back", async () => {
  await setProfileVisibility(P.private2.c, P.private2.id, "classes", "public");
  const shown = row(await suggestions(P.me), "private2");
  expect(shown.sharedCourses === 2 && shown.courseCodes.join() === BOTH.join(), shared(shown));
  await setProfileVisibility(P.private2.c, P.private2.id, "classes", "private");
  expect(shared(row(await suggestions(P.me), "private2")) === NOTHING, "closing the tab did not take it back");
});
await check("signed out, the list answers nothing, as before", async () => {
  expect((await createClient(URL_, ANON, opts).rpc("people_to_follow", { p_limit: 5 })).error, "anon ran people_to_follow()");
});

// --- The rollback, and 86 again ------------------------------------------------------------------------------------------------
await check("the rollback puts the function back as it was, to the byte, and drops the record; the number comes back", async () => {
  await rollBack();
  const now = await list();
  expect(now.text === original.text && now.signed_in === true && now.signed_out === false, JSON.stringify({ original, now }));
  expect((await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 0, "still recorded");
  expect(row(await suggestions(P.me), "friends2").sharedCourses === 2, "84's list did not come back");
});
await check("86 applies again; the number is gone again", async () => {
  await apply();
  expect(shared(row(await suggestions(P.me), "friends2")) === NOTHING, "not applied");
});

// --- Cleanup -----------------------------------------------------------------------------------------------------------------
await check("everything made is deleted; every table's row count is as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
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
  // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds 86's row while it is applied.
  const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
  const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  console.log(`    ${Object.values(logs).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
  expect(drift.length === 0, drift.join(", "));
});
if (RESTORE) {
  await check("86 rolled back: staging is as it started", async () => {
    await rollBack();
    expect((await list()).text === original.text, "the function is not as it started");
  });
}
const recorded = (await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 1;
console.log(`  86 is ${recorded ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} suggestions and hidden courses on staging: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
