// Organization accounts and students' events (migration 82) on the staging project, through the real Supabase stack the
// apps use: Auth (the sign-up trigger reads the account's metadata), the REST API (the policies, the triggers, and the
// joins PostgREST makes by foreign key, which the offline suite cannot reach) and the apps' own shared code for every
// action. Never runs against production: it refuses production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/organization-accounts.mjs [--restore]
//
// Applies 82 when staging does not have it yet (the file, then its public._migrations row, as db:setup records them),
// on its own, as production will take it. Production already has 83 (Buzz for students only), which is later in the
// file order: apply 83 on staging first to rehearse that order, and this script then also checks that the organization
// account is refused Buzz (roll 83 back afterwards if staging did not have it). Then three students of one campus, a
// staff admin with a second factor, and an organization signed up with an address outside every university (all made
// by the admin API, confirmed, no email sent). Everything made is deleted at the end and every table's row count
// compared with the start. With --restore, 82 is rolled back afterwards (its rollback file and the removal of its
// _migrations row).
//
// The change of address is confirmed with the codes Supabase Auth itself makes (the admin API hands them over instead
// of emailing them: staging's mailer sends two emails an hour, and these addresses have no mailbox), entered through
// the apps' own confirmEmailChange, on whatever "secure email change" setting the project has. Going back to an outside
// address is then asked four ways: of Auth as the account (its answer is printed: Auth handles the emails before it
// writes the pending address, so the mailer answers first; that one request makes Auth send an email to a made-up
// address, so it is sent only while the project's mail is caught by a sandbox, scripts/mail-sandbox.mjs, and is
// otherwise reported as skipped, never as passed), of the admin API as a pending change and as a
// direct one (no email: the database refuses both, behind Auth's own 500s), and of the database itself, which answers
// with the rule's sentence for each column. A change to another address at the same university is still taken.
//
// What the organization posted on Orbit is read through the apps' own feed and comment queries while it is open, and
// again once its owner stepped down: it closes with the profile, and no row comes back without its author. Closed, it
// takes nothing new either: a student's like, comment, reply, vote, save, report, follow, Story like and card in a
// chat are each sent through the apps' own calls and refused, while a student's own post takes them as before.
// Each refusal is also checked for the mark the apps read to say "no longer available" and take the post off the screen
// (the write rule's hint; Trust & Safety's code for a report; "gone" for a card), never for its sentence.
//
// The closing is announced over Realtime, which only a real project has: students join the announcements' private
// topic (one as the apps do, through the shared watcher and a record of its own; one by hand on a second socket), the
// open organization too; staff, a signed-out client and the closed organization are refused, in the way the apps take
// as final. A closing and an opening are each heard once, with the account, its owner and whether it is open; a
// change that closes nothing is not announced; and an announcement forged by a student (on the topic's socket,
// through Realtime's REST endpoint, on a public channel of the same name) reaches no listener.
//
// A hand-over takes two people: the person asked and the owner in place, or staff for an owner who cannot be reached.
// That is migration 82's rule, which this rehearses on a database from 82 to 88. Migration 89 replaced it with a change
// of owner in three confirmations: where staging has 89, the three hand-over checks are reported as skipped (the
// request's own hour is still checked), and the change of owner is 89's to rehearse.
import fs from "node:fs";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { enrolAuthenticator } from "./mfa.mjs";
import { mailSandbox, mailTurn } from "../../../scripts/mail-sandbox.mjs";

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
// Buzz is students' own (migration 83): later in the file order, live on production before 82.
const BUZZ = "20261217000000_buzz_students.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { createEvent, getEvent, getOrganizationAccount, getOrganizationWithOwner, listEvents, listForYouEvents, listOwnerInvitations, listHandoverInvitations, listSavedEvents, respondToOrganizationOwnership, saveOrganizationAccount, setOrganizationAccountOwner, toggleEventSave, withdrawOrganizationHandover } = await S("queries/events.ts");
const { getProfile } = await S("queries/profiles.ts");
const { getFeedPost, listFeedPosts, listReels } = await S("queries/feed.ts");
const { addComment, getPostPreviewsMany, likePost, listComments, unlikePost, voteComment } = await S("queries/engagement.ts");
const { toggleSaved } = await S("queries/saved.ts");
const { followUser } = await S("queries/follows.ts");
const { likeStory, listStories, markStorySeen, sendStoryReply } = await S("queries/stories.ts");
const { getOrCreateDirectConversation, sendMessage } = await S("queries/messages.ts");
const { recordView } = await S("queries/stats.ts");
const { confirmEmailChange } = await S("queries/auth.ts");
const { CODE_REFUSED, authErrorMessage } = await S("auth.ts");
const { reportContent } = await S("queries/moderation.ts");
const { createAvailabilityStore, isClosedAccountRefusal, isContentUnavailable } = await S("content-availability.ts");
const { watchOrganizationVisibility, ORGANIZATION_VISIBILITY_EVENT, ORGANIZATION_VISIBILITY_TOPIC } = await S("queries/organization-visibility.ts");
const { refusedJoin } = await S("queries/presence.ts");
const { shareFailureOf } = await S("share.ts");
const { eventHost, startOfDay } = await S("events.ts");
const { eventFormSchema, organizationSignUpMetadata, organizationSignUpSchema } = await S("schemas/events.ts");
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

let failures = 0, passes = 0, skips = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 500)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
const rejects = async (p, pattern) => { try { await p; } catch (e) { expect(new RegExp(pattern, "i").test(String(e?.message ?? e)), `other error: ${e?.message ?? e}`); return; } throw new Error("it was allowed"); };
const rpc = async (c, fn, args) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(error.message); return data; };
/** Migration 82's answer to a hand-over, asked of the database itself: the apps no longer call it since migration 89. */
const respondToOrganizationHandover = async (c, organizationId, accept) => (await rpc(c, "organization_handover_respond", { p_org: organizationId, p_accept: accept })).status;
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((r) => r.relname);
  return Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
}

const run = Date.now().toString(36);
const accounts = [];
console.log(`Staging project ${project.name} (${REF}): organization accounts and students' events (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);
const mail = await mailSandbox({ ref: REF, token: TOKEN });
console.log(`  mail: ${mail.ok ? mail.why : `the step that sends an email is skipped: ${mail.why}`}`);

// --- 82 on staging, as production takes it ---------------------------------------------------------------------------------
const before = new Set((await sql("select name from public._migrations")).map((r) => r.name));
// Production took 83 first (2026-12-16), so 82 lands on top of it there: apply 83 on staging beforehand to rehearse that order.
const withBuzzRule = before.has(BUZZ);
console.log(`  ${BUZZ} is ${withBuzzRule ? "on staging already: 82 goes on top of it, as on production" : "not on staging: Buzz's rule for organization accounts is not checked in this run"}`);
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
        and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.organization_handover_settle(uuid)'), 'execute'), true)) as handovers,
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
await check("from now on, through the API: an all-day event posted for today without an end is listed, and For you's pool holds the student's and the organization's events once each", async () => {
  // What the app's form sends for "All day", today: the day's own midnight and no end. Until 2026-12-17 the lists asked
  // only for events starting or ending later, and never showed it (supabase/tests/events-listing.test.mjs, offline).
  const midnight = new Date(startOfDay(Date.now(), "America/Chicago")).toISOString();
  const e = await createEvent(bob.c, eventFormSchema.parse({ title: `Bobcat day ${run}`, startsAt: midnight, category: "social", allDay: "on" }));
  expect(e.all_day === true && e.ends_at === null && Date.parse(e.starts_at) <= Date.now(), JSON.stringify(e));
  const from = new Date().toISOString();
  const unofficial = await listEvents(cara.c, { universityId: TX, official: false, from, q: run });
  expect(unofficial.some((x) => x.id === e.id) && unofficial.some((x) => x.id === ev.bob), `unofficial: ${unofficial.map((x) => x.title)}`);
  const pool = await listForYouEvents(cara.c, { universityId: TX, from, q: run });
  for (const id of [ev.org, ev.bob, e.id]) expect(pool.filter((x) => x.id === id).length === 1, `For you: ${pool.map((x) => x.title)}`);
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
const orbit = {};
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
  const comment = await org.c.from("post_comments").insert({ user_id: org.id, target_type: "post", target_id: bobPost, body: `Come by ${run}` }).select("id").single();
  expect(!comment.error, `its comment: ${comment.error?.message}`);
  const seen = await cara.c.from("feed_posts").select("id").eq("id", post.data.id);
  expect(!seen.error && seen.data.length === 1, "a student does not see its post");
  orbit.post = post.data.id;
  orbit.comment = comment.data.id;
});

// What the organization posted, as the apps read it: the feed's own queries (a post is asked for with its author, as a
// condition), the comments under a student's post, the faces under it, and a Story (written here as the database's
// owner: its photo would have to be an upload, which is not this rule's).
const orbitAs = async (c) => {
  const byAuthor = await listFeedPosts(c, { authorId: org.id });
  const one = await getFeedPost(c, orbit.post);
  const comments = await listComments(c, "post", bobPost);
  const previews = await getPostPreviewsMany(c, "post", [bobPost]);
  // The same post asked for without the condition on its author: what the database itself hands over.
  const bare = await c.from("feed_posts").select("id, author:profiles!feed_posts_author_id_fkey(id)").eq("id", orbit.post);
  if (bare.error) throw new Error(bare.error.message);
  const story = await c.from("stories").select("id").eq("id", orbit.story);
  if (story.error) throw new Error(story.error.message);
  const home = await listFeedPosts(c, {});
  // The Reels feed is a function, and the Story tray a select with the author embedded: the apps' own reads of each.
  const reels = await listReels(c, { limit: 50 });
  const me = (await c.auth.getUser()).data.user?.id ?? null;
  const tray = await listStories(c, me);
  return {
    listed: byAuthor.data.length, counted: byAuthor.count, byId: one ? 1 : 0, rows: bare.data.length,
    comment: comments.filter((x) => x.id === orbit.comment).length,
    face: previews[bobPost].likers.filter((x) => x.id === org.id).length,
    story: story.data.length,
    reel: reels.filter((r) => r.sourceId === orbit.reel).length,
    tray: tray.filter((x) => x.id === orbit.story).length,
    // Never a row with nobody on it, whoever reads.
    authorless: [...byAuthor.data, ...home.data, ...comments, ...(one ? [one] : [])].filter((x) => !x.author).length + bare.data.filter((x) => !x.author).length,
    inHome: home.data.filter((x) => x.author_id === org.id).length,
  };
};
// Its Reel stands beside its post: two rows by the author, one of them the post asked for by its id.
// Its Reel is not among the posts listed by author (that list is of posts); it is read in the Reels feed.
const ALL = { listed: 1, counted: 1, byId: 1, rows: 1, comment: 1, face: 1, story: 1, reel: 1, tray: 1, authorless: 0 };
const NONE = { listed: 0, counted: 0, byId: 0, rows: 0, comment: 0, face: 0, story: 0, reel: 0, tray: 0, authorless: 0 };
const same = (got, want) => Object.keys(want).every((k) => got[k] === want[k]);
await check("what it posted is read by students through the apps' own queries: its post in the feed and by its id, its comment and its face under a student's post, its Story; the following feed still answers", async () => {
  orbit.story = (await sql(`insert into public.stories (author_id, kind, image_url) values (${lit(org.id)}, 'photo', 'https://x.example/rehearsal-${run}.jpg') returning id`))[0].id;
  // A Reel, written by the account itself: one video, in the shape the upload flow stores.
  const reel = await org.c.from("feed_posts").insert({ author_id: org.id, kind: "reel", body: `Demo ${run}`, videos: [{ media_id: "11111111-1111-1111-1111-111111111111", playback_id: `pb${run}`, poster_url: null, width: 720, height: 1280, duration_seconds: 12 }] }).select("id").single();
  expect(!reel.error, `its Reel: ${reel.error?.message}`);
  orbit.reel = reel.data.id;
  await sql(`update public.profiles set liked_visibility = 'public' where id = ${lit(org.id)}`);
  const got = await orbitAs(cara.c);
  expect(same(got, ALL) && got.inHome >= 1, JSON.stringify(got));
  // The feed of the people one follows goes through a function: the condition on the author must hold there too.
  const following = await listFeedPosts(cara.c, { following: true });
  expect(Array.isArray(following.data) && following.data.every((x) => x.author), "the following feed");
});

await check("staff hide the organization through the console's function: students read none of it through the same queries and its like is refused; shown again, all of it returns", async () => {
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_status: "hidden", p_note: `Rehearsal ${run}` });
  for (const [name, c] of [["Cara", cara.c], ["Bob", bob.c]]) {
    const got = await orbitAs(c);
    expect(same(got, NONE) && got.inHome === 0, `hidden, ${name} still reads: ${JSON.stringify(got)}`);
  }
  expect(same(await orbitAs(staff.c), ALL), "staff cannot read what they hid");
  await rejects(likePost(cara.c, cara.id, "post", orbit.post), "not available");
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_status: "active", p_note: `Rehearsal ${run}` });
  const got = await orbitAs(cara.c);
  expect(same(got, ALL) && got.inHome >= 1, `shown again, Cara reads: ${JSON.stringify(got)}`);
  await likePost(cara.c, cara.id, "post", orbit.post);
  await unlikePost(cara.c, cara.id, "post", orbit.post);
});

// --- The closing, announced: the push that takes its content off screens left open ---------------------------------------------------
// Realtime itself, which the offline suite can only stand in for: who the server lets onto the topic, what a listener
// hears and how often, and that nobody but the database speaks there.
const TOPIC = ORGANIZATION_VISIBILITY_TOPIC, EVENT = ORGANIZATION_VISIBILITY_EVENT;
/** A second client with the same person's session: a second socket, as a second tab or phone is. */
async function again(c) {
  const { data } = await c.auth.getSession();
  const d = createClient(URL_, ANON, opts);
  const r = await d.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  if (r.error) throw new Error(r.error.message);
  return d;
}
/** Join the topic by hand, as someone going around the apps would, and say how the server answered. */
function join(c, priv = true) {
  return new Promise((resolve) => {
    const heard = [];
    const ch = c.channel(TOPIC, { config: { private: priv } });
    ch.on("broadcast", { event: EVENT }, (m) => heard.push(m.payload));
    let done = false;
    const end = (status, err) => {
      if (done) return;
      done = true;
      resolve({ status, err, why: String(err?.message ?? err ?? ""), ch, heard, leave: () => c.removeChannel(ch) });
    };
    setTimeout(() => end("TIMED_OUT"), 20000);
    ch.subscribe((status, err) => { if (status !== "CLOSED") end(status, err); });
  });
}
const until = async (test, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await sleep(250); } return test(); };
const sockets = [];
const heardBy = { store: createAvailabilityStore(), changes: [], bob: null, open: null, stop: null };
await check("Realtime lets students onto the announcements' topic, and the open organization; staff past their second factor and a signed-out client are refused, in the way the apps take as final", async () => {
  // Cara as the apps listen (the shared watcher, into a record of her own); Bob by hand, on a second socket.
  heardBy.stop = watchOrganizationVisibility(cara.c, cara.id, { store: heardBy.store, onChange: (change, did) => heardBy.changes.push({ ...change, did }) });
  expect(await until(() => cara.c.getChannels().some((ch) => ch.state === "joined")), `the apps' watcher did not join: ${cara.c.getChannels().map((ch) => ch.state).join(", ") || "no channel"}`);
  const bob2 = await again(bob.c);
  sockets.push(bob2);
  heardBy.bob = await join(bob2);
  expect(heardBy.bob.status === "SUBSCRIBED", `a student was answered ${heardBy.bob.status} ${heardBy.bob.why}`);
  const org2 = await again(org.c);
  sockets.push(org2);
  const asOrg = await join(org2);
  await asOrg.leave();
  expect(asOrg.status === "SUBSCRIBED", `the open organization was answered ${asOrg.status} ${asOrg.why}`);
  const nobody = createClient(URL_, ANON, opts);
  sockets.push(nobody);
  for (const [name, c] of [["staff", await again(staff.c)], ["a signed-out client", nobody]]) {
    if (!sockets.includes(c)) sockets.push(c);
    const got = await join(c);
    await got.leave();
    console.log(`    ${name}: ${got.status}${got.why ? ` (${got.why.slice(0, 120)})` : ""}`);
    expect(got.status === "CHANNEL_ERROR", `${name} was answered ${got.status}`);
    expect(refusedJoin(got.err), `${name}'s refusal is not one the apps take as final (they would ask again and again): ${got.why}`);
  }
});
await check("a closing is announced once to each listener, with the account, its owner and whether it is open, and the app's record takes it; the closed organization is refused the topic; the refused like carries the mark the apps read", async () => {
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_status: "hidden", p_note: `Rehearsal ${run}: announced` });
  expect(await until(() => heardBy.store.getSnapshot().authors.has(org.id)), "the app's record did not take the closing within 15 s");
  expect(await until(() => heardBy.bob.heard.length >= 1), "the second student heard nothing within 15 s");
  // A second copy would have come by now.
  await sleep(2500);
  expect(heardBy.bob.heard.length === 1 && heardBy.changes.length === 1, `heard ${heardBy.bob.heard.length} and ${heardBy.changes.length} time(s)`);
  const said = heardBy.bob.heard[0];
  // realtime.send adds the message's own id; the rest is the trigger's.
  expect(said.account_id === org.id && said.owner_id === ann.id && said.open === false && Object.keys(said).filter((k) => k !== "id").sort().join() === "account_id,open,owner_id", JSON.stringify(said));
  expect(heardBy.changes[0].did === "hidden" && heardBy.changes[0].accountId === org.id, JSON.stringify(heardBy.changes[0]));
  expect(!heardBy.store.getSnapshot().authors.has(bob.id) && heardBy.store.getSnapshot().authors.size === 1, "the record hides someone else");
  const org2 = await again(org.c);
  sockets.push(org2);
  const closed = await join(org2);
  await closed.leave();
  console.log(`    the closed organization: ${closed.status}${closed.why ? ` (${closed.why.slice(0, 120)})` : ""}`);
  expect(closed.status === "CHANNEL_ERROR" && refusedJoin(closed.err), `the closed organization was answered ${closed.status} ${closed.why}`);
  const refused = await likePost(cara.c, cara.id, "post", orbit.post).then(() => null, (e) => e);
  expect(refused && refused.code === "42501" && isClosedAccountRefusal(refused), `the like's refusal reads ${JSON.stringify({ code: refused?.code, hint: refused?.hint, message: refused?.message })}`);
});
await check("nobody but the database speaks there: an announcement forged by a student, on the topic's socket, through Realtime's REST endpoint and on a public channel of the same name, reaches no listener; the public channel hears nothing of the real ones", async () => {
  const forged = { type: "broadcast", event: EVENT, payload: { account_id: ann.id, owner_id: null, open: false } };
  const answers = {};
  // On the socket Bob has joined (the server takes a broadcast only where a rule lets its sender write: there is none).
  answers.socket = await heardBy.bob.ch.send(forged);
  // Through the REST endpoint: a channel that is not joined sends that way.
  const bob3 = await again(bob.c);
  sockets.push(bob3);
  answers.rest = await bob3.channel(TOPIC, { config: { private: true } }).send(forged).catch((e) => `threw: ${e?.message ?? e}`);
  // A public channel of the same name is another topic to the server, if the project allows public channels at all.
  const bob4 = await again(bob.c);
  sockets.push(bob4);
  heardBy.open = await join(bob4, false);
  if (heardBy.open.status === "SUBSCRIBED") answers.public = await heardBy.open.ch.send(forged);
  console.log(`    the server's answers to the forger: ${JSON.stringify(answers)}; a public channel of the same name: ${heardBy.open.status}`);
  await sleep(4000);
  expect(!heardBy.store.getSnapshot().authors.has(ann.id), "the app's record took a forged closing");
  expect(heardBy.changes.length === 1, `the app's watcher heard ${heardBy.changes.length - 1} forged announcement(s)`);
  // The opening: once to each listener of the private topic, nothing on the public one.
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_status: "active", p_note: `Rehearsal ${run}: announced` });
  expect(await until(() => !heardBy.store.getSnapshot().authors.has(org.id)), "the app's record did not take the opening within 15 s");
  expect(await until(() => heardBy.bob.heard.length >= 2), "the second student did not hear the opening");
  await sleep(2500);
  expect(heardBy.bob.heard.length === 2 && heardBy.bob.heard[1].open === true && heardBy.bob.heard[1].account_id === org.id, JSON.stringify(heardBy.bob.heard));
  expect(heardBy.changes.length === 2 && heardBy.changes[1].did === "shown", JSON.stringify(heardBy.changes));
  expect(heardBy.open.heard.length === 0, `the public channel heard ${heardBy.open.heard.length} announcement(s)`);
  expect(heardBy.store.getSnapshot().authors.size === 0, "the record still hides an account");
  // A change that leaves it open (the same status again) says nothing.
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_status: "active", p_note: `Rehearsal ${run}: no change` });
  await sleep(3000);
  expect(heardBy.bob.heard.length === 2, "a change that closed nothing was announced");
  heardBy.stop();
  await heardBy.bob.leave();
  await heardBy.open.leave();
  for (const c of sockets) await c.removeAllChannels();
  const got = await orbitAs(cara.c);
  expect(same(got, ALL), `shown again, Cara reads: ${JSON.stringify(got)}`);
});

// --- A university address is kept ----------------------------------------------------------------------------------------------------
const answer = (error) => (error ? `${error.status ?? "?"} ${error.code ?? "?"}: ${error.message}` : "(none: it was taken)");
await check("its university address does not go back to an outside one: Auth is refused as the account, for a pending change and for a direct one, and nothing is left pending", async () => {
  // Auth takes one request for a change a minute and the codes above were just made: move that clock back, so that what
  // answers the account is not the wait (the first run on staging, 2026-12-16, was answered by it and proved nothing).
  await sql(`update auth.users set email_change_sent_at = now() - interval '10 minutes' where id = ${lit(org.id)}`);
  // The account's own request, as the apps send it (they refuse an outside address before asking, so only someone going
  // around them gets here). Auth may send its email before it writes the pending address: on staging the mailer can be
  // what answers, so this answer is printed and the database's refusal is proved by the two requests that send no email.
  // It makes Auth email both of the account's made-up addresses at once: sent only where the mail is caught, and only
  // on a sandbox plan that takes two emails together (scripts/mail-sandbox.mjs). On a plan that takes one, the mailer's
  // refusal of the second email is what would answer (seen on staging, 2026-12-16: a 500, "Error sending email change
  // email"), which says nothing of the rule.
  const turn = mail.ok ? await mailTurn(2) : mail;
  if (turn.ok) {
    const asked = await org.c.auth.updateUser({ email: ORG_EMAIL });
    console.log(`    Auth's answer to the account: ${answer(asked.error)}`);
    if (asked.error) console.log(`    …which the apps would word as: ${authErrorMessage(asked.error.message)}`);
    expect(asked.error, "the account asked for an outside address and Auth took the request");
  } else {
    skip("Auth's answer to the account's own request for an outside address", turn.why);
  }
  // A pending change made by the admin API (no email): the rule on auth.users.email_change.
  const pending = await admin.auth.admin.generateLink({ type: "email_change_new", email: NEW_EMAIL, newEmail: ORG_EMAIL });
  console.log(`    Auth's answer to a pending change by the admin API: ${answer(pending.error)}`);
  expect(pending.error, "the admin API left an outside address pending");
  // A direct change by the admin API: the rule on auth.users.email.
  const byAdmin = await admin.auth.admin.updateUserById(org.id, { email: ORG_EMAIL, email_confirm: true });
  console.log(`    Auth's answer to a direct change by the admin API: ${answer(byAdmin.error)}`);
  expect(byAdmin.error, "the admin API moved it to an outside address");
  // Auth hides the database's words behind its 500s, so the database is asked directly too: the rule's own sentence for
  // each column, and the hand-correction supabase/CLAUDE.md describes (the setting, for one transaction) let through.
  for (const column of ["email", "email_change"]) {
    await rejects(sql(`update auth.users set ${column} = ${lit(ORG_EMAIL)} where id = ${lit(org.id)}`), "university email can only change to another address at its own university");
  }
  await sql(`begin; select set_config('app.organization_email', 'on', true); update auth.users set email_change = ${lit(ORG_EMAIL)} where id = ${lit(org.id)}; update auth.users set email_change = '' where id = ${lit(org.id)}; commit;`);
  const u = (await sql(`select email::text, coalesce(email_change, '') as pending from auth.users where id = ${lit(org.id)}`))[0];
  expect(u.email === NEW_EMAIL && u.pending === "", JSON.stringify(u));
  expect((await getOrganizationAccount(org.c)).orbit === true, "it stopped posting");
});
await check("…while a change to another address at its own university is still taken", async () => {
  const other = `st-org-${run}-team@txstate.edu`;
  const { error } = await admin.auth.admin.generateLink({ type: "email_change_new", email: NEW_EMAIL, newEmail: other });
  expect(!error, `refused: ${answer(error)}`);
  expect((await val(`select coalesce(email_change, '') from auth.users where id = ${lit(org.id)}`)) === other, "the new university address is not pending");
  // Put back as it was: nothing pending, and the address it confirmed.
  await sql(`update auth.users set email_change = '', email_change_token_new = '', email_change_token_current = '', email_change_confirm_status = 0, email_change_sent_at = null where id = ${lit(org.id)}`);
  await sql(`delete from auth.one_time_tokens where user_id = ${lit(org.id)} and token_type::text like 'email_change%'`).catch(() => undefined);
  const u = (await sql(`select email::text, coalesce(email_change, '') as pending from auth.users where id = ${lit(org.id)}`))[0];
  expect(u.email === NEW_EMAIL && u.pending === "", JSON.stringify(u));
});

// --- Buzz stays students' own (when 83 is there) -------------------------------------------------------------------------------------
let thread = null;
const BUZZ_CALLS = [
  ["the guidelines", (c) => getBuzzGate(c)],
  ["accepting them", async (c) => acceptBuzzGate(c, await val("select public.buzz_guidelines_version()"))],
  ["the campus feed", (c) => getBuzzFeed(c, { scope: "campus", sort: "new" })],
  ["the global feed", (c) => getBuzzFeed(c, { scope: "global", sort: "hot" })],
  ["the board's counts", (c) => getBuzzMeta(c, "campus")],
  ["a thread", (c) => getBuzzThread(c, thread)],
  ["its replies", (c) => getBuzzReplies(c, thread, 0)],
  ["its own buzzes", (c) => listMyBuzz(c, "threads")],
  ["its karma", (c) => getBuzzKarma(c)],
  ["its posting status", (c) => getBuzzPostingStatus(c)],
  ["a vote", (c) => voteBuzzItem(c, thread, 1)],
];
const buzzRefusals = async (c) => {
  const wrong = [];
  for (const [what, call] of BUZZ_CALLS) {
    try { await call(c); wrong.push(`${what}: allowed`); } catch (e) { if (!isBuzzError(e, "forbidden")) wrong.push(`${what}: ${e?.code} ${e?.message}`); }
  }
  return wrong;
};
// The website's moderated API stores a buzz or a reply with the service role, naming the author (apps/web buzz-server).
const serverWrite = (fn, args) => admin.rpc(fn, { ...args, p_status: "active", p_support_link: false, p_moderation: null });
if (withBuzzRule) {
  await check(`open and at its campus's address, the organization account is still refused all ${BUZZ_CALLS.length} of the apps' Buzz calls, in the apps' words, and the server stores nothing in its name`, async () => {
    expect((await acceptBuzzGate(bob.c, await val("select public.buzz_guidelines_version()"))).accepted === true, "a student could not accept the guidelines");
    const stored = await serverWrite("buzz_v2_create", { p_author: bob.id, p_input: { text: `Where does robotics meet? (rehearsal ${run})` } });
    expect(!stored.error && stored.data?.id, `a student's buzz: ${stored.error?.message ?? "no id"}`);
    thread = stored.data.id;
    // Past Buzz's publishing delay, which hides a new buzz from everyone but its author for a while.
    await sql(`update public.buzz_posts set visible_at = now() - interval '1 minute' where id = ${lit(thread)}`);
    const wrong = await buzzRefusals(org.c);
    expect(wrong.length === 0, wrong.join("; "));
    let said = null;
    try { await getBuzzFeed(org.c, { scope: "campus", sort: "new" }); } catch (e) { said = e; }
    expect(said && buzzErrorMessage(said) === "Buzz is for students.", `${said?.message}`);
    for (const [what, fn, args] of [["a buzz", "buzz_v2_create", { p_author: org.id, p_input: { text: `Robot night on Thursday. (rehearsal ${run})` } }], ["a reply", "buzz_v2_reply", { p_author: org.id, p_thread: thread, p_input: { text: `We meet on Thursdays. (rehearsal ${run})` } }]]) {
      const w = await serverWrite(fn, args);
      expect(w.error && isBuzzError(toBuzzError(w.error), "forbidden"), `${what}: ${w.error ? w.error.message : "stored"}`);
    }
    const rows = (await sql(`select (select count(*)::int from public.buzz_posts where author_id = ${lit(org.id)}) as buzzes, (select count(*)::int from public.buzz_comments where author_id = ${lit(org.id)}) as replies, (select count(*)::int from public.buzz_votes where user_id = ${lit(org.id)}) as votes`))[0];
    expect(rows.buzzes === 0 && rows.replies === 0 && rows.votes === 0, JSON.stringify(rows));
  });
}

// --- Handing the account over: two people agree --------------------------------------------------------------------------------------
const hourPassed = () => sql(`update public.organization_handover_asks set asked_at = now() - interval '2 hours' where organization_id = ${lit(orgId)}`);
const ownerSeen = async () => (await getOrganizationWithOwner(cara.c, { id: orgId })).owner?.id;
// The hour between two requests is counted from a hand-over request alone (organization_handover_asks), never from the
// owner's first invitation. Under the migration's first text this request, minutes after the owner was invited, was
// refused with "You asked someone to take the account over less than an hour ago." though nobody had been asked.
await check("the hand-over's hour is a clock of its own: a first request inside the owner's first hour is taken, the invitation's clock is left alone, and the hour holds through taking it back (refused at 59 minutes, taken at 61)", async () => {
  const bobName = await val(`select username from public.profiles where id = ${lit(bob.id)}`);
  const clocks = async () => (await sql(`select o.owner_invited_at, (o.owner_invited_at > now() - interval '1 hour') as invited_within_hour, o.owner_invites, (select a.asked_at from public.organization_handover_asks a where a.organization_id = o.id) as asked_at, (select count(*)::int from public.organization_handover_asks a where a.organization_id = o.id) as asks from public.organizations o where o.id = ${lit(orgId)}`))[0];
  const before = await clocks();
  expect(before.asks === 0 && before.invited_within_hour === true, `not the case under test: ${JSON.stringify(before)}`);
  const asked = await setOrganizationAccountOwner(org.c, bobName);
  expect(asked.owner_id === ann.id && asked.next_owner_id === bob.id, `a first request inside the owner's first hour: ${JSON.stringify(asked)}`);
  const after = await clocks();
  expect(after.asks === 1 && after.asked_at && after.owner_invited_at === before.owner_invited_at && after.owner_invites === before.owner_invites, `the clocks after it: ${JSON.stringify(after)}`);
  const closed = await org.c.from("organization_handover_asks").select("organization_id");
  expect(closed.error, "the clock's table answers the API");
  expect((await staff.c.from("organization_handover_asks").select("organization_id")).error, "the clock's table answers staff through the API");
  // Taking the request back does not buy another one: the hour runs on.
  await withdrawOrganizationHandover(org.c);
  expect((await clocks()).asked_at === after.asked_at, "taking it back cleared or moved the clock");
  await rejects(setOrganizationAccountOwner(org.c, bobName), "less than an hour ago");
  await sql(`update public.organization_handover_asks set asked_at = now() - interval '59 minutes' where organization_id = ${lit(orgId)}`);
  await rejects(setOrganizationAccountOwner(org.c, bobName), "less than an hour ago");
  expect((await listHandoverInvitations(bob.c)).length === 0, "a refused request still asked someone");
  await sql(`update public.organization_handover_asks set asked_at = now() - interval '61 minutes' where organization_id = ${lit(orgId)}`);
  const again = await setOrganizationAccountOwner(org.c, bobName);
  expect(again.next_owner_id === bob.id && (await clocks()).asks === 1, `after 61 minutes: ${JSON.stringify(again)}`);
  await withdrawOrganizationHandover(org.c);
  expect((await ownerSeen()) === ann.id && (await clocks()).owner_invited_at === before.owner_invited_at, "the owner or the invitation's clock changed");
});
// Migration 89's change of owner replaced the rule the next three checks describe.
const TRANSFER_RULES = (await val(`select to_regprocedure('public.organization_transfer_accept(uuid)') is not null`)) === true;
if (TRANSFER_RULES) skip("it asks another student to take the account over: the owner stays, its two people read it, one answer changes nothing, and it can be taken back", "migration 89 is applied: a change of owner takes three confirmations, rehearsed apart");
else await check("it asks another student to take the account over: the owner stays, its two people read it, one answer changes nothing, and it can be taken back", async () => {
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
if (TRANSFER_RULES) skip("the owner in place and the person asked both agree: the new owner is on its page and its event at once, and it stays verified", "migration 89 is applied: a change of owner takes three confirmations, rehearsed apart");
else await check("the owner in place and the person asked both agree: the new owner is on its page and its event at once, and it stays verified", async () => {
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
if (TRANSFER_RULES) skip("staff agree in place of an owner who cannot be reached: the account goes back once the person asked accepts", "migration 89 is applied: a change of owner takes three confirmations, rehearsed apart");
else await check("staff agree in place of an owner who cannot be reached: the account goes back once the person asked accepts", async () => {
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
await check("…and what it posted closes with it: no post, comment, Story or face of its reaches a student, and no row comes back without its author; the person it named and staff still read it all; a student's own are untouched", async () => {
  for (const [name, c] of [["Cara", cara.c], ["Bob", bob.c]]) {
    const got = await orbitAs(c);
    expect(same(got, NONE) && got.inHome === 0, `${name} still reads: ${JSON.stringify(got)}`);
  }
  for (const [name, c] of [["Ann, whom it named,", ann.c], ["staff", staff.c]]) {
    const got = await orbitAs(c);
    expect(same(got, ALL), `${name} cannot read: ${JSON.stringify(got)}`);
  }
  const bobs = await getFeedPost(cara.c, bobPost);
  expect(bobs?.author?.id === bob.id, "Bob's post went with it");
});

let studentsChat = null;
await check("…and takes nothing new: a student's like, comment, reply, vote, save, report, follow, Story like, card in a chat, first chat with it and first reply to its Story are refused through the apps' own calls, and a view does not count", async () => {
  studentsChat = await rpc(cara.c, "get_or_create_direct_conversation", { p_other_user_id: bob.id });
  const card = (type, id) => ({ target_type: type, target_id: id, kind: type === "story" ? "story" : "post", path: `${type === "story" ? "/stories/" : "/posts/"}${id}`, title: null, caption: `Join us ${run}`, image_url: null, author: { id: org.id, name: "Rehearsal", avatar_url: null } });
  const refused = "not available|no longer available|answering is gone|Comment not found|isn't available|row-level security|User not found";
  const sent = [
    ["a like of its post", () => likePost(cara.c, cara.id, "post", orbit.post)],
    ["a comment on its post", () => addComment(cara.c, cara.id, "post", orbit.post, `Still on? ${run}`)],
    ["a reply to its comment under a student's post", () => addComment(cara.c, cara.id, "post", bobPost, `When? ${run}`, orbit.comment)],
    ["a vote on its comment", () => voteComment(cara.c, orbit.comment, 1)],
    ["a save of its post", () => toggleSaved(cara.c, cara.id, "post", orbit.post)],
    ["a report of its post", () => reportContent(cara.c, cara.id, { targetType: "post", targetId: orbit.post, reason: "spam" })],
    ["a report of its comment", () => reportContent(cara.c, cara.id, { targetType: "comment", targetId: orbit.comment, reason: "spam" })],
    ["a follow of the account", () => followUser(cara.c, cara.id, org.id)],
    ["a like of its Story", () => likeStory(cara.c, cara.id, orbit.story)],
    ["a card of its post in a chat", () => sendMessage(cara.c, { conversationId: studentsChat, senderId: cara.id, content: "", sharedPost: card("post", orbit.post) })],
    ["a card of its Story in a chat", () => sendMessage(cara.c, { conversationId: studentsChat, senderId: cara.id, content: "", sharedPost: card("story", orbit.story) })],
    // Cara never wrote to it: a closed account is in no new chat, which is also where her first reply to its Story stops.
    ["a first chat with the account", () => getOrCreateDirectConversation(cara.c, org.id)],
    ["a first reply to its Story", () => sendStoryReply(cara.c, { senderId: cara.id, story: { id: orbit.story, author: { id: org.id, full_name: "Rehearsal", username: null, avatar_url: null }, photo: null, video: null }, text: `Still on? ${run}` })],
  ];
  const through = [], untold = [];
  for (const [name, fn] of sent) {
    try { await fn(); through.push(`${name}: accepted`); } catch (e) {
      if (!new RegExp(refused, "i").test(String(e?.message ?? e))) through.push(`${name}: ${e?.message ?? e}`);
      // What the apps go by to say "no longer available" and take it off the screen, never the sentence: the write
      // rule's hint (the account is closed), Trust & Safety's code for a report (that one thing), "gone" for a card.
      const told = name.startsWith("a card") ? shareFailureOf(e, { target_type: name.includes("Story") ? "story" : "post" }).kind === "gone" : isContentUnavailable(e);
      if (!told || isClosedAccountRefusal(e) === name.startsWith("a report")) untold.push(`${name}: code ${e?.code ?? "?"}, hint ${e?.hint ?? "(none)"}`);
    }
  }
  expect(through.length === 0, through.join("; "));
  expect(untold.length === 0, `refused without the mark the apps read: ${untold.join("; ")}`);
  await recordView(cara.c, "post", orbit.post);
  expect((await markStorySeen(cara.c, orbit.story)) === false, "its Story was marked seen");
  const left = await val(`select (select count(*) from public.post_likes where user_id = ${lit(cara.id)} and target_id = ${lit(orbit.post)})
    + (select count(*) from public.post_comments where user_id = ${lit(cara.id)}) + (select count(*) from public.saved_listings where user_id = ${lit(cara.id)})
    + (select count(*) from public.post_comment_votes where user_id = ${lit(cara.id)}) + (select count(*) from public.follows where follower_id = ${lit(cara.id)} and followee_id = ${lit(org.id)})
    + (select count(*) from public.story_likes where user_id = ${lit(cara.id)}) + (select count(*) from public.story_views where viewer_id = ${lit(cara.id)})
    + (select count(*) from public.post_views where viewer_id = ${lit(cara.id)} and target_id = ${lit(orbit.post)})
    + (select count(*) from public.messages where sender_id = ${lit(cara.id)} and shared_post is not null)
    + (select count(*) from public.conversation_members a join public.conversation_members b using (conversation_id) where a.user_id = ${lit(cara.id)} and b.user_id = ${lit(org.id)})
    + (select count(*) from public.reports where reporter_id = ${lit(cara.id)} and target_id in (${lit(orbit.post)}, ${lit(orbit.comment)}))`);
  expect(Number(left) === 0, `${left} rows were written`);
});
await check("…while a student's own post takes a like, a comment, a vote and a card as before, and the person it named is not refused", async () => {
  await likePost(cara.c, cara.id, "post", bobPost);
  const mine = await addComment(cara.c, cara.id, "post", bobPost, `Me too ${run}`);
  expect(mine?.id && mine.author?.id === cara.id, "the comment did not come back with its author");
  const bobs = (await sql(`select id from public.post_comments where user_id = ${lit(bob.id)} and target_id = ${lit(bobPost)} limit 1`))[0]?.id;
  if (bobs) await voteComment(cara.c, bobs, 1);
  await sendMessage(cara.c, { conversationId: studentsChat, senderId: cara.id, content: "", sharedPost: { target_type: "post", target_id: bobPost, kind: "post", path: `/posts/${bobPost}`, title: null, caption: "Bob's", image_url: null, author: { id: bob.id, name: "Bob", avatar_url: null } } });
  await unlikePost(cara.c, cara.id, "post", bobPost);
  // Ann, whom it named, still reads its post: her like is taken, and taken back.
  await likePost(ann.c, ann.id, "post", orbit.post);
  await unlikePost(ann.c, ann.id, "post", orbit.post);
});

if (withBuzzRule) {
  await check("closed again, it is refused Buzz just the same", async () => {
    const wrong = await buzzRefusals(org.c);
    expect(wrong.length === 0, wrong.join("; "));
  });
}
await check("the account opens again by its owner's road (named again, accepted, verified): hidden until the third, then students read all of it again and its post takes a like again", async () => {
  await hourPassed();
  await setOrganizationAccountOwner(org.c, annName);
  expect(same(await orbitAs(cara.c), NONE), "named, not yet accepted: a student reads it");
  expect((await respondToOrganizationOwnership(ann.c, orgId, true)) === "accepted", "not accepted");
  expect(same(await orbitAs(cara.c), NONE), "accepted, not yet verified: a student reads it");
  await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_verified: true, p_note: `Rehearsal ${run}` });
  for (const [name, c] of [["Cara", cara.c], ["Bob", bob.c]]) {
    const got = await orbitAs(c);
    expect(same(got, ALL), `open again, ${name} reads: ${JSON.stringify(got)}`);
  }
  expect((await getProfile(cara.c, org.id))?.id === org.id, "its profile is still hidden");
  expect((await val(`select status from public.events where id = ${lit(ev.org)}`)) === "scheduled", "its event still waits");
  await likePost(cara.c, cara.id, "post", orbit.post);
  await unlikePost(cara.c, cara.id, "post", orbit.post);
});

// --- Cleanup -----------------------------------------------------------------------------------------------------------------
await check("everything made is deleted; every table's row count is as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
  const events = [ev.org, ev.bob].filter(Boolean).map(lit).join(", ") || "null";
  if (reports.length) await sql(`delete from public.reports where id in (${reports.map(lit).join(", ")})`);
  if (await val("select to_regclass('public.report_auto_hides') is not null")) await sql(`delete from public.report_auto_hides where entity_id in (${events})`).catch(() => undefined);
  if (await val("select to_regclass('public.mod_queue') is not null")) await sql(`delete from public.mod_queue where entity_id in (${events})`);
  if (await val("select to_regclass('public.moderation_events') is not null")) await sql(`delete from public.moderation_events where entity_id in (${events})`);
  if (thread) {
    for (const t of ["mod_queue", "moderation_events", "report_auto_hides"]) {
      if (await val(`select to_regclass('public.${t}') is not null`)) await sql(`delete from public.${t} where entity_id = ${lit(thread)}`).catch(() => undefined);
    }
    await sql(`delete from public.buzz_posts where author_id in (${ours})`);
    await sql(`delete from public.buzz_comments where author_id in (${ours})`);
    await sql(`delete from public.buzz_rate_log where user_id in (${ours})`).catch(() => undefined);
  }
  if (chat) await sql(`delete from public.conversations where id = ${lit(chat)}`);
  if (studentsChat) await sql(`delete from public.conversations where id = ${lit(studentsChat)}`);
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
console.log(`${failures ? "✗" : "✓"} organization accounts and students' events on staging: ${passes} passed, ${failures} failed${skips ? `, ${skips} SKIPPED and not verified (it sends email: see it above)` : ""}`);
process.exit(failures ? 1 : 0);
