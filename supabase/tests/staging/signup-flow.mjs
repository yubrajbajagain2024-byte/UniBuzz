// The sign-up flow (migration 84) on the staging project, through the real Supabase stack the apps use: Auth (the
// sign-up trigger makes the profile from the account's metadata, and the address is confirmed by the code in the
// email), the REST API, and the apps' own queries for every read and write. Never runs against production: it refuses
// production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> [MAILTRAP_API_TOKEN=… MAILTRAP_SANDBOX_ID=…] node supabase/tests/staging/signup-flow.mjs [--restore]
//
// First 84 on its own (the file and its public._migrations row, as db:setup records them). Then one student signs up
// as the apps do and confirms with the emailed code: that one email is sent only while staging's mail is caught by a
// sandbox (scripts/mail-sandbox.mjs), after its turn, and only when the project's "Confirm signup" email prints the
// code (scripts/signup-code-email.mjs); otherwise the step is reported as skipped and the account is made with the
// admin API, as every other account here is (confirmed, no email sent). Then the steps: major and class year, a course
// picked from the catalog and saved as the profile's "Add a class" form saves it, hometown and high school with their
// switches, people and organizations to follow with why, the section's group chat (a classmate in it once, another
// section another chat, the semester's end run for a semester nobody else on staging has, the daily job's schedule),
// finishing, and what a signed-out caller and another account reach. Everything made is deleted at the end and every
// table's row count compared with the start. With --restore, 84 is rolled back afterwards and the schema compared
// with the start, object by object, so staging ends as it started. It needs migrations 82 and 83 on staging first
// (production has both), and refuses without them.
import fs from "node:fs";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { caughtMail, mailSandbox, mailTurn } from "../../../scripts/mail-sandbox.mjs";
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
const MIGRATION = "20261218000000_signup_flow.sql";
const ROLLBACK = "supabase/rollbacks/20261218000000_signup_flow.down.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { confirmSignUp, finishOnboarding, followOrganization, getMyBackground, getOnboardingState, getShownBackground, listOrganizationsToFollow, listPeopleToFollow, saveBackground, searchCourseCatalog, setAcademicRole, signUpMember, getTermSystem } = await S("queries/onboarding.ts");
const { classTitleFromCatalog, currentTermFor, finishProfilePrompt, followReason, organizationReason, shownBackgroundOf, signUpMetadata } = await S("onboarding.ts");
const { addProfileClass, listProfileClasses, updateProfileClass } = await S("queries/profile-page.ts");
const { getConversation, listConversations, listMessages, sendMessage } = await S("queries/messages.ts");
const { updateProfileSettings } = await S("queries/profiles.ts");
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

let failures = 0, passes = 0, skips = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 500)}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((r) => r.relname);
  return Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
}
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
console.log(`Staging project ${project.name} (${REF}): the sign-up flow (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

if ((await sql("select name from public._migrations")).some((r) => r.name === MIGRATION)) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
// 84 asks 82's explore_side_ok() and stands on 83 in the file order: both are on production, and staging must have them.
if (!(await val("select to_regprocedure('public.explore_side_ok()') is not null and to_regprocedure('public.buzz_v2_account_ok(uuid)') is not null"))) {
  throw new Error("Staging lacks migration 82 or 83: apply 83, then 82, each alone (supabase/CLAUDE.md, \"Production\"), and roll them back after 84.");
}
const schemaBefore = await catalog(sql);
const baseline = await counts();
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const CAMPUS = await val(`select name from public.universities where id = ${lit(TX)}`);

await check("84 applies on its own; nobody already on staging is sent back through the flow", async () => {
  const people = await val("select count(*)::int from public.profiles");
  await apply();
  expect((await val("select count(*)::int from public.profiles where onboarded_at is null")) === 0, "an account from before the migration has the flow open");
  expect((await val("select count(*)::int from public.profiles")) === people, "the number of profiles changed");
  expect((await val(`select term_system from public.universities where id = ${lit(TX)}`)) === "semester", "the campus is not a semester school");
});

// --- People --------------------------------------------------------------------------------------------------------------------
const password = () => `Sf-${run}-${Math.random().toString(36).slice(2, 10)}!`;
const signedIn = async (email, pass) => {
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password: pass });
  if (s.error) throw new Error(s.error.message);
  return c;
};
/** An account made with the admin API (confirmed, no email sent), with the metadata the sign-up form sends unless `meta` says otherwise. */
async function account(name, { professor = false, meta } = {}) {
  const email = `st-flow-${run}-${name}@txstate.edu`;
  const pass = password();
  const { data, error } = await admin.auth.admin.createUser({ email, password: pass, email_confirm: true, user_metadata: meta ?? signUpMetadata({ firstName: `${name[0].toUpperCase()}${name.slice(1)}`, lastName: "Rehearsal", role: professor ? "professor" : "student" }) });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  return { id: data.user.id, email, c: await signedIn(email, pass) };
}
const profile = async (id) => (await sql(`select role, academic_role, full_name, university_id, program, graduation_year, start_year, onboarded_at from public.profiles where id = ${lit(id)}`))[0];
/** What the people around `me` have on their profiles: written as the database's owner, as a seed is. */
const study = (id, { program = null, year = null, classes = "friends" }) =>
  sql(`begin; select set_config('app.role_change', 'on', true); update public.profiles set program = ${lit(program)}, graduation_year = ${year ?? "null"}, classes_visibility = ${lit(classes)} where id = ${lit(id)}; commit;`);

// --- Sign-up: the account, the code, the profile ---------------------------------------------------------------------------------
const MAJOR = "Marine Geochemistry";
const YEAR = 2030;
const TERM = currentTermFor("semester");
const mail = await mailSandbox({ ref: REF, token: TOKEN });
const printsCode = /\{\{\s*\.Token\s*\}\}/.test(String((await mgmt("GET", `/v1/projects/${REF}/config/auth`)).mailer_templates_confirmation_content ?? ""));
const canRead = Boolean(process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_SANDBOX_ID);
const why = !mail.ok ? mail.why : !printsCode ? 'the project\'s "Confirm signup" email does not print the code (scripts/signup-code-email.mjs --apply)' : !canRead ? "the caught email cannot be read (MAILTRAP_API_TOKEN, MAILTRAP_SANDBOX_ID)" : null;
const turn = why ? { ok: false, why } : await mailTurn();
let me;
const SIGN_UP = "a student signs up as the apps do: nothing is signed in until the emailed code is typed, and a wrong code is refused";
if (!turn.ok) {
  skip(SIGN_UP, turn.why);
  me = await account("me");
} else await check(SIGN_UP, async () => {
  const email = `st-flow-${run}-me@txstate.edu`;
  const pass = password();
  const c = createClient(URL_, ANON, opts);
  const at = Date.now();
  const made = await signUpMember(c, { firstName: "Mia", lastName: "Rehearsal", email, password: pass, role: "student" }, "http://localhost:3061/auth/callback?next=/welcome");
  const id = await val(`select id from auth.users where email = ${lit(email)}`);
  if (id) accounts.push(id);
  expect(made.status === "confirm" && id, `the sign-up answered ${made.status}`);
  expect((await c.auth.getSession()).data.session === null, "signed in before the address was confirmed");
  const caught = await caughtMail({ to: email, since: at });
  expect(caught?.code, caught ? "the caught email has no code standing alone" : "no email was caught for the address in 45 seconds");
  const wrong = String((Number(caught.code) + 1) % 10 ** caught.code.length).padStart(caught.code.length, "0");
  expect(await confirmSignUp(c, email, wrong).then(() => false, (e) => /code/i.test(e.message)), "a wrong code was taken");
  await confirmSignUp(c, email, caught.code);
  expect((await c.auth.getSession()).data.session?.user.id === id, "the code did not sign the person in");
  me = { id, email, c };
});
// The step above failed before the account was signed in: the rest runs on one made with the admin API.
if (!me) me = await account("me2");

await check("the profile is made from what the form sent: a student of the campus named by the address, the flow open", async () => {
  const p = await profile(me.id);
  expect(p.role === "student" && p.academic_role === "student" && p.university_id === TX && p.onboarded_at === null && / Rehearsal$/.test(p.full_name), JSON.stringify(p));
  const state = await getOnboardingState(me.c);
  expect(state.onboarded === false && state.missing.join() === "academic,courses,background,profile", JSON.stringify(state));
  expect(finishProfilePrompt(state) === null, "the Home prompt shows while the flow is open");
});

let twin, major, prof, course, town, hidden, plain;
await check("a professor's account keeps a student's permissions; an account made without the form starts finished", async () => {
  prof = await account("prof", { professor: true });
  plain = await account("plain", { meta: { full_name: "Plain Rehearsal" } });
  const [p, q] = [await profile(prof.id), await profile(plain.id)];
  expect(p.academic_role === "professor" && p.role === "student" && p.onboarded_at === null, JSON.stringify(p));
  expect(q.academic_role === "student" && q.onboarded_at !== null, JSON.stringify(q));
  expect((await setAcademicRole(prof.c, "student")) === "student" && (await setAcademicRole(prof.c, "professor")) === "professor", "the account type is not the person's to say while the flow is open");
});

// --- Step 3: academic ---------------------------------------------------------------------------------------------------------------
await check("academic: the major, the class year and the year started are saved", async () => {
  await updateProfileSettings(me.c, me.id, { program: MAJOR, graduationYear: YEAR, startYear: YEAR - 4 });
  const p = await profile(me.id);
  expect(p.program === MAJOR && p.graduation_year === YEAR && p.start_year === YEAR - 4 && p.onboarded_at === null, JSON.stringify(p));
  expect((await getOnboardingState(me.c)).missing.join() === "courses,background,profile", "the academic step still counts as empty");
});

// --- Step 4: courses ----------------------------------------------------------------------------------------------------------------
const COURSES = [{ code: "MGEO 3358", title: "Ocean Chemistry" }, { code: "MGEO 2471", title: "Sediments I" }, { code: "MGEO 1428", title: "Foundations of Marine Science" }];
await check("courses: the catalog is written by its import alone, searched by code or title, and a picked course with its section lands on the term's list and in the section's chat", async () => {
  expect((await getTermSystem(me.c, TX)) === "semester", "the term system is not read");
  expect((await searchCourseCatalog(me.c, "")).every((c) => !c.code.startsWith("MGEO")), "the rehearsal's courses are already there");
  const wrote = await me.c.from("course_catalog").insert({ university_id: TX, code: "MGEO 9999", title: "Mine" });
  expect(wrote.error, "a student wrote to the catalog");
  const imported = await val(`select public.course_catalog_import(${lit(TX)}::uuid, ${lit(JSON.stringify(COURSES))}::jsonb, false)`);
  expect(imported.saved === 3, JSON.stringify(imported));
  const byCode = await searchCourseCatalog(me.c, "mgeo33");
  expect(byCode.length === 1 && byCode[0].code === "MGEO 3358", JSON.stringify(byCode));
  expect((await searchCourseCatalog(me.c, "sediments")).map((c) => c.code).join() === "MGEO 2471", "the title is not searched");
  // As the step saves it, with the profile's "Add a class" form: the code and the name the catalog filled in, and the section the person typed.
  await addProfileClass(me.c, me.id, { term: TERM, code: byCode[0].code, title: classTitleFromCatalog(byCode[0].title), section: "001" });
  const mine = await listProfileClasses(me.c, me.id);
  expect(mine.length === 1 && mine[0].code === "MGEO 3358" && mine[0].term === TERM && mine[0].title === "Ocean Chemistry" && mine[0].section === "001", JSON.stringify(mine));
  // The section put the student in its group chat, named as the database names it.
  expect(mine[0].course_group_id, "the class joined no chat");
  const chat = (await sql(`select v.name, (select count(*)::int from public.conversation_members m where m.conversation_id = v.id and m.user_id = ${lit(me.id)}) as member from public.course_groups g join public.conversations v on v.id = g.conversation_id where g.id = ${lit(mine[0].course_group_id)}`))[0];
  expect(chat && chat.name === `MGEO 3358-001 · ${TERM}` && chat.member === 1, JSON.stringify(chat));
  expect((await getOnboardingState(me.c)).missing.join() === "background,profile", "the courses step still counts as empty");
});

// --- Step 5: background -------------------------------------------------------------------------------------------------------------
await check("background: hometown and high school are suggestions-only until switched on, each on its own; the table is closed to the API", async () => {
  twin = await account("twin");
  const none = await getMyBackground(me.c);
  expect(none.hometown === null && none.highSchoolVisible === false && none.hometownVisible === false, JSON.stringify(none));
  const saved = await saveBackground(me.c, { ...none, highSchool: "Westlake High School", hometown: "Austin, TX" });
  expect(saved.highSchool === "Westlake High School" && saved.hometown === "Austin, TX" && !saved.highSchoolVisible && !saved.hometownVisible, JSON.stringify(saved));
  const others = await getShownBackground(twin.c, me.id);
  expect(others.highSchool === null && others.hometown === null, "a suggestions-only field is shown to someone else: " + JSON.stringify(others));
  const own = shownBackgroundOf(await getMyBackground(me.c));
  expect(own.highSchool === null && own.hometown === null, "the owner's own profile shows what they kept for suggestions");
  await saveBackground(me.c, { ...saved, hometownVisible: true });
  const now = await getShownBackground(twin.c, me.id);
  expect(now.hometown === "Austin, TX" && now.highSchool === null, JSON.stringify(now));
  for (const c of [me.c, twin.c, createClient(URL_, ANON, opts)]) {
    const direct = await c.from("profile_background").select("*");
    expect(direct.error || (direct.data ?? []).length === 0, "profile_background is read through the API");
  }
  expect((await getOnboardingState(me.c)).missing.join() === "profile", "the background step still counts as empty");
});

// --- People to follow ---------------------------------------------------------------------------------------------------------------
let people;
const mineOnly = (list) => list.filter((r) => accounts.includes(r.id));
await check("people to follow: same class year first, then major, then shared courses, then hometown, and each says why", async () => {
  [major, course, town, hidden] = [await account("major"), await account("course"), await account("town"), await account("hidden")];
  await study(twin.id, { program: `B.S. in ${MAJOR}`, year: YEAR });
  await study(major.id, { program: MAJOR.toLowerCase(), year: YEAR - 1 });
  await study(prof.id, { program: `Department of ${MAJOR}` });
  await study(course.id, { classes: "public" });
  await addProfileClass(course.c, course.id, { term: TERM, code: "MGEO 3358" });
  await saveBackground(town.c, { highSchool: null, hometown: "Austin, Texas", highSchoolVisible: false, hometownVisible: true });
  await saveBackground(hidden.c, { highSchool: null, hometown: "Austin", highSchoolVisible: false, hometownVisible: false });
  people = mineOnly(await listPeopleToFollow(me.c, 60));
  const name = (id) => Object.entries({ twin, major, prof, course, town, hidden, plain }).find(([, a]) => a.id === id)?.[0] ?? id;
  const order = people.map((p) => name(p.id)).join(" > ");
  const at = (a) => people.findIndex((p) => p.id === a.id);
  for (const a of [twin, major, prof, course, town, hidden]) expect(at(a) >= 0, `${name(a.id)} is not suggested: ${order}`);
  expect(at(twin) === 0 && Math.max(at(major), at(prof)) < at(course) && at(course) < Math.min(at(town), at(hidden)), order);
  expect(at(plain) < 0 || at(plain) > Math.max(at(town), at(hidden)), "someone who shares nothing is ranked above someone who does: " + order);
  const reason = (a) => followReason(people[at(a)], CAMPUS);
  expect(reason(twin) === `Class of ${YEAR} · B.S. in ${MAJOR}`, reason(twin));
  expect(reason(major) === MAJOR.toLowerCase(), reason(major));
  expect(reason(prof) === `Professor (self-reported) · Department of ${MAJOR}`, reason(prof));
  expect(reason(course) === "MGEO 3358", reason(course));
  expect(reason(town) === "From Austin, Texas", reason(town));
  expect(people[at(hidden)].hometown === null && people[at(hidden)].sameHometown === false && reason(hidden) === `At ${CAMPUS}`, "a suggestions-only hometown is named: " + reason(hidden));
  expect(!people.some((p) => p.id === me.id), "the caller is suggested to themselves");
});
await check("people to follow: someone followed leaves the list", async () => {
  await followUser(me.c, me.id, twin.id);
  expect(!mineOnly(await listPeopleToFollow(me.c, 60)).some((p) => p.id === twin.id), "the person followed is still suggested");
});

// --- Organizations to follow --------------------------------------------------------------------------------------------------------
const O = {};
await check("organizations to follow: the major's department first, then the class year, the hometown, the high school, and each says why", async () => {
  const org = async (key, name, kind, description, status = "active") => {
    O[key] = await val(`insert into public.organizations (university_id, name, kind, description, verified, status) values (${lit(TX)}, ${lit(`${name} ${run}`)}, ${lit(kind)}, ${lit(description)}, false, ${lit(status)}) returning id`);
  };
  await org("dept", `Department of ${MAJOR}`, "department", "Advising, labs and news for majors.");
  await org("council", "Rehearsal Class Council", "organization", `Events for the Class of ${YEAR}.`);
  await org("austin", "Rehearsal Bobcats", "club", "Rides home and meetups for students from the Austin area.");
  await org("alumni", "Rehearsal Chaps", "club", "Westlake graduates on campus.");
  await org("hidden", `${MAJOR} Mentors`, "club", MAJOR, "hidden");
  const mine = (await listOrganizationsToFollow(me.c, 50)).filter((o) => Object.values(O).includes(o.id));
  const key = (id) => Object.keys(O).find((k) => O[k] === id);
  const order = mine.map((o) => `${key(o.id)}:${o.reason ?? "-"}`).join(" > ");
  expect(order === "dept:major > council:class > austin:hometown > alumni:high_school", order);
  const said = mine.map((o) => organizationReason(o, { program: MAJOR, graduationYear: YEAR, academicRole: "student" }, CAMPUS));
  expect(said.join(" | ") === `Matches your major: ${MAJOR} | For the Class of ${YEAR} | Matches your hometown | Matches your high school`, said.join(" | "));
  await followOrganization(me.c, me.id, O.dept);
  expect(!(await listOrganizationsToFollow(me.c, 50)).some((o) => o.id === O.dept), "the organization followed is still suggested");
});

// --- The section's chat, and the semester's end --------------------------------------------------------------------------------------
// A semester nobody on staging has: the day after its end is run for it alone, so no other session's chat is touched.
const FAR = "Fall 2098";
const MEETINGS = [{ days: ["wed", "mon"], start: "10:00", end: "10:50" }, { days: ["fri"], start: "13:00", end: "14:15" }];
const membersOf = async (conversationId) => (await sql(`select user_id from public.conversation_members where conversation_id = ${lit(conversationId)}`)).map((r) => r.user_id).sort();
const chatOf = async (classId) => (await sql(`select g.id, g.conversation_id, v.name from public.profile_classes c join public.course_groups g on g.id = c.course_group_id join public.conversations v on v.id = g.conversation_id where c.id = ${lit(classId)}`))[0];
const told = (id, dedupe) => val(`select count(*)::int from public.notifications where user_id = ${lit(id)} and data ->> 'dedupe' = ${lit(dedupe)}`);
let mate, mateClass, myClass, chat;
await check("class chats: a class without a section is in no chat; a classmate who gives the same section is in the same chat, once each, with the days, time and room the form took, and nobody outside reads it", async () => {
  mate = await account("mate");
  myClass = (await listProfileClasses(me.c, me.id)).find((c) => c.code === "MGEO 3358" && c.term === TERM);
  chat = await chatOf(myClass.id);
  mateClass = await addProfileClass(mate.c, mate.id, { term: TERM, code: "mgeo3358", title: "Ocean Chemistry", meetings: MEETINGS, location: "Derrick Hall 240" });
  expect(mateClass.code === "MGEO 3358" && mateClass.section === null && mateClass.course_group_id === null, "a class without a section joined a chat: " + JSON.stringify(mateClass));
  mateClass = await updateProfileClass(mate.c, mateClass.id, { term: TERM, code: "MGEO 3358", title: "Ocean Chemistry", section: "001", meetings: MEETINGS, location: "Derrick Hall 240" });
  const [first, second] = mateClass.meetings;
  expect(mateClass.term === TERM && mateClass.section === "001" && mateClass.location === "Derrick Hall 240" && first.days.join() === "mon,wed" && first.start === "10:00" && first.end === "10:50" && second.days.join() === "fri" && second.start === "13:00" && second.end === "14:15", "the form's fields were not kept: " + JSON.stringify(mateClass));
  expect(mateClass.course_group_id === myClass.course_group_id, "the same university, semester, course and section made two chats");
  expect((await membersOf(chat.conversation_id)).join() === [me.id, mate.id].sort().join(), "the chat's members are not the two classmates, once each");
  const theirs = (await listConversations(mate.c, mate.id)).filter((c) => c.id === chat.conversation_id);
  expect(theirs.length === 1 && theirs[0].name === `MGEO 3358-001 · ${TERM}`, "the classmate's Messages does not list the chat once: " + JSON.stringify(theirs.map((c) => c.name)));
  expect((await getConversation(prof.c, chat.conversation_id, prof.id)) === null, "someone outside the section reads its chat");
});
await check("class chats: another section is another chat; moving there and back, saving again and adding the course twice never double a membership", async () => {
  const input = { term: TERM, code: "MGEO 3358", title: "Ocean Chemistry", meetings: MEETINGS, location: "Derrick Hall 240" };
  const moved = await updateProfileClass(mate.c, mateClass.id, { ...input, section: "002" });
  const other = await chatOf(moved.id);
  expect(other && other.id !== chat.id && other.name === `MGEO 3358-002 · ${TERM}`, "another section did not get its own chat: " + JSON.stringify(other));
  expect((await membersOf(chat.conversation_id)).join() === me.id && (await membersOf(other.conversation_id)).join() === mate.id, "moving sections left the student in the old chat, or not in the new one");
  mateClass = await updateProfileClass(mate.c, mateClass.id, { ...input, section: "001" });
  mateClass = await updateProfileClass(mate.c, mateClass.id, { ...input, section: "001" });
  expect(mateClass.course_group_id === chat.id && (await membersOf(chat.conversation_id)).join() === [me.id, mate.id].sort().join(), "back in the first section, not in its chat once");
  expect((await val(`select count(*)::int from public.conversations where id = ${lit(other.conversation_id)}`)) === 0, "the chat nobody is left in stayed");
  expect(await addProfileClass(mate.c, mate.id, { ...input, section: "001" }).then(() => false, () => true), "the same course was added twice to one semester");
  const ours = accounts.map(lit).join(", ");
  expect((await val(`select count(*)::int from public.conversation_members m join public.course_groups g on g.conversation_id = m.conversation_id where m.user_id in (${ours})`)) === 2, "the two classmates hold more or fewer than one membership each");
});
const END = "the semester's end: on its last day the chat is still there; the day after, the chat, its members and its messages are gone, the classes stay on the profiles without a chat, this semester's chat is untouched, and nobody runs it through the API";
if ((await val(`select count(*)::int from public.course_groups where term = ${lit(FAR)}`)) > 0) skip(END, `staging already has a ${FAR} chat: not this run's to end`);
else await check(END, async () => {
  const mine = await addProfileClass(me.c, me.id, { term: FAR, code: "MGEO 2471", title: "Sediments I", section: "001" });
  const theirs = await addProfileClass(mate.c, mate.id, { term: FAR, code: "MGEO 2471", section: "001" });
  const far = await chatOf(mine.id);
  expect(far && far.name === `MGEO 2471-001 · ${FAR}` && theirs.course_group_id === far.id, "the two are not in one chat for the far semester: " + JSON.stringify(far));
  await sendMessage(me.c, { conversationId: far.conversation_id, senderId: me.id, content: "Anyone studying for the final?" });
  expect((await listMessages(mate.c, far.conversation_id)).some((m) => m.content === "Anyone studying for the final?"), "the classmate does not read the chat's message");
  for (const args of [undefined, { p_today: "2099-01-01", p_term: FAR }]) expect((await me.c.rpc("course_groups_rollover", args)).error, "a student ran the cleanup");
  expect((await val(`select count(*)::int from public.conversations where id = ${lit(far.conversation_id)}`)) === 1, "a student's call removed the chat");
  // The semester's last day: told once that it is ending, and everything still there.
  await sql(`select public.course_groups_rollover(public.term_end(${lit(FAR)}), ${lit(FAR)})`);
  expect((await membersOf(far.conversation_id)).length === 2 && (await val(`select count(*)::int from public.messages where conversation_id = ${lit(far.conversation_id)}`)) >= 1, "the chat went before the semester ended");
  expect((await told(me.id, `course_end:${far.id}`)) === 1 && (await told(mate.id, `course_end:${far.id}`)) === 1, "the members were not told once that the chat is ending");
  // The day after: what the daily job does on that day, for this semester alone.
  await sql(`select public.course_groups_rollover(public.term_end(${lit(FAR)}) + 1, ${lit(FAR)})`);
  const left = (await sql(`select (select count(*)::int from public.course_groups where term = ${lit(FAR)}) as groups, (select count(*)::int from public.conversations where id = ${lit(far.conversation_id)}) as chats, (select count(*)::int from public.conversation_members where conversation_id = ${lit(far.conversation_id)}) as members, (select count(*)::int from public.messages where conversation_id = ${lit(far.conversation_id)}) as messages`))[0];
  expect(left.groups === 0 && left.chats === 0 && left.members === 0 && left.messages === 0, "something of the ended semester's chat is left: " + JSON.stringify(left));
  const kept = (await listProfileClasses(me.c, me.id)).find((c) => c.id === mine.id);
  expect(kept && kept.code === "MGEO 2471" && kept.section === "001" && kept.course_group_id === null, "the class did not stay as history without a chat: " + JSON.stringify(kept));
  expect((await told(me.id, `course_term_over:${FAR}`)) === 1 && (await told(mate.id, `course_term_over:${FAR}`)) === 1, "the members were not told once that the chats ended");
  expect((await membersOf(chat.conversation_id)).join() === [me.id, mate.id].sort().join(), "this semester's chat was touched");
  const list = (await listConversations(me.c, me.id)).map((c) => c.id);
  expect(list.includes(chat.conversation_id) && !list.includes(far.conversation_id), "Messages still lists the ended chat, or lost this semester's");
});
await check("the daily job that ends them is scheduled on staging: course-groups-rollover, every day at 09:15 UTC, calling the cleanup bare", async () => {
  expect(await val("select to_regclass('cron.job') is not null"), "pg_cron is not on staging");
  const job = (await sql("select jobid, schedule, command, active from cron.job where jobname = 'course-groups-rollover'"))[0];
  expect(job && job.schedule === "15 9 * * *" && job.command === "select public.course_groups_rollover()" && job.active === true, "the job is not scheduled as migration 24 schedules it: " + JSON.stringify(job ?? null));
  const runs = await sql(`select status, to_char(start_time at time zone 'utc', 'YYYY-MM-DD HH24:MI') as at from cron.job_run_details where jobid = ${job.jobid} order by start_time desc limit 3`);
  console.log(`    its last runs: ${runs.length ? runs.map((r) => `${r.at} UTC ${r.status}`).join(", ") : "none kept"}`);
  expect(runs.every((r) => r.status === "succeeded"), "a recent run of the job did not succeed");
});

// --- Finishing, and what is left ----------------------------------------------------------------------------------------------------
await check("finishing: the flow closes once, the account type is settled, and what was skipped is asked for on Home", async () => {
  await finishOnboarding(me.c);
  const at = (await profile(me.id)).onboarded_at;
  await finishOnboarding(me.c);
  expect(at && (await profile(me.id)).onboarded_at === at, "finishing twice moved the time");
  const state = await getOnboardingState(me.c);
  const prompt = finishProfilePrompt(state);
  expect(state.onboarded === true && prompt?.step === "profile" && /a bio and a photo/.test(prompt.body), JSON.stringify([state, prompt]));
  expect(await setAcademicRole(me.c, "professor").then(() => false, () => true), "the account type changed after the flow");
  // Nor is either a profile update's to write once the flow is finished (profiles_keep_onboarding()).
  await me.c.from("profiles").update({ academic_role: "professor", onboarded_at: null }).eq("id", me.id);
  const kept = await profile(me.id);
  expect(kept.academic_role === "student" && kept.onboarded_at === at, "a profile update rewrote them: " + JSON.stringify(kept));
  await updateProfileSettings(me.c, me.id, { bio: "Here for the tide tables." });
  expect((await getOnboardingState(me.c)).missing.join() === "profile", "a bio without a photo closed the prompt"); // both are asked for
  await finishOnboarding(prof.c);
  const theirs = finishProfilePrompt(await getOnboardingState(prof.c));
  expect(theirs && !/class year/.test(theirs.body) && /the courses you teach/.test(theirs.body), JSON.stringify(theirs));
});

// --- Signed out ---------------------------------------------------------------------------------------------------------------------
await check("signed out, nothing of the flow is reachable", async () => {
  const anon = createClient(URL_, ANON, opts);
  for (const fn of ["people_to_follow", "organizations_to_follow"]) expect((await anon.rpc(fn, { p_limit: 5 })).error, `anon ran ${fn}()`);
  for (const fn of ["onboarding_state", "my_background"]) expect((await anon.rpc(fn)).error, `anon ran ${fn}()`);
  expect((await anon.rpc("shown_background", { p_user: me.id })).error, "anon ran shown_background()");
  expect((await anon.rpc("course_catalog_search", { p_q: "mgeo", p_limit: 5 })).error, "anon searched the catalog");
  const read = await anon.from("course_catalog").select("code");
  expect(read.error || (read.data ?? []).length === 0, "anon reads the catalog");
  expect((await me.c.rpc("course_catalog_import", { p_university: TX, p_courses: [], p_replace: true })).error, "a student ran the catalog's import");
});

// --- Clean up -----------------------------------------------------------------------------------------------------------------------
await check("everything made is deleted; every table's row count is as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
  const orgs = Object.values(O).map(lit).join(", ") || "null";
  await sql(`delete from public.organization_follows where organization_id in (${orgs})`);
  await sql(`delete from public.organizations where id in (${orgs})`);
  await sql(`delete from public.course_catalog where university_id = ${lit(TX)} and code in (${COURSES.map((c) => lit(c.code)).join(", ")})`);
  // A class taken off its list leaves its section's chat, and a chat nobody is left in is deleted with it.
  await sql(`delete from public.profile_classes where user_id in (${ours})`);
  if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  // The audit logs are append-only: this run's rows stay, and are counted so the comparison allows for them.
  const kept = {};
  for (const log of ["staff_audit_log", "audit_log"]) {
    if (await val(`select to_regclass('public.${log}') is not null`)) kept[log] = await val(`select count(*)::int from public.${log} where actor_id in (${ours}) or target_id in (${ours}) or target_id in (${orgs})`);
  }
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
  await sleep(2000);
  const after = await counts();
  const expected = { ...baseline, course_catalog: 0, profile_background: 0 };
  for (const [log, n] of Object.entries(kept)) expected[log] = baseline[log] + n;
  // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds 84's row while it is applied.
  const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
  const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  console.log(`    ${Object.values(kept).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
  expect(drift.length === 0, drift.join(", "));
});
if (RESTORE) {
  await check("84 rolled back: staging's schema is as it started, object by object", async () => {
    await rollBack();
    const changed = diffCatalogs(schemaBefore, await catalog(sql));
    expect(changed.length === 0, changed.slice(0, 12).join("; "));
  });
}
const recorded = (await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`)) === 1;
console.log(`  84 is ${recorded ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} the sign-up flow on staging: ${passes} passed, ${failures} failed, ${skips} skipped`);
process.exit(failures ? 1 : 0);
