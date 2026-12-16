// Organization accounts and students' events (migration 82) on the staging project, through the real Supabase stack the
// apps use: Auth (the sign-up trigger reads the account's metadata), the REST API (the policies, the triggers, and the
// joins PostgREST makes by foreign key, which the offline suite cannot reach) and the apps' own shared code for every
// action. Never runs against production: it refuses production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/organization-accounts.mjs [--restore]
//
// Applies 82 when staging does not have it yet (the file, then its public._migrations row, as db:setup records them),
// on its own, as production will take it. Then three students of one campus, a staff admin with a second factor, and
// an organization signed up with an address outside every university (all made by the admin API, confirmed, no email
// sent). Everything made is deleted at the end and every table's row count compared with the start. With --restore,
// 82 is rolled back afterwards (its rollback file and the removal of its _migrations row).
//
// The change of address is confirmed with the codes Supabase Auth itself makes (the admin API hands them over instead
// of emailing them: staging's mailer sends two emails an hour, and these addresses have no mailbox), entered through
// the apps' own confirmEmailChange, on whatever "secure email change" setting the project has. Going back to an outside
// address is then asked of Auth itself, as the account and as the admin API: the database refuses both, and what Auth
// answers is printed (the apps never ask for it, so nobody has seen those words yet).
//
// Since 2026-12-16 a hand-over takes two people, and staff for an owner who cannot be reached. Those steps and the
// address rule were written without access to staging: this script has not been run since (docs/branches/
// organization-accounts.md).
import fs from "node:fs";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { enrolAuthenticator } from "./mfa.mjs";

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
if (REF === PRODUCTION) throw new Error("This test writes, deletes and may roll a migration back: it never runs against production.");

const ROOT = new URL("../../../", import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), "utf8");
const MIGRATION = "20261216000000_organization_accounts.sql";
const ROLLBACK = "supabase/rollbacks/20261216000000_organization_accounts.down.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { createEvent, getEvent, getOrganizationAccount, getOrganizationWithOwner, listEvents, listOwnerInvitations, listHandoverInvitations, listSavedEvents, respondToOrganizationHandover, respondToOrganizationOwnership, saveOrganizationAccount, setOrganizationAccountOwner, toggleEventSave, withdrawOrganizationHandover } = await S("queries/events.ts");
const { getProfile } = await S("queries/profiles.ts");
const { confirmEmailChange, requestEmailChange } = await S("queries/auth.ts");
const { CODE_REFUSED } = await S("auth.ts");
const { reportContent } = await S("queries/moderation.ts");
const { eventHost } = await S("events.ts");
const { eventFormSchema, organizationSignUpMetadata, organizationSignUpSchema } = await S("schemas/events.ts");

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
const rejects = async (p, pattern) => { try { await p; } catch (e) { expect(new RegExp(pattern, "i").test(String(e?.message ?? e)), `other error: ${e?.message ?? e}`); return; } throw new Error("it was allowed"); };
const rpc = async (c, fn, args) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(error.message); return data; };
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((r) => r.relname);
  return Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
}

const run = Date.now().toString(36);
const accounts = [];
console.log(`Staging project ${project.name} (${REF}): organization accounts and students' events (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

// --- 82 on staging, as production takes it ---------------------------------------------------------------------------------
const before = new Set((await sql("select name from public._migrations")).map((r) => r.name));
if (before.has(MIGRATION)) ok(`${MIGRATION} is already on staging`);
else {
  await check(`${MIGRATION} applies on its own, as the next migration, and is recorded`, async () => {
    const t0 = Date.now();
    await sql(`${read(`supabase/migrations/${MIGRATION}`)}\ninsert into public._migrations (name) values (${lit(MIGRATION)}) on conflict do nothing;`);
    console.log(`    applied in ${Date.now() - t0} ms`);
  });
}
await sql("notify pgrst, 'reload schema'");
await sleep(4000);
await check("the objects are there: the role, the organization's new columns, events.author_id, the account's four functions for signed-in people only", async () => {
  const o = (await sql(`select
    (select pg_get_constraintdef(oid) like '%organization%' from pg_constraint where conname = 'profiles_role_check') as role,
    (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'organizations' and column_name in ('account_id', 'owner_id', 'owner_status', 'contact_email', 'phone', 'address', 'hours', 'services')) as org_columns,
    (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'author_id') as author,
    (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname in ('organization_account_open', 'organization_account_save', 'organization_account_set_owner', 'organization_owner_respond') and has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')) as functions,
    (select count(*)::int from pg_policies where policyname in ('profiles_organization_scope', 'organizations_account_scope')) as scopes,
    (select count(*)::int from pg_trigger where tgname like '%\_block\_organization\_orbit') as orbit_triggers,
    (select has_function_privilege('authenticated', 'public.organization_handovers_mine()', 'execute') and not has_table_privilege('authenticated', 'public.organization_handovers', 'select')
        and has_function_privilege('authenticated', 'public.organization_handover_respond(uuid, boolean)', 'execute')
        and has_function_privilege('authenticated', 'public.events_console_handover(uuid, boolean, text)', 'execute')
        and not has_function_privilege('authenticated', 'public.organization_handover_settle(uuid)', 'execute')) as handovers,
    (select count(*)::int from pg_trigger where tgrelid = 'auth.users'::regclass and tgname in ('organization_email_guard', 'organization_email_change_guard')) as email_guards`))[0];
  expect(o.role && o.org_columns === 8 && o.author === 1 && o.functions === 4 && o.scopes === 2 && o.orbit_triggers === 6 && o.handovers === true, JSON.stringify(o));
  // Supabase's auth.users has the pending address's column, so both guards are expected on a real project.
  expect(o.email_guards === 2, `${o.email_guards} of the address rule's 2 triggers on auth.users`);
});
const baseline = await counts();

// --- People --------------------------------------------------------------------------------------------------------------------
async function account(name, { email, meta } = {}) {
  const address = email ?? `st-org-${run}-${name}@txstate.edu`;
  const password = `Og-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const full = `${name[0].toUpperCase()}${name.slice(1)} Rehearsal`;
  const { data, error } = await admin.auth.admin.createUser({ email: address, password, email_confirm: true, user_metadata: meta ?? { full_name: full } });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email: address, password });
  if (s.error) throw new Error(s.error.message);
  return { id: data.user.id, c, name: full, email: address };
}
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const ORG_NAME = `Rehearsal Robotics ${run}`;
// An address outside every university: what a club with only a mailbox of its own signs up with.
const ORG_EMAIL = `st-org-${run}@example.com`;
let ann, bob, cara, staff, org, annName;
await check("three students of one campus sign in; a staff admin passes the second factor", async () => {
  [ann, bob, cara, staff] = [await account("ann"), await account("bob"), await account("cara"), await account("staff")];
  await sql(`update public.profiles set university_id = ${lit(TX)}, created_at = now() - interval '3 days' where id in (${accounts.map(lit).join(", ")})`);
  await sql(`insert into public.staff (user_id, role) values (${lit(staff.id)}, 'admin')`);
  await enrolAuthenticator(staff.c);
  annName = await val(`select username from public.profiles where id = ${lit(ann.id)}`);
  expect(annName, "Ann has no username");
});

// --- Sign-up ---------------------------------------------------------------------------------------------------------------------
await check("a student still cannot sign up with an address outside the universities", async () => {
  const { data, error } = await admin.auth.admin.createUser({ email: `st-org-${run}-nobody@example.com`, password: `Og-${run}-refused!`, email_confirm: true, user_metadata: { full_name: "Nobody" } });
  if (data?.user) accounts.push(data.user.id);
  expect(error, "the sign-up was taken");
});
await check("an organization signs up with any address: an organization account on the campus it named, its details kept, its owner noted", async () => {
  const input = organizationSignUpSchema.parse({ name: ORG_NAME, kind: "club", universityId: TX, email: ORG_EMAIL, password: "not-used-here", owner: `@${annName}`, website: "https://robotics.example.org", phone: "512 555 0100", address: "LBJ Student Center 3-1", description: "We build robots.", services: "Workshops\nTutoring" });
  org = await account("org", { email: ORG_EMAIL, meta: organizationSignUpMetadata(input) });
  const p = (await sql(`select role, university_id, full_name from public.profiles where id = ${lit(org.id)}`))[0];
  expect(p.role === "organization" && p.university_id === TX && p.full_name === ORG_NAME, JSON.stringify(p));
  const o = (await sql(`select name, kind, verified, owner_id, owner_status, owner_invited_at, services, phone from public.organizations where account_id = ${lit(org.id)}`))[0];
  expect(o && o.kind === "club" && o.verified === false && o.owner_id === ann.id && o.owner_status === "invited" && o.owner_invited_at === null && o.services.length === 2 && o.phone === "512 555 0100", JSON.stringify(o));
});

// --- Closed until the owner accepts and staff approve ---------------------------------------------------------------------------
let orgId;
await check("its first sign-in reads its state through the app's query, and tells the owner once", async () => {
  const state = await getOrganizationAccount(org.c);
  expect(state && state.open === false && state.organization?.name === ORG_NAME && state.owner?.id === ann.id, JSON.stringify(state));
  orgId = state.organization.id;
  await getOrganizationAccount(org.c);
  expect((await val(`select count(*)::int from public.notifications where user_id = ${lit(ann.id)} and data ->> 'event' = 'organization_owner_invite'`)) === 1, "not told exactly once");
  expect((await listOwnerInvitations(ann.c, ann.id)).some((o) => o.id === orgId), "Ann's invitation is not listed");
});
await check("closed, it reads nothing of the student side; its profile and its organization show to itself and its owner, not to another student", async () => {
  await sql(`insert into public.feed_posts (author_id, kind, body) values (${lit(bob.id)}, 'post', 'Rehearsal ${run}')`);
  const posts = await org.c.from("feed_posts").select("id").eq("author_id", bob.id);
  expect(!posts.error && posts.data.length === 0, `it read posts: ${posts.error?.message ?? posts.data.length}`);
  expect((await getProfile(bob.c, org.id)) === null, "another student reads its profile");
  expect((await getOrganizationWithOwner(bob.c, { id: orgId })) === null, "another student reads its organization");
  expect((await getProfile(ann.c, org.id))?.id === org.id, "its owner cannot read its profile");
  expect((await getOrganizationWithOwner(ann.c, { id: orgId }))?.id === orgId, "its owner cannot read its organization");
  await rejects(createEvent(org.c, eventFormSchema.parse({ title: `Too early ${run}`, startsAt: new Date(Date.now() + 864e5).toISOString(), category: "tech", allDay: "" })), "row-level security|opens once");
});
await check("it corrects its details, and names the same owner again without a second invitation", async () => {
  await saveOrganizationAccount(org.c, { description: "We build robots, weekly.", contactEmail: "robots@example.org", services: ["Workshops"] });
  const o = (await sql(`select description, contact_email, services from public.organizations where id = ${lit(orgId)}`))[0];
  expect(o.description === "We build robots, weekly." && o.contact_email === "robots@example.org" && o.services.length === 1, JSON.stringify(o));
  expect((await val(`select bio from public.profiles where id = ${lit(org.id)}`)) === "We build robots, weekly.", "its profile's about did not follow");
  const again = await setOrganizationAccountOwner(org.c, annName);
  expect(again.owner_status === "invited", JSON.stringify(again));
  await rejects(setOrganizationAccountOwner(org.c, `nobody-${run}`), "No verified student or staff");
});
await check("staff cannot verify it before the owner accepted", async () => {
  await rejects(rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_verified: true }), "has not accepted");
});
await check("the owner accepts; staff verify; the account is open and everyone signed in sees it", async () => {
  expect((await respondToOrganizationOwnership(ann.c, orgId, true)) === "accepted", "not accepted");
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_verified: true, p_note: `Rehearsal ${run}` });
  expect((await getOrganizationAccount(org.c)).open === true, "still closed");
  const p = await getProfile(bob.c, org.id);
  expect(p?.role === "organization" && p.full_name === ORG_NAME, JSON.stringify(p));
});

// --- The joins the apps make ------------------------------------------------------------------------------------------------------
await check("the organization with its owner, by its id and by its account (the profile's panel)", async () => {
  for (const by of [{ id: orgId }, { accountId: org.id }]) {
    const o = await getOrganizationWithOwner(bob.c, by);
    expect(o?.id === orgId && o.owner?.id === ann.id && o.owner.username === annName && o.owner_status === "accepted", JSON.stringify(o));
  }
});
await check("a profile's university is still read in one join (no second path between the tables)", async () => {
  const p = await getProfile(cara.c, bob.id);
  expect(p?.university?.id === TX, JSON.stringify(p?.university ?? null));
});

// --- Events ----------------------------------------------------------------------------------------------------------------------
const ev = {};
const form = (title) => eventFormSchema.parse({ title, startsAt: new Date(Date.now() + 2 * 864e5).toISOString(), category: "tech", allDay: "", location: "Rehearsal hall" });
await check("the organization's event is official: its organization, and who runs its account", async () => {
  const e = await createEvent(org.c, form(`Robot night ${run}`));
  ev.org = e.id;
  expect(e.source === "organization" && e.status === "scheduled" && e.author_id === null && e.organization?.id === orgId && e.organization.owner?.id === ann.id, JSON.stringify(e));
  const host = eventHost(await getEvent(cara.c, e.id));
  expect(host.kind === "organization" && host.name === ORG_NAME && host.verified && host.runBy?.username === annName && host.path === `/profile/${org.id}`, JSON.stringify(host));
});
await check("a student's event is their own: unofficial, visible at once, with their account", async () => {
  const e = await createEvent(bob.c, form(`Board games ${run}`));
  ev.bob = e.id;
  expect(e.source === "student" && e.status === "scheduled" && e.author_id === bob.id && e.organization === null && e.author?.id === bob.id, JSON.stringify(e));
  const host = eventHost(await getEvent(cara.c, e.id));
  expect(host.kind === "student" && host.person.id === bob.id && host.path === `/profile/${bob.id}`, JSON.stringify(host));
});
await check("Official lists the organization's event and not the student's; Unofficial the other way", async () => {
  const official = await listEvents(cara.c, { universityId: TX, official: true, q: run });
  const unofficial = await listEvents(cara.c, { universityId: TX, official: false, q: run });
  expect(official.some((e) => e.id === ev.org) && !official.some((e) => e.id === ev.bob), `official: ${official.map((e) => e.title)}`);
  expect(unofficial.some((e) => e.id === ev.bob) && !unofficial.some((e) => e.id === ev.org), `unofficial: ${unofficial.map((e) => e.title)}`);
});
await check("a saved event still comes with who posted it (the join inside a join)", async () => {
  await toggleEventSave(cara.c, cara.id, ev.bob);
  const saved = await listSavedEvents(cara.c, cara.id);
  expect(saved.some((e) => e.id === ev.bob && e.author?.id === bob.id), JSON.stringify(saved.map((e) => [e.id, e.author?.id])));
});
await check("a student cannot post for the organization, nor turn their event into its", async () => {
  await rejects(createEvent(bob.c, { ...form(`Fake robot night ${run}`), organizationId: orgId }), "row-level security");
  await bob.c.from("events").update({ organization_id: orgId, source: "organization" }).eq("id", ev.bob);
  const e = (await sql(`select source, organization_id, author_id from public.events where id = ${lit(ev.bob)}`))[0];
  expect(e.source === "student" && e.organization_id === null && e.author_id === bob.id, JSON.stringify(e));
});
const reports = [];
await check("an event is reported like a post", async () => {
  await reportContent(cara.c, cara.id, { targetType: "event", targetId: ev.bob, reason: "spam" });
  reports.push(...(await sql(`select id from public.reports where reporter_id = ${lit(cara.id)} and target_type = 'event'`)).map((r) => r.id));
  expect(reports.length === 1, `reports: ${reports.length}`);
});

// --- What an open organization account is kept out of -------------------------------------------------------------------------------
let chat = null;
await check("no listings, no classes, and it starts no conversation; a student writes first and it answers", async () => {
  const item = await org.c.from("items").insert({ seller_id: org.id, title: "A robot", price: 5, category: "electronics" });
  expect(/do not use listings/i.test(item.error?.message ?? ""), `an item: ${item.error?.message ?? "allowed"}`);
  const klass = await org.c.from("profile_classes").insert({ user_id: org.id, term: "Fall 2026", code: "CS 1428", title: "x" });
  expect(/do not use listings/i.test(klass.error?.message ?? ""), `a class: ${klass.error?.message ?? "allowed"}`);
  await rejects(rpc(org.c, "get_or_create_direct_conversation", { p_other_user_id: bob.id }), "reply to people who message them first");
  chat = await rpc(bob.c, "get_or_create_direct_conversation", { p_other_user_id: org.id });
  const first = await bob.c.from("messages").insert({ conversation_id: chat, sender_id: bob.id, content: "When do you meet?" });
  expect(!first.error, first.error?.message);
  const answer = await org.c.from("messages").insert({ conversation_id: chat, sender_id: org.id, content: "Thursdays at 6." });
  expect(!answer.error, answer.error?.message);
});

// --- Orbit by address ----------------------------------------------------------------------------------------------------------------
const NEW_EMAIL = `st-org-${run}-club@txstate.edu`;
const bobPost = await val(`select id from public.feed_posts where author_id = ${lit(bob.id)} order by created_at desc limit 1`);
const orbitRefused = (error) => /reads Orbit and posts events/i.test(error?.message ?? "");
await check("registered outside the university it reads Orbit and writes nothing there; an event it still likes", async () => {
  const state = await getOrganizationAccount(org.c);
  expect(state.open === true && state.orbit === false && state.email === ORG_EMAIL, JSON.stringify({ open: state.open, orbit: state.orbit, email: state.email }));
  const read = await org.c.from("feed_posts").select("id").eq("id", bobPost);
  expect(!read.error && read.data.length === 1, `it cannot read a post: ${read.error?.message ?? read.data.length}`);
  const post = await org.c.from("feed_posts").insert({ author_id: org.id, kind: "post", body: `Join us ${run}` });
  expect(orbitRefused(post.error), `a post: ${post.error?.message ?? "allowed"}`);
  const like = await org.c.from("post_likes").insert({ target_type: "post", target_id: bobPost, user_id: org.id });
  expect(orbitRefused(like.error), `a like: ${like.error?.message ?? "allowed"}`);
  const comment = await org.c.from("post_comments").insert({ user_id: org.id, target_type: "post", target_id: bobPost, body: "Come by" });
  expect(orbitRefused(comment.error), `a comment: ${comment.error?.message ?? "allowed"}`);
  const onEvent = await org.c.from("post_likes").insert({ target_type: "event", target_id: ev.bob, user_id: org.id });
  expect(!onEvent.error, `a like on an event: ${onEvent.error?.message}`);
});
await check("its address changes to its campus's only once the codes are entered; then it posts and likes on Orbit", async () => {
  const secure = (await mgmt("GET", `/v1/projects/${REF}/config/auth`)).mailer_secure_email_change_enabled === true;
  const codes = {};
  // The new address's code first, then (where the project asks both sides) the current one's: each call keeps the other's.
  for (const type of secure ? ["email_change_new", "email_change_current"] : ["email_change_new"]) {
    const { data, error } = await admin.auth.admin.generateLink({ type, email: ORG_EMAIL, newEmail: NEW_EMAIL });
    if (error) throw new Error(`${type}: ${error.message}`);
    codes[type] = data.properties.email_otp;
  }
  console.log(`    secure email change is ${secure ? "on: both addresses confirm" : "off: the new address confirms"}; codes of ${codes.email_change_new.length} digits`);
  let refused = "";
  try { await confirmEmailChange(org.c, NEW_EMAIL, "0".repeat(codes.email_change_new.length)); } catch (e) { refused = e.message; }
  expect(refused === CODE_REFUSED, `a wrong code: ${refused || "taken"}`);
  expect((await getOrganizationAccount(org.c)).orbit === false, "it posts before any code was entered");
  let step = await confirmEmailChange(org.c, NEW_EMAIL, codes.email_change_new);
  if (secure) {
    expect(step.email === ORG_EMAIL && step.pending === NEW_EMAIL, `after the new address's code: ${JSON.stringify(step)}`);
    expect((await getOrganizationAccount(org.c)).orbit === false, "it posts with only one side confirmed");
    step = await confirmEmailChange(org.c, ORG_EMAIL, codes.email_change_current);
  }
  expect(step.email === NEW_EMAIL && step.pending === null, `after every code: ${JSON.stringify(step)}`);
  const state = await getOrganizationAccount(org.c);
  expect(state.orbit === true && state.email === NEW_EMAIL && state.open === true, JSON.stringify({ orbit: state.orbit, email: state.email, open: state.open }));
  const post = await org.c.from("feed_posts").insert({ author_id: org.id, kind: "post", body: `Join us ${run}` }).select("id").single();
  expect(!post.error, `its post: ${post.error?.message}`);
  const like = await org.c.from("post_likes").insert({ target_type: "post", target_id: bobPost, user_id: org.id });
  expect(!like.error, `its like: ${like.error?.message}`);
  const seen = await cara.c.from("feed_posts").select("id").eq("id", post.data.id);
  expect(!seen.error && seen.data.length === 1, "a student does not see its post");
});

// --- A university address is kept ----------------------------------------------------------------------------------------------------
await check("its university address does not go back to an outside one: Auth is refused as the account and as the admin API, and no change is left pending", async () => {
  let said = "";
  try { await requestEmailChange(org.c, ORG_EMAIL); } catch (e) { said = e.message; }
  console.log(`    Auth's answer to the account: ${said || "(none: the change was taken)"}`);
  expect(said !== "", "the account asked for an outside address and Auth took the request");
  const byAdmin = await admin.auth.admin.updateUserById(org.id, { email: ORG_EMAIL, email_confirm: true });
  console.log(`    Auth's answer to the admin API: ${byAdmin.error?.message ?? "(none: the change was taken)"}`);
  expect(byAdmin.error, "the admin API moved it to an outside address");
  const u = (await sql(`select email::text, coalesce(email_change, '') as pending from auth.users where id = ${lit(org.id)}`))[0];
  expect(u.email === NEW_EMAIL && u.pending === "", JSON.stringify(u));
  expect((await getOrganizationAccount(org.c)).orbit === true, "it stopped posting");
});

// --- Handing the account over: two people agree --------------------------------------------------------------------------------------
const hourPassed = () => sql(`update public.organizations set owner_invited_at = now() - interval '2 hours' where id = ${lit(orgId)}`);
const ownerSeen = async () => (await getOrganizationWithOwner(cara.c, { id: orgId })).owner?.id;
await check("it asks another student to take the account over: the owner stays, its two people read it, one answer changes nothing, and it can be taken back", async () => {
  const bobName = await val(`select username from public.profiles where id = ${lit(bob.id)}`);
  await hourPassed();
  const asked = await setOrganizationAccountOwner(org.c, bobName);
  expect(asked.owner_id === ann.id && asked.owner_status === "accepted" && asked.next_owner_id === bob.id, JSON.stringify(asked));
  const next = (await getOrganizationAccount(org.c)).next_owner;
  expect(next?.id === bob.id && next.accepted === false && next.released === false, `the account reads ${JSON.stringify(next)}`);
  const forBob = (await listHandoverInvitations(bob.c)).find((h) => h.id === orgId);
  const forAnn = (await listHandoverInvitations(ann.c)).find((h) => h.id === orgId);
  expect(forBob?.side === "incoming" && forAnn?.side === "current" && forAnn.next_owner?.id === bob.id && (await listHandoverInvitations(cara.c)).length === 0, "who reads the request");
  const table = await bob.c.from("organization_handovers").select("organization_id");
  expect(table.error, "the table answers the API");
  expect((await respondToOrganizationHandover(bob.c, orgId, true)) === "waiting_current", "the person asked could not accept");
  expect((await ownerSeen()) === ann.id, "the owner changed on one answer");
  // Whoever holds the organization's login agrees for neither side, and the owner's invitation is no way around it.
  await rejects(respondToOrganizationHandover(org.c, orgId, true), "not available");
  await rejects(respondToOrganizationHandover(cara.c, orgId, true), "not available");
  await rejects(respondToOrganizationOwnership(bob.c, orgId, true), "not available");
  await rejects(rpc(bob.c, "events_console_handover", { p_org: orgId, p_approve: true }), ".");
  expect((await ownerSeen()) === ann.id, "someone other than the owner or staff handed it over");
  await withdrawOrganizationHandover(org.c);
  expect((await listHandoverInvitations(bob.c)).length === 0 && (await listHandoverInvitations(ann.c)).length === 0, "still asked after it was taken back");
  await rejects(respondToOrganizationHandover(bob.c, orgId, true), "not available");
});
await check("the owner in place and the person asked both agree: the new owner is on its page and its event at once, and it stays verified", async () => {
  const bobName = await val(`select username from public.profiles where id = ${lit(bob.id)}`);
  await hourPassed();
  await setOrganizationAccountOwner(org.c, bobName);
  expect((await respondToOrganizationHandover(ann.c, orgId, true)) === "waiting_incoming", "the owner could not agree");
  expect((await ownerSeen()) === ann.id, "the owner changed on the owner's answer alone");
  expect((await respondToOrganizationHandover(bob.c, orgId, true)) === "handed_over", "not handed over once both agreed");
  const o = await getOrganizationWithOwner(cara.c, { id: orgId });
  expect(o.owner?.id === bob.id && o.verified === true && o.owner_status === "accepted", JSON.stringify({ owner: o.owner?.id, verified: o.verified }));
  expect(eventHost(await getEvent(cara.c, ev.org)).runBy?.id === bob.id, "its event still names the owner before");
  expect((await getOrganizationAccount(org.c)).open === true, "the account closed");
});
await check("staff agree in place of an owner who cannot be reached: the account goes back once the person asked accepts", async () => {
  await hourPassed();
  await setOrganizationAccountOwner(org.c, annName);
  const listed = await rpc(staff.c, "events_console_organizations", { p_filter: { handover: true } });
  expect(listed.some((x) => x.id === orgId && x.handover_accepted === false && x.handover_released === false), "staff do not see the hand-over waiting");
  const first = await rpc(staff.c, "events_console_handover", { p_org: orgId, p_approve: true, p_note: `Rehearsal ${run}` });
  expect(first.status === "waiting_incoming" && (await ownerSeen()) === bob.id, JSON.stringify(first));
  expect((await respondToOrganizationHandover(ann.c, orgId, true)) === "handed_over", "not handed over once the person asked accepted");
  expect((await ownerSeen()) === ann.id, "Ann is not the owner again");
});

// --- The owner steps down ------------------------------------------------------------------------------------------------------------
await check("the owner steps down: the organization is unverified, its event waits, its account is closed and hidden again", async () => {
  expect((await respondToOrganizationOwnership(ann.c, orgId, false)) === "declined", "not declined");
  const o = (await sql(`select verified, owner_status from public.organizations where id = ${lit(orgId)}`))[0];
  expect(o.verified === false && o.owner_status === "declined", JSON.stringify(o));
  expect((await val(`select status from public.events where id = ${lit(ev.org)}`)) === "pending", "its event stayed public");
  expect((await getOrganizationAccount(org.c)).open === false, "still open");
  expect((await getProfile(cara.c, org.id)) === null, "its profile still shows");
  expect((await getEvent(cara.c, ev.org)) === null, "its event still shows");
});

// --- Cleanup -----------------------------------------------------------------------------------------------------------------
await check("everything made is deleted; every table's row count is as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
  const events = [ev.org, ev.bob].filter(Boolean).map(lit).join(", ") || "null";
  if (reports.length) await sql(`delete from public.reports where id in (${reports.map(lit).join(", ")})`);
  if (await val("select to_regclass('public.report_auto_hides') is not null")) await sql(`delete from public.report_auto_hides where entity_id in (${events})`).catch(() => undefined);
  if (await val("select to_regclass('public.mod_queue') is not null")) await sql(`delete from public.mod_queue where entity_id in (${events})`);
  if (await val("select to_regclass('public.moderation_events') is not null")) await sql(`delete from public.moderation_events where entity_id in (${events})`);
  if (chat) await sql(`delete from public.conversations where id = ${lit(chat)}`);
  await sql(`delete from public.events where id in (${events}) or author_id in (${ours})`);
  await sql(`delete from public.post_likes where user_id in (${ours})`);
  await sql(`delete from public.feed_posts where author_id in (${ours})`);
  if (orgId) await sql(`delete from public.organizations where id = ${lit(orgId)}`);
  await sql(`delete from public.staff where user_id in (${ours})`);
  if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  // The audit logs are append-only: this run's rows stay, and are counted so the comparison allows for them.
  const targets = [orgId, ev.org, ev.bob].filter(Boolean).map(lit).join(", ") || "null";
  const kept = {};
  for (const log of ["staff_audit_log", "audit_log"]) {
    if (await val(`select to_regclass('public.${log}') is not null`)) kept[log] = await val(`select count(*)::int from public.${log} where actor_id in (${ours}) or target_id in (${ours}) or target_id in (${targets})`);
  }
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
  await sleep(2000);
  const after = await counts();
  const expected = { ...baseline };
  for (const [log, n] of Object.entries(kept)) expected[log] = baseline[log] + n;
  // Two tables grow on their own on staging: the media queue, and the day's activity counts pg_cron adds every 15 minutes.
  const growsAlone = ["media_jobs", "platform_activity_daily"];
  const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  console.log(`    ${Object.values(kept).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
  expect(drift.length === 0, drift.join(", "));
});
if (RESTORE) {
  await check("82 rolled back: its rollback file and its _migrations row removed", async () => {
    await sql(`begin;\n${read(ROLLBACK)}\n;\ndelete from public._migrations where name = ${lit(MIGRATION)};\ncommit;`);
    await sql("notify pgrst, 'reload schema'");
    expect((await val("select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'author_id'")) === 0, "events.author_id is still there");
  });
}
console.log(`${failures ? "✗" : "✓"} organization accounts and students' events on staging: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
