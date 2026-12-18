// An organization account's search for its owner (migration 87) on the staging project, through the real Supabase
// stack the apps use: Auth, the REST API, Storage, and the apps' own queries for the search, the account's state, its
// details, naming the owner and the progress kept in the account's metadata. Never runs against production: it refuses
// production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/organization-owner-search.mjs [--restore]
//
// What it asks, each as the apps would: the state production has (no search: the apps fall back to the username; a
// closed organization account reads no student and no student's photo); 87 on its own, recorded as db:setup records
// it; who is found and in what order, and that a match carries its id, name, username and photo's address and nothing
// else; that nobody outside the organization's campus is found by name (a student there not even by their whole
// username, a member of staff only by theirs), and that the account cannot move to another campus or search before
// its organization exists; that the account still reads nothing else of the people it was shown (their profile, their
// classes, their posts, their hometown, the people-to-follow list), and no photo but the profile photo of the people a
// search handed to it, for a day; thirty searches an hour, really made, and a hundred a day; that keeping the pick
// and the step in the account's metadata asks nobody, and naming the owner does. Then the rollback (the schema as it
// was, object by object) and 87 again. Everything made is deleted at the end and every table's row count compared with
// the start. With --restore, 87 is rolled back once more afterwards, so staging ends as it started.
//
// It needs migration 82 on staging first (production has it; apply 83, then 82, then 84 to 86 to rehearse production's
// state), and refuses without it. For the other campus it opens a made-up sign-up domain on one university that has
// none, and closes it again whatever happens.
// mail: none: every account is made with the admin API, confirmed or not, and nothing here makes Auth send an email.
import fs from "node:fs";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { catalog, diffCatalogs } from "../catalog.mjs";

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
const MIGRATION = "20261221000000_organization_owner_search.sql";
const ROLLBACK = "supabase/rollbacks/20261221000000_organization_owner_search.down.sql";
const NEEDS = "20261216000000_organization_accounts.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { getOrganizationAccount, saveOrganizationAccount, setOrganizationAccountOwner, searchOrganizationOwners, saveOrganizationProgress, isOwnerSearchLimit } = await S("queries/events.ts");
const { organizationStartMetadata } = await S("schemas/events.ts");
const { organizationProgressOf, organizationSubmitted } = await S("organization-signup.ts");
const { uploadImage } = await S("queries/storage.ts");
const { signUpload, uploadPathOf } = await S("uploads.ts");
const { addProfileClass } = await S("queries/profile-page.ts");
const { currentTermFor } = await S("onboarding.ts");

async function mgmt(method, path, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (r.ok) return text ? JSON.parse(text) : null;
    if (r.status < 500 || i >= 3) throw new Error(`${method} ${path.replace(REF, "<staging>")} -> ${r.status}: ${text.slice(0, 600)}`);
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
const applied = async (name) => (await val(`select count(*)::int from public._migrations where name = ${lit(name)}`)) === 1;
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
/** A 1×1 PNG. Each upload gets its own random name, so the same bytes make separate files. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const png = () => new Uint8Array(PNG);

const run = Date.now().toString(36);
const accounts = [];
const files = [];
console.log(`Staging project ${project.name}: an organization account's search for its owner, migration 87 (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

if (!(await applied(NEEDS))) throw new Error("Staging lacks migration 82: apply 83, then 82 (and 84 to 86 for production's state) first, and roll them back afterwards.");
if (await applied(MIGRATION)) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
const original = await catalog(sql);
const baseline = await counts();
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
// Another campus: one with no sign-up domain gets a made-up one for the run, closed again at the end whatever happens.
const AWAY = (await sql("select id, name from public.universities where email_domain is null order by name limit 1"))[0];
const AWAY_DOMAIN = `st-own-${run}.example.edu`;
/** Every name and username of this run carries one of these, so staging's other people never match. */
const T = `os${run}`, NAME = `osn${run}`, WORD = `osw${run}`;
const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;

// --- Accounts -----------------------------------------------------------------------------------------------------------------
/** A person made with the admin API (no email sent): their address decides their campus, their username is set as they would. */
async function person(key, { name, username, domain = "txstate.edu", confirmed = true }) {
  const email = `st-own-${run}-${key}@${domain}`;
  const password = `Os-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: confirmed, user_metadata: { full_name: name } });
  if (error) throw new Error(`${key}: ${error.message}`);
  accounts.push(data.user.id);
  await sql(`update public.profiles set username = ${lit(username)} where id = ${lit(data.user.id)}`);
  if (!confirmed) return { id: data.user.id, username, c: null };
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(`${key}: ${s.error.message}`);
  return { id: data.user.id, username, c, email, password };
}
/** An organization account as the app's first two steps make it (name, kind and campus; no owner), confirmed, no email sent. */
async function organizationAccount(key, name, universityId, confirmed = true) {
  const email = `st-own-${run}-${key}@gmail.com`;
  const password = `Os-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: confirmed, user_metadata: organizationStartMetadata({ name, kind: "club", universityId }) });
  if (error) throw new Error(`${key}: ${error.message}`);
  accounts.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password });
  return { id: data.user.id, c, email, password, signedIn: !s.error, refusal: s.error?.message ?? null };
}
/** A photo of the person's own in the uploads bucket, through the apps' upload code; returns its address. */
const photo = async (who, kind = "avatars") => {
  const url = await uploadImage(who.c, { kind, userId: who.id, file: png(), contentType: "image/png" });
  files.push(uploadPathOf(url));
  return url;
};
const names = (list) => (list ?? []).map((p) => p.username);
const signs = async (who, url) => (await signUpload(who.c, uploadPathOf(url))) !== null;

const P = {};
let orgA, orgB, orgAway, orgNoRow, orgLate;
let maxPhoto, mayaPhoto, maxPost, maxOld;
try {
  await sql(`update public.universities set email_domain = ${lit(AWAY_DOMAIN)} where id = ${lit(AWAY.id)}`);

  await check("the people: nine students of the campus, one not confirmed, a student and a member of staff of another campus; four organization accounts made as the app's first two steps make them", async () => {
    for (const key of ["max", "maxine", "maya", "ana", "p1", "p2", "p3"]) P[key] = await person(key, { name: `${cap(key)} Rehearsal`, username: `${T}${key}` });
    P.nia = await person("nia", { name: `${cap(NAME)} Nia`, username: `zz${run}nia` });
    P.tom = await person("tom", { name: `Tomas De ${cap(WORD)}`, username: `yy${run}tom` });
    P.late = await person("late", { name: `${cap(NAME)} Late`, username: `${T}late`, confirmed: false });
    P.away = await person("away", { name: `${cap(NAME)} Away`, username: `${T}away`, domain: AWAY_DOMAIN });
    P.staff = await person("staff", { name: `${cap(NAME)} Staff`, username: `${T}staff`, domain: AWAY_DOMAIN });
    await sql(`insert into public.staff (user_id, role) values (${lit(P.staff.id)}, 'moderator') on conflict (user_id) do update set role = excluded.role`);
    const campus = Object.fromEntries((await sql(`select id, public.verified_university(id) as u from public.profiles where id in (${[P.max, P.away, P.staff].map((p) => lit(p.id)).join(", ")})`)).map((r) => [r.id, r.u]));
    expect(campus[P.max.id] === TX && campus[P.away.id] === AWAY.id && campus[P.staff.id] === AWAY.id, JSON.stringify(campus));

    maxPhoto = await photo(P.max);
    maxOld = await photo(P.max);
    mayaPhoto = await photo(P.maya);
    maxPost = await photo(P.max, "posts");
    for (const [who, url] of [[P.max, maxPhoto], [P.maya, mayaPhoto]]) {
      const saved = await who.c.from("profiles").update({ avatar_url: url }).eq("id", who.id);
      if (saved.error) throw new Error(saved.error.message);
    }
    const post = await P.max.c.from("feed_posts").insert({ author_id: P.max.id, body: `Rehearsal ${run}`, images: [maxPost] });
    if (post.error) throw new Error(post.error.message);
    await addProfileClass(P.max.c, P.max.id, { term: currentTermFor("semester"), code: "OWN 1010" });

    orgA = await organizationAccount("orga", `Robotics ${run}`, TX);
    orgB = await organizationAccount("orgb", `${cap(NAME)} Chess`, TX);
    orgAway = await organizationAccount("orgc", `Away Club ${run}`, AWAY.id);
    orgNoRow = await organizationAccount("orgd", `Robotics ${run}`, TX);
    orgLate = await organizationAccount("orge", `Late Club ${run}`, TX, false);
    for (const o of [orgA, orgB, orgAway, orgNoRow]) expect(o.signedIn, `an organization account could not sign in: ${o.refusal}`);
    const rows = await sql(`select account_id, university_id, owner_status, verified from public.organizations where account_id in (${[orgA, orgB, orgAway, orgNoRow].map((o) => lit(o.id)).join(", ")})`);
    const of = (o) => rows.find((r) => r.account_id === o.id);
    expect(of(orgA)?.owner_status === "none" && of(orgA).verified === false && of(orgA).university_id === TX, JSON.stringify(of(orgA)));
    expect(of(orgAway)?.university_id === AWAY.id, JSON.stringify(of(orgAway)));
    expect(!of(orgNoRow), "the account whose name was taken has an organization");
  });

  // --- Without 87: what production has today --------------------------------------------------------------------------------------
  await check("without 87 the apps' search answers that there is none (they take the username instead), and the closed account reads no student and no student's photo", async () => {
    expect((await searchOrganizationOwners(orgA.c, T)) === null, "a search answered before 87");
    const read = await orgA.c.from("profiles").select("id").in("id", [P.max.id, P.maya.id]);
    expect(!read.error && read.data.length === 0, read.error?.message ?? "it reads students' profiles");
    expect(!(await signs(orgA, maxPhoto)), "it gets a student's photo signed");
    expect(await signs(P.ana, maxPhoto), "a student does not get a student's photo signed");
  });

  // --- 87 on staging, as production takes it -------------------------------------------------------------------------------------
  await check(`${MIGRATION} applies on its own and is recorded; the search is for signed-in callers only and its table is closed to the API`, async () => {
    const t0 = Date.now();
    await apply();
    console.log(`    applied in ${Date.now() - t0 - 4000} ms`);
    expect(await applied(MIGRATION), "not recorded");
    const grants = (await sql(`select
      has_function_privilege('authenticated', 'public.organization_owner_search(text)', 'execute') as signed_in,
      has_function_privilege('anon', 'public.organization_owner_search(text)', 'execute') as signed_out,
      has_function_privilege('anon', 'public.organization_owner_photo_visible(uuid, text)', 'execute') as photo_signed_out,
      has_table_privilege('authenticated', 'public.organization_owner_searches', 'select') as table_signed_in,
      (select relrowsecurity from pg_class where oid = 'public.organization_owner_searches'::regclass) as rls`))[0];
    expect(grants.signed_in && !grants.signed_out && !grants.photo_signed_out && !grants.table_signed_in && grants.rls, JSON.stringify(grants));
    for (const who of [orgA, P.ana]) expect((await who.c.from("organization_owner_searches").select("*")).error, "the table answers through the API");
    expect((await createClient(URL_, ANON, opts).rpc("organization_owner_search", { p_query: T })).error, "signed out, the search answered");
  });

  let found;
  await check("an exact username comes first, then usernames that start with what was typed; each match is its id, name, username and photo's address and nothing else", async () => {
    found = await searchOrganizationOwners(orgA.c, `@${T}MAX`);
    expect(JSON.stringify(names(found)) === JSON.stringify([`${T}max`, `${T}maxine`]), JSON.stringify(names(found)));
    const raw = await orgA.c.rpc("organization_owner_search", { p_query: `${T}max` });
    expect(!raw.error && raw.data.every((r) => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(["avatar_url", "full_name", "id", "username"])), raw.error?.message ?? JSON.stringify(raw.data.map((r) => Object.keys(r))));
    expect(found[0].id === P.max.id && found[0].full_name === "Max Rehearsal" && found[0].avatar_url === maxPhoto, JSON.stringify(found[0]));
    expect(!/@|txstate|gmail/.test(JSON.stringify(raw.data).replace(maxPhoto, "")), "a match carries an address");
  });
  await check("a photo opens for the people a search handed to this account and for nothing else: not a person it was not shown, not their post's photo, not another file of theirs, not for another organization account", async () => {
    const link = await signUpload(orgA.c, uploadPathOf(maxPhoto));
    expect(link && (await fetch(link)).status === 200, "the photo of a person it was shown stays closed");
    expect(!(await signs(orgA, mayaPhoto)), "the photo of a person it was never shown opens");
    expect(!(await signs(orgA, maxPost)), "a post's photo of someone it was shown opens");
    expect(!(await signs(orgA, maxOld)), "a file in their folder that is not their photo opens");
    expect(!(await signs(orgB, maxPhoto)), "another organization account, which searched for nobody, gets it");
    expect(await signs(P.ana, maxPhoto), "a student no longer gets a student's photo");
  });
  await check("the people it was shown stay as closed as before in everything else: profile, classes, posts, hometown and high school, people to follow", async () => {
    const profiles = await orgA.c.from("profiles").select("id");
    expect(!profiles.error && profiles.data.length === 1 && profiles.data[0].id === orgA.id, profiles.error?.message ?? `it reads ${profiles.data.length} profiles`);
    for (const [table, column] of [["profile_classes", "user_id"], ["feed_posts", "author_id"]]) {
      const rows = await orgA.c.from(table).select("*").eq(column, P.max.id);
      expect(rows.error || rows.data.length === 0, `${table}: it reads ${rows.data?.length} rows of a person it was shown`);
    }
    expect((await sql(`select count(*)::int as n from public.profile_classes where user_id = ${lit(P.max.id)}`))[0].n === 1 && (await sql(`select count(*)::int as n from public.feed_posts where author_id = ${lit(P.max.id)}`))[0].n === 1, "there was nothing to hide");
    const background = await orgA.c.rpc("shown_background", { p_user: P.max.id });
    expect(background.error || background.data === null || JSON.stringify(background.data) === "{}" || (background.data.hometown == null && background.data.high_school == null), JSON.stringify(background.data));
    const follow = await orgA.c.rpc("people_to_follow", { p_limit: 5 });
    expect(follow.error || follow.data.length === 0, "people to follow answered a closed organization account");
  });

  await check("from the start of a name and from a later word of it; six at most; the middle of a word, a wildcard and one character find nobody, and fewer than two characters are not counted", async () => {
    expect(JSON.stringify(names(await searchOrganizationOwners(orgA.c, NAME))) === JSON.stringify([`zz${run}nia`]), "the start of a name");
    expect(JSON.stringify(names(await searchOrganizationOwners(orgA.c, WORD.toUpperCase()))) === JSON.stringify([`yy${run}tom`]), "a later word of a name");
    const six = await searchOrganizationOwners(orgA.c, T);
    expect(JSON.stringify(names(six)) === JSON.stringify(["ana", "max", "maxine", "maya", "p1", "p2"].map((k) => `${T}${k}`)), JSON.stringify(names(six)));
    expect((await searchOrganizationOwners(orgA.c, `s${run}`)).length === 0, "the middle of a username matched");
    for (const typed of ["%%", "__", `${T}%`]) expect((await orgA.c.rpc("organization_owner_search", { p_query: typed })).data?.length === 0, `"${typed}" matched`);
    const before = await val(`select hour_searches from public.organization_owner_searches where account_id = ${lit(orgA.id)}`);
    const one = await orgA.c.rpc("organization_owner_search", { p_query: "o" });
    expect(!one.error && one.data.length === 0, one.error?.message ?? "one character found someone");
    expect((await val(`select hour_searches from public.organization_owner_searches where account_id = ${lit(orgA.id)}`)) === before, "one character was counted");
  });

  await check("left out on its own campus: an unconfirmed student and another organization", async () => {
    const byName = names(await searchOrganizationOwners(orgA.c, NAME));
    expect(!byName.includes(`${T}late`) && byName.length === 1, `found by name: ${JSON.stringify(byName)}`);
    expect((await searchOrganizationOwners(orgA.c, `${T}late`)).length === 0, "an unconfirmed student was found by their whole username");
    expect((await searchOrganizationOwners(orgA.c, `${NAME} chess`)).length === 0, "another organization was found");
  });
  await check("nobody of another campus is found by name: a student there not even by their whole username, a member of staff only by theirs", async () => {
    for (const typed of [`${T}away`, `${T}awa`, `${NAME} away`]) expect((await searchOrganizationOwners(orgA.c, typed)).length === 0, `a student of another campus was found by "${typed}"`);
    for (const typed of [`${T}sta`, `${NAME} staff`, `${T}staf`]) expect((await searchOrganizationOwners(orgA.c, typed)).length === 0, `staff of another campus were found by "${typed}"`);
    expect(JSON.stringify(names(await searchOrganizationOwners(orgA.c, `${T}staff`))) === JSON.stringify([`${T}staff`]), "staff of another campus were not found by their whole username");
  });
  await check("the campus cannot be moved: not through the account's own details, not through its profile; and an organization of the other campus finds that campus's people and none of this one's", async () => {
    await saveOrganizationAccount(orgA.c, { universityId: AWAY.id, description: `Rehearsal ${run}` });
    await orgA.c.from("profiles").update({ university_id: AWAY.id }).eq("id", orgA.id);
    const where = (await sql(`select o.university_id as o, p.university_id as p from public.organizations o join public.profiles p on p.id = o.account_id where o.account_id = ${lit(orgA.id)}`))[0];
    expect(where.o === TX && where.p === TX, JSON.stringify(where));
    expect((await searchOrganizationOwners(orgA.c, `${T}away`)).length === 0, "the other campus's student is found after trying to move");
    expect(JSON.stringify(names(await searchOrganizationOwners(orgAway.c, T))) === JSON.stringify([`${T}away`, `${T}staff`]), JSON.stringify(names(await searchOrganizationOwners(orgAway.c, T))));
    expect((await searchOrganizationOwners(orgAway.c, `${T}max`)).length === 0, "an organization of the other campus found this campus's student");
  });
  await check("an account whose organization does not exist yet searches nobody, whichever campus its profile names; one whose address is not confirmed cannot sign in at all", async () => {
    let message = "";
    try { await searchOrganizationOwners(orgNoRow.c, T); } catch (e) { message = e.message; }
    expect(/Finish your organization/.test(message), message || "it answered");
    expect((await val(`select count(*)::int from public.organization_owner_searches where account_id = ${lit(orgNoRow.id)}`)) === 0, "the refused search left a row");
    expect(!orgLate.signedIn, "an unconfirmed organization account signed in");
  });
  await check("a student is refused the search in the function's own words", async () => {
    let message = "";
    try { await searchOrganizationOwners(P.ana.c, T); } catch (e) { message = e.message; }
    expect(/Only an organization account/.test(message), message || "a student searched");
  });

  await check("a day later the photos close again, until a search hands the person out anew", async () => {
    await sql(`update public.organization_owner_searches set shown_at = now() - interval '25 hours' where account_id = ${lit(orgA.id)}`);
    expect(!(await signs(orgA, maxPhoto)), "still open a day later");
    await searchOrganizationOwners(orgA.c, `${T}maya`);
    expect((await signs(orgA, mayaPhoto)) && !(await signs(orgA, maxPhoto)), "the list of a day ago was kept");
  });

  await check("thirty searches an hour, really made, then a refusal the apps read as the limit and that is not counted; the next hour opens again; a hundred a day", async () => {
    for (let i = 1; i <= 30; i++) {
      const r = await orgB.c.rpc("organization_owner_search", { p_query: `${T}max` });
      if (r.error) throw new Error(`search ${i} was refused: ${r.error.message}`);
    }
    let refusal = null;
    try { await searchOrganizationOwners(orgB.c, `${T}max`); } catch (e) { refusal = e; }
    expect(refusal && isOwnerSearchLimit(refusal) && /searched many times/.test(refusal.message), refusal?.message ?? "the thirty-first answered");
    expect((await val(`select hour_searches from public.organization_owner_searches where account_id = ${lit(orgB.id)}`)) === 30, "a refused search was counted");
    await sql(`update public.organization_owner_searches set hour_start = now() - interval '61 minutes' where account_id = ${lit(orgB.id)}`);
    expect((await searchOrganizationOwners(orgB.c, `${T}max`)).length === 2, "still refused an hour later");
    await sql(`update public.organization_owner_searches set day_searches = 100, hour_searches = 0 where account_id = ${lit(orgB.id)}`);
    refusal = null;
    try { await searchOrganizationOwners(orgB.c, `${T}max`); } catch (e) { refusal = e; }
    expect(refusal && isOwnerSearchLimit(refusal), refusal?.message ?? "past a hundred in a day it answered");
  });

  // --- The sign-up's own use of it ---------------------------------------------------------------------------------------------
  const invitations = () => val(`select count(*)::int from public.notifications where user_id = ${lit(P.max.id)} and data ->> 'event' = 'organization_owner_invite'`);
  await check("keeping the pick and the step in the account's metadata asks nobody: the organization still has no owner, and a fresh sign-in reads both back", async () => {
    await saveOrganizationProgress(orgA.c, { owner: `${T}max` });
    await saveOrganizationProgress(orgA.c, { step: "details" });
    const state = await getOrganizationAccount(orgA.c);
    expect(state.organization.owner_status === "none" && state.owner === null && !organizationSubmitted(state), JSON.stringify(state.organization.owner_status));
    expect((await invitations()) === 0, "the person picked was told before the sign-up was submitted");
    const again = createClient(URL_, ANON, opts);
    const s = await again.auth.signInWithPassword({ email: orgA.email, password: orgA.password });
    if (s.error) throw new Error(s.error.message);
    const kept = organizationProgressOf(s.data.user.user_metadata);
    expect(kept.step === "details" && kept.owner === `${T}max`, JSON.stringify(kept));
  });
  await check("submitting names the person by the username the search returned: they are asked once, the account's state says so, and their photo stays open as its owner's", async () => {
    const named = await setOrganizationAccountOwner(orgA.c, found[0].username);
    expect(named.owner_id === P.max.id && named.owner_status === "invited", JSON.stringify(named));
    const state = await getOrganizationAccount(orgA.c);
    expect(organizationSubmitted(state) && state.owner.username === `${T}max` && state.owner.avatar_url === maxPhoto && state.open === false, JSON.stringify(state.owner));
    expect((await invitations()) === 1, `the owner was told ${await invitations()} times`);
    await sql(`update public.organization_owner_searches set shown = '{}' where account_id = ${lit(orgA.id)}`);
    expect(await signs(orgA, maxPhoto), "its named owner's photo is closed");
    expect(!(await signs(orgA, maxPost)), "its named owner's post photo opens");
  });

  // --- The rollback, and 87 again ------------------------------------------------------------------------------------------------
  await check("the rollback leaves the schema as it was, object by object, and drops the record; the apps are told there is no search again, and a student still gets a student's photo", async () => {
    await rollBack();
    const changed = diffCatalogs(original, await catalog(sql));
    expect(changed.length === 0, changed.slice(0, 8).join("; "));
    expect(!(await applied(MIGRATION)), "still recorded");
    expect((await searchOrganizationOwners(orgA.c, T)) === null, "the search still answers");
    expect(await signs(P.ana, maxPhoto), "a student's photo closed for students");
  });
  await check("87 applies again; the search answers again", async () => {
    await apply();
    expect(names(await searchOrganizationOwners(orgA.c, `${T}maxine`)).join() === `${T}maxine`, "not applied");
  });
} finally {
  // --- Cleanup -----------------------------------------------------------------------------------------------------------------
  await check("everything made is deleted, the made-up domain is closed, and every table's row count is as at the start", async () => {
    const ours = accounts.map(lit).join(", ") || "null";
    if (files.length) await admin.storage.from("uploads").remove(files.filter(Boolean));
    await sql(`delete from public.feed_posts where author_id in (${ours})`);
    await sql(`delete from public.organizations where account_id in (${ours})`);
    await sql(`delete from public.staff where user_id in (${ours})`);
    if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
    // The audit logs are append-only: this run's rows stay, and are counted so the comparison allows for them.
    const logs = {};
    for (const log of ["staff_audit_log", "audit_log"]) {
      if (await val(`select to_regclass('public.${log}') is not null`)) logs[log] = await val(`select count(*)::int from public.${log} where actor_id in (${ours}) or target_id in (${ours})`);
    }
    for (const id of accounts) await admin.auth.admin.deleteUser(id);
    await sql(`update public.universities set email_domain = null where id = ${lit(AWAY.id)} and email_domain = ${lit(AWAY_DOMAIN)}`);
    await sleep(2000);
    const after = await counts();
    const expected = { ...baseline };
    for (const [log, n] of Object.entries(logs)) expected[log] = baseline[log] + n;
    // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds
    // 87's row while it is applied, and its table of searches exists only then (its rows went with the accounts).
    const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations", "organization_owner_searches"];
    const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
    console.log(`    ${Object.values(logs).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
    expect((await val(`select count(*)::int from public.universities where email_domain = ${lit(AWAY_DOMAIN)}`)) === 0, "the made-up domain is still open");
    expect(after.organization_owner_searches === undefined || after.organization_owner_searches === 0, "rows of searches were left behind");
    expect(drift.length === 0, drift.join(", "));
  });
}
if (RESTORE) {
  await check("87 rolled back: staging's schema is as it started", async () => {
    await rollBack();
    const changed = diffCatalogs(original, await catalog(sql));
    expect(changed.length === 0, changed.slice(0, 8).join("; "));
  });
}
console.log(`  87 is ${(await applied(MIGRATION)) ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} an organization account's search for its owner on staging: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
