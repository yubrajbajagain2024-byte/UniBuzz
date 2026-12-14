// Migration 79 (UniBuzz is for signed-in students only) rehearsed on the staging project through the real Supabase
// stack: Auth, the REST API (PostgREST), GraphQL and the management API's SQL. It needs 79 not yet there. First, read
// only: Auth asks new accounts to confirm their email (no session before that) and allows no anonymous sign-ins, and
// what `public` grants new objects by default still includes signed-in students. A throwaway student with a public post
// is made for the run. Before 79 the public key alone reads that post; after it every table, view and function refuses
// the public key (REST and GraphQL), except the universities list and the three sign-up calls, while the student reads
// and writes as before, and an account whose email is not confirmed cannot sign in. Signed-in students and the service
// role keep exactly the privileges they had. Then its rollback (the signed-out role gets exactly what it had back), then
// 79 again (with --restore it is left rolled back). Everything the run made is deleted and every table's row count
// compared with the start. Never runs against production.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/signed-in-only.mjs [--restore]
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const PRODUCTION = "dskbzoqreandwwpxiplh";
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
const RESTORE = process.argv.includes("--restore");
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === PRODUCTION) throw new Error("This rehearsal applies and rolls back a migration: it never runs against production.");

const ROOT = new URL("../../../", import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), "utf8");
const MIGRATION = "20261213000000_signed_in_only.sql";
const ROLLBACK = "supabase/rollbacks/20261213000000_signed_in_only.down.sql";
/** What the signed-out role may still do after 79. */
const ANON_ALLOWED = ["table universities SELECT", "function allowed_email_domains()", "function business_invite_lookup(text)", "function university_for_email(text)"];

async function mgmt(method, path, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (r.ok) return text ? JSON.parse(text) : null;
    if (r.status < 500 || i >= 3) throw new Error(`${method} ${path.replace(REF, "<staging>")} -> ${r.status}: ${text.slice(0, 300)}`);
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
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
const visitor = createClient(URL_, ANON, opts);
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const val = async (query) => { const row = (await sql(query))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0, passes = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname <> '_anon_access_before_79' order by 1")).map((r) => r.relname);
  return Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
}
const applied = async (name) => Boolean(await val(`select count(*)::int from public._migrations where name = ${lit(name)}`));
async function apply() {
  await sql(`begin;\n${read(`supabase/migrations/${MIGRATION}`)}\n;\ninsert into public._migrations (name) values (${lit(MIGRATION)});\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(3000);
}
async function rollBack() {
  await sql(`begin;\n${read(ROLLBACK)}\n;\ndelete from public._migrations where name = ${lit(MIGRATION)};\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(3000);
}

/** Every privilege a role holds in `public` (tables, columns, sequences, functions; extension functions left out). */
async function privileges(role) {
  const r = lit(role);
  const rows = await sql(`
    select format('table %s %s', c.relname, p.priv) as p
    from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and c.relname <> '_anon_access_before_79' and has_table_privilege(${r}, c.oid, p.priv)
    union all
    select format('column %s.%s %s', c.relname, a.attname, p.priv)
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f') and c.relname <> '_anon_access_before_79' and has_column_privilege(${r}, c.oid, a.attnum, p.priv)
    union all
    select format('sequence %s %s', c.relname, p.priv)
    from pg_class c cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) p(priv)
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege(${r}, c.oid, p.priv)
    union all
    select format('function %s', regexp_replace(f.oid::regprocedure::text, '^public\\.', ''))
    from pg_proc f
    where f.pronamespace = 'public'::regnamespace and has_function_privilege(${r}, f.oid, 'execute')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = f.oid and d.deptype = 'e')`);
  return rows.map((x) => x.p).sort();
}
const diff = (a, b) => ({ lost: a.filter((x) => !b.includes(x)), gained: b.filter((x) => !a.includes(x)) });
const sameAs = (a, b, what) => {
  const d = diff(a, b);
  expect(d.lost.length === 0 && d.gained.length === 0, `${what}: lost ${d.lost.slice(0, 6).join(", ") || "nothing"}; gained ${d.gained.slice(0, 6).join(", ") || "nothing"}`);
};
const closedToAnon = (anon) => {
  const extra = anon.filter((p) => !ANON_ALLOWED.includes(p) && !/^column universities\.\S+ SELECT$/.test(p));
  expect(extra.length === 0, `anon can still: ${extra.slice(0, 10).join(", ")}${extra.length > 10 ? ` (+${extra.length - 10})` : ""}`);
  for (const a of ANON_ALLOWED) expect(anon.includes(a), `anon lost ${a}`);
};
/** The public key alone, straight at the REST API. */
const rest = (path, init = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

const run = Date.now().toString(36);
const accounts = [];
console.log(`Staging project ${project.name}: signed-in only (run ${run})${RESTORE ? ", left rolled back afterwards" : ""}`);
if (await applied(MIGRATION)) throw new Error(`${MIGRATION} is already on staging: roll it back first to rehearse it`);
const baseline = await counts();

await check("Auth: new accounts must confirm their email first, and there are no anonymous sign-ins", async () => {
  const auth = await mgmt("GET", `/v1/projects/${REF}/config/auth`);
  expect(auth.mailer_autoconfirm === false, `mailer_autoconfirm is ${auth.mailer_autoconfirm}`);
  expect(auth.external_anonymous_users_enabled !== true, "anonymous sign-ins are on");
});
await check("new tables and functions in public still go to signed-in students and the service role by default", async () => {
  const acl = await sql(`select d.defaclobjtype as t, d.defaclacl::text as acl from pg_default_acl d join pg_roles r on r.oid = d.defaclrole where r.rolname = 'postgres' and d.defaclnamespace = 'public'::regnamespace`);
  const of = (t) => acl.find((a) => a.t === t)?.acl ?? "";
  for (const t of ["r", "f"]) expect(/authenticated=/.test(of(t)) && /service_role=/.test(of(t)), `default ${t}: ${of(t) || "none"}`);
});

async function account(name, confirmed = true) {
  const email = `sio79-${run}-${name}@txstate.edu`;
  const password = `Sio-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: confirmed, user_metadata: { full_name: `${name[0].toUpperCase()}${name.slice(1)} Rehearsal` } });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  return { id: data.user.id, email, password };
}
const student = await account("student");
const waiting = await account("waiting", false);
const studentClient = createClient(URL_, ANON, opts);
{
  const s = await studentClient.auth.signInWithPassword({ email: student.email, password: student.password });
  if (s.error) throw new Error(s.error.message);
}
const txstate = await val("select id from public.universities where email_domain = 'txstate.edu'");
const post = await val(`insert into public.feed_posts (author_id, kind, body, audience, university_id) values (${lit(student.id)}, 'post', 'Rehearsal sunset ${run}', 'global', ${lit(txstate)}) returning id`);

const before = { anon: await privileges("anon"), authenticated: await privileges("authenticated"), service_role: await privileges("service_role") };
await check(`before 79: the public key alone reads the public post and its author's profile (anon holds ${before.anon.length} privileges)`, async () => {
  const p = await visitor.from("feed_posts").select("id").eq("id", post);
  expect(!p.error && p.data.length === 1, p.error?.message ?? "no post");
  const pr = await visitor.from("profiles").select("id, full_name").eq("id", student.id);
  expect(!pr.error && pr.data.length === 1, pr.error?.message ?? "no profile");
});

await check("79 applies on its own, in one transaction with its _migrations row", async () => {
  await apply();
  expect(await applied(MIGRATION), "no _migrations row");
});
await check("after 79 the signed-out role keeps only the universities list and the three sign-up calls; students and the service role keep everything", async () => {
  closedToAnon(await privileges("anon"));
  sameAs(before.authenticated, await privileges("authenticated"), "authenticated");
  sameAs(before.service_role, await privileges("service_role"), "service_role");
});
await check("REST, public key alone: posts, profiles, comments, listings, events, organizations, deals and businesses refused", async () => {
  const open = [];
  for (const t of ["feed_posts?select=id&limit=1", "profiles?select=id,full_name&limit=1", "post_comments?select=id&limit=1", "apartments?select=id&limit=1", "items?select=id&limit=1", "roommate_posts?select=id&limit=1", "events?select=id&limit=1", "organizations?select=id&limit=1", "deals?select=id&limit=1", "businesses?select=id&limit=1", "discover_post_ranks?select=*&limit=1", "follows?select=*&limit=1"]) {
    const r = await rest(t);
    if (r.status !== 401 && r.status !== 403) open.push(`${t.split("?")[0]} ${r.status}`);
  }
  expect(open.length === 0, `still answering: ${open.join(", ")}`);
});
await check("REST, public key alone: the feed, profile and counting functions refused", async () => {
  const open = [];
  for (const [fn, body] of [["discover_feed", { p_university_id: null, p_limit: 5, p_offset: 0 }], ["reels_feed", { p_university_id: null, p_limit: 5, p_offset: 0 }], ["follow_stats", { p_user_ids: [student.id] }], ["profile_stats", { p_user_id: student.id }], ["record_view", { p_target_type: "post", p_target_id: post, p_viewer_key: "visitor" }], ["is_suspended", { p_user: student.id }]]) {
    const r = await rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(body) });
    if (r.status !== 401 && r.status !== 403 && r.status !== 404) open.push(`${fn} ${r.status}`);
  }
  expect(open.length === 0, `still answering: ${open.join(", ")}`);
});
await check("GraphQL, public key alone: no posts", async () => {
  const r = await fetch(`${URL_}/graphql/v1`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" }, body: JSON.stringify({ query: "{ feed_postsCollection(first: 1) { edges { node { id } } } }" }) });
  const body = await r.json().catch(() => ({}));
  const rows = body?.data?.feed_postsCollection?.edges ?? [];
  expect(rows.length === 0, `GraphQL returned ${rows.length} post(s)`);
});
await check("the sign-up pages still read the campuses and the allowed domains with the public key", async () => {
  const u = await visitor.from("universities").select("id").eq("email_domain", "txstate.edu");
  expect(!u.error && u.data.length === 1, u.error?.message ?? "universities");
  const d = await visitor.rpc("allowed_email_domains");
  expect(!d.error && d.data.includes("txstate.edu"), d.error?.message ?? "allowed_email_domains");
  const e = await visitor.rpc("university_for_email", { p_email: "someone@txstate.edu" });
  expect(!e.error && e.data === txstate, e.error?.message ?? "university_for_email");
  const i = await visitor.rpc("business_invite_lookup", { p_token: `no-such-token-${run}` });
  expect(!i.error, i.error?.message ?? "business_invite_lookup");
});
await check("a signed-in student reads the post, profiles, the discover feed and follower counts, and posts", async () => {
  const p = await studentClient.from("feed_posts").select("id").eq("id", post);
  expect(!p.error && p.data.length === 1, p.error?.message ?? "post");
  const pr = await studentClient.from("profiles").select("id, full_name").eq("id", student.id);
  expect(!pr.error && pr.data.length === 1, pr.error?.message ?? "profile");
  const f = await studentClient.rpc("discover_feed", { p_university_id: null, p_limit: 5, p_offset: 0 });
  expect(!f.error, `discover_feed: ${f.error?.message}`);
  const s = await studentClient.rpc("follow_stats", { p_user_ids: [student.id] });
  expect(!s.error, `follow_stats: ${s.error?.message}`);
  const w = await studentClient.from("feed_posts").insert({ author_id: student.id, kind: "post", body: `Rehearsal second ${run}`, audience: "campus", university_id: txstate }).select("id").single();
  expect(!w.error, `posting: ${w.error?.message}`);
});
await check("an account whose email is not confirmed cannot sign in", async () => {
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email: waiting.email, password: waiting.password });
  expect(s.error && /not confirmed/i.test(s.error.message) && !s.data.session, s.error?.message ?? "signed in");
});
await check("the rollback gives the signed-out role exactly what it had, and the public key reads the post again", async () => {
  await rollBack();
  expect(!(await applied(MIGRATION)), "the _migrations row is still there");
  sameAs(before.anon, await privileges("anon"), "anon");
  sameAs(before.authenticated, await privileges("authenticated"), "authenticated");
  const p = await visitor.from("feed_posts").select("id").eq("id", post);
  expect(!p.error && p.data.length === 1, p.error?.message ?? "no post");
});
if (!RESTORE) {
  await check("79 applies again", async () => {
    await apply();
    closedToAnon(await privileges("anon"));
  });
}

await check("everything made is deleted; every table's row count is as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
  await sql(`delete from public.feed_posts where author_id in (${ours})`);
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
  await sleep(2000);
  const after = await counts();
  const expected = { ...baseline, _migrations: baseline._migrations + (RESTORE ? 0 : 1) };
  const drift = Object.entries(after).filter(([t, n]) => t !== "media_jobs" && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  expect(drift.length === 0, drift.join(", "));
});
console.log(`${failures ? "✗" : "✓"} signed-in only on staging: ${passes} passed, ${failures} failed; 79 ${RESTORE ? "rolled back" : "applied"} on staging`);
process.exit(failures ? 1 : 0);
