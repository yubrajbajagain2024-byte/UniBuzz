// The sign-up flow (migration 84) on the website, in a browser, against a site that points at the staging project
// (never production: the accounts, organizations and catalog rows are made there and deleted at the end):
//
//   BASE=http://localhost:3061 SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> [MAILTRAP_API_TOKEN=… MAILTRAP_SANDBOX_ID=…] node apps/web/e2e/signup-flow.mjs
//
// with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_SITE_URL=$BASE` of the staging project
// in the site's environment. PLAYWRIGHT_CHANNEL=chrome uses the installed Chrome. It needs 84 on staging and applies
// nothing. A student: the role, the account with the university named from the address, the emailed code, the major and
// class year, a course picked from the catalog, hometown and high school with their switches, a bio, people and
// organizations to follow with why, Home's prompt for what was skipped, and what the profile shows the owner and a
// classmate. A professor: a department, no class year.
//
// One form here makes Auth send an email to a made-up address (/signup): it is submitted only while the staging project's
// mail is caught by a sandbox and the site is a local build (scripts/mail-sandbox.mjs), after its turn, and only when the
// project's "Confirm signup" email prints the code. Otherwise the step is reported as skipped, never as passed, and the
// account is made with the admin API (the metadata the form sends, no email) and logs in.
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { caughtMail, mailSandbox, mailTurn } from "../../../scripts/mail-sandbox.mjs";

const BASE = (process.env.BASE ?? "http://localhost:3061").replace(/\/$/, "");
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This test makes and deletes accounts: it never runs against production.");
const mgmt = async (path, body) => {
  const r = await fetch(`https://api.supabase.com${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${path} -> ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const sql = (query) => mgmt(`/v1/projects/${REF}/database/query`, { query });
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const val = async (q) => { const row = (await sql(q))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
if (!(await val("select to_regprocedure('public.people_to_follow(integer)') is not null"))) throw new Error("Migration 84 is not on staging: apply it first (supabase/tests/staging/signup-flow.mjs).");
const keys = await mgmt(`/v1/projects/${REF}/api-keys?reveal=true`);
const URL_ = `https://${REF}.supabase.co`;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, keys.find((k) => k.name === "service_role").api_key, opts);
const ANON = keys.find((k) => k.name === "anon").api_key;

const run = Date.now().toString(36);
const MAJOR = "Marine Geochemistry";
const YEAR = new Date().getFullYear() + 4;
const COURSES = [{ code: "MGEO 3358", title: "Ocean Chemistry" }, { code: "MGEO 2471", title: "Sediments I" }];
const email = `web-flow-${run}@txstate.edu`;
const password = `Flow-${run}-pass!`;
let failures = 0, passes = 0, skips = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };

// --- What the flow has to find: classmates, a catalog, organizations ---------------------------------------------------------------
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const CAMPUS = await val(`select name from public.universities where id = ${lit(TX)}`);
const accounts = [];
/** An account made with the admin API (confirmed, no email sent) with the metadata the sign-up form sends. */
async function account(name, role = "student") {
  const address = `web-flow-${run}-${name}@txstate.edu`;
  const pass = `Flow-${run}-${name}!`;
  const full = `${name[0].toUpperCase()}${name.slice(1)} Walk${run}`;
  const { data, error } = await admin.auth.admin.createUser({ email: address, password: pass, email_confirm: true, user_metadata: { full_name: full, first_name: full.split(" ")[0], last_name: `Walk${run}`, academic_role: role } });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  return { id: data.user.id, email: address, password: pass, name: full };
}
const study = (id, program, year) => sql(`begin; select set_config('app.role_change', 'on', true); update public.profiles set program = ${lit(program)}, graduation_year = ${year ?? "null"}, onboarded_at = now() where id = ${lit(id)}; commit;`);
const background = async (who, hometown, shown) => {
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email: who.email, password: who.password });
  if (s.error) throw new Error(s.error.message);
  const { error } = await c.rpc("set_background", { p_high_school: null, p_hometown: hometown, p_high_school_visible: false, p_hometown_visible: shown });
  if (error) throw new Error(error.message);
};
const twin = await account("twin");
const town = await account("town");
const hidden = await account("hidden");
const professor = await account("prof", "professor");
await study(twin.id, `B.S. in ${MAJOR}`, YEAR);
await study(town.id, null, null);
await study(hidden.id, null, null);
await background(town, "Austin, Texas", true);
await background(hidden, "Austin", false);
await sql(`select public.course_catalog_import(${lit(TX)}::uuid, ${lit(JSON.stringify(COURSES))}::jsonb, false)`);
const orgs = {};
for (const [key, name, kind, description] of [["dept", `Department of ${MAJOR}`, "department", "Advising, labs and news for majors."], ["council", "Walk Class Council", "organization", `Events for the Class of ${YEAR}.`]]) {
  orgs[key] = await val(`insert into public.organizations (university_id, name, kind, description, verified, status) values (${lit(TX)}, ${lit(`${name} ${run}`)}, ${lit(kind)}, ${lit(description)}, false, 'active') returning id`);
}

const mail = await mailSandbox({ ref: REF, token: TOKEN, site: BASE });
const printsCode = /\{\{\s*\.Token\s*\}\}/.test(String((await mgmt(`/v1/projects/${REF}/config/auth`)).mailer_templates_confirmation_content ?? ""));
const canRead = Boolean(process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_SANDBOX_ID);
const why = !mail.ok ? mail.why : !printsCode ? 'the project\'s "Confirm signup" email does not print the code' : !canRead ? "the caught email cannot be read (MAILTRAP_API_TOKEN, MAILTRAP_SANDBOX_ID)" : null;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const hosts = new Set();
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const page = await ctx.newPage();
  page.on("request", (r) => { try { hosts.add(new URL(r.url()).host); } catch {} });
  return { ctx, page };
}
const step = (page) => page.locator("[data-testid=welcome-step]").getAttribute("data-step");
const logIn = async (page, who) => {
  await page.goto(`${BASE}/login`);
  await page.fill("#email", who.email);
  await page.fill("#password", who.password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForURL((u) => u.pathname !== "/login", { timeout: 30000 });
};
console.log(`Website at ${BASE} on staging ${project.name}: the sign-up flow (run ${run})`);
console.log(`  mail: ${why ? `the sign-up form is not submitted: ${why}` : mail.why}`);

const { page } = await fresh();
let userId = null;
try {
  // --- Steps 1 and 2: the role, the account, the code -----------------------------------------------------------------------------
  await check("/signup asks student or professor first, then names the university from the address", async () => {
    await page.goto(`${BASE}/signup`);
    // The step's label is drawn in capitals by a style, and innerText gives it as drawn.
    expect(/Step 1 of 6/i.test(await page.locator("[data-testid=signup-step]").innerText()), "step 1 is not the role");
    await page.locator("[data-testid=signup-role-student]").click();
    await page.waitForURL((u) => u.searchParams.get("role") === "student");
    expect(/Step 2 of 6/i.test(await page.locator("[data-testid=signup-step]").innerText()), "step 2 is not the account");
    await page.fill("#firstName", "Wren");
    await page.fill("#lastName", `Walk${run}`);
    await page.fill("#email", email);
    await page.locator("[data-testid=signup-university]").waitFor({ timeout: 10000 });
    expect((await page.locator("[data-testid=signup-university]").innerText()).includes(CAMPUS), "the university is not named from the address");
    expect((await page.locator("input[name=university], #university").count()) === 0, "the university is asked for");
  });
  const turn = why ? { ok: false, why } : await mailTurn();
  const CODE = "the account is made, the emailed code confirms the address and opens the flow";
  if (!turn.ok) {
    skip(CODE, turn.why);
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `Wren Walk${run}`, first_name: "Wren", last_name: `Walk${run}`, academic_role: "student" } });
    if (made.error) throw new Error(made.error.message);
    userId = made.data.user.id;
    await logIn(page, { email, password });
  } else await check(CODE, async () => {
    const sentAt = Date.now();
    await page.fill("#password", password);
    await page.locator("[data-testid=signup-account] button[type=submit]").click();
    await page.locator("[data-testid=signup-code]").waitFor({ timeout: 30000 });
    userId = await val(`select id from auth.users where email = ${lit(email)}`);
    expect(userId, "no account");
    const caught = await caughtMail({ to: email, since: sentAt });
    expect(caught?.code, caught ? "the caught email has no code standing alone" : "no email was caught for the address in 45 seconds");
    await page.fill("#code", caught.code);
    await page.locator("[data-testid=signup-code] button[type=submit]").first().click();
    await page.waitForURL((u) => u.pathname.startsWith("/welcome"), { timeout: 30000 });
  });
  if (userId) accounts.push(userId);

  // --- Steps 3 to 6 --------------------------------------------------------------------------------------------------------------
  await check("the flow is where a new account lands, Home included; step 3 saves the major, the class year and the year started", async () => {
    await page.goto(`${BASE}/`);
    await page.waitForURL((u) => u.pathname === "/welcome/academic", { timeout: 30000 });
    expect(/Step 3 of 6/i.test(await page.locator("[data-testid=welcome-step]").innerText()), "not step 3");
    await page.fill("#program", MAJOR);
    await page.selectOption("#graduationYear", String(YEAR));
    await page.selectOption("#startYear", String(YEAR - 4));
    await page.locator("[data-testid=welcome-continue]").click();
    await page.waitForURL((u) => u.pathname === "/welcome/courses", { timeout: 30000 });
    const p = (await sql(`select program, graduation_year, start_year, academic_role from public.profiles where id = ${lit(userId)}`))[0];
    expect(p.program === MAJOR && p.graduation_year === YEAR && p.start_year === YEAR - 4 && p.academic_role === "student", JSON.stringify(p));
  });
  await check("step 4: the profile's Add a class form under the class chats' notice; a catalog course fills it in, the section is typed, and the class is in its section's chat", async () => {
    const notice = await page.locator("[data-testid=welcome-class-chats]").innerText();
    expect(notice.trim() === "Class group chats automatically expire at the end of the semester, so connect with your classmates and make friends before the semester ends!", `the notice reads: ${notice}`);
    // The form is open from the start, with every box of the Classes tab's: the code in two halves, the section, the room, a name, the seven days and three semesters.
    const form = page.locator("[data-testid=profile-class-form]");
    await form.waitFor({ timeout: 15000 });
    for (const name of ["subject", "number", "section", "location", "title"]) expect((await form.locator(`input[name=${name}]`).count()) === 1, `the form has no ${name} box`);
    expect((await form.locator("button[aria-pressed]").count()) === 7, "the form does not offer the seven days");
    expect((await form.locator("input[name=term]").count()) === 3, "the form does not offer three semesters");
    expect(/can see your classes/.test(await page.locator("[data-testid=welcome-classes-sees]").innerText()), "who sees the classes is not said");
    await page.fill("[data-testid=welcome-course-search]", "mgeo33");
    await page.locator("[data-testid=welcome-course-results] >> text=MGEO 3358").waitFor({ timeout: 15000 });
    await page.locator("button[aria-label='Choose MGEO 3358']").click();
    const filled = { subject: await form.locator("input[name=subject]").inputValue(), number: await form.locator("input[name=number]").inputValue(), title: await form.locator("input[name=title]").inputValue() };
    expect(filled.subject === "MGEO" && filled.number === "3358" && filled.title === "Ocean Chemistry", `the picked course filled in ${JSON.stringify(filled)}`);
    await form.locator("input[name=section]").fill("001");
    await form.locator("button[type=submit]").click();
    await page.locator("[data-testid=profile-class] >> text=MGEO 3358").waitFor({ timeout: 15000 });
    const mine = await sql(`select c.code, c.title, c.section, c.term, (select v.name from public.course_groups g join public.conversations v on v.id = g.conversation_id where g.id = c.course_group_id) as chat, (select count(*)::int from public.course_groups g join public.conversation_members m on m.conversation_id = g.conversation_id where g.id = c.course_group_id and m.user_id = c.user_id) as member from public.profile_classes c where c.user_id = ${lit(userId)}`);
    expect(mine.length === 1 && mine[0].code === "MGEO 3358" && mine[0].title === "Ocean Chemistry" && mine[0].section === "001", JSON.stringify(mine));
    expect(mine[0].chat === `MGEO 3358-001 · ${mine[0].term}` && mine[0].member === 1, `the section's chat: ${JSON.stringify(mine[0])}`);
    await page.locator("[data-testid=welcome-continue]").click();
    await page.waitForURL((u) => u.pathname === "/welcome/background", { timeout: 30000 });
  });
  await check("step 5: hometown and high school start as suggestions only, and each has its own choice", async () => {
    for (const name of ["hometownVisible", "highSchoolVisible"]) expect(await page.locator(`input[name=${name}][value=off]`).isChecked(), `${name} does not start as suggestions only`);
    await page.fill("#hometown", "Austin, TX");
    await page.fill("#highSchool", "Westlake High School");
    await page.locator("input[name=hometownVisible][value=on]").check();
    await page.locator("[data-testid=welcome-continue]").click();
    await page.waitForURL((u) => u.pathname === "/welcome/profile", { timeout: 30000 });
    const b = (await sql(`select hometown, high_school, hometown_visible, high_school_visible from public.profile_background where user_id = ${lit(userId)}`))[0];
    expect(b?.hometown === "Austin, TX" && b.high_school === "Westlake High School" && b.hometown_visible === true && b.high_school_visible === false, JSON.stringify(b));
  });
  await check("step 6: a bio is saved and the photo can be left for later", async () => {
    await page.fill("#bio", `Here for the tide tables (${run}).`);
    await page.locator("[data-testid=welcome-continue]").click();
    await page.waitForURL((u) => u.pathname === "/welcome/people", { timeout: 30000 });
    expect((await val(`select bio from public.profiles where id = ${lit(userId)}`)).includes(run), "the bio is not saved");
  });

  // --- People and organizations ----------------------------------------------------------------------------------------------------
  await check("people to follow: the classmate with the same major comes first and says why; a hometown kept for suggestions is never named", async () => {
    const rows = page.locator("[data-testid=welcome-person]");
    await rows.first().waitFor({ timeout: 15000 });
    const people = await rows.evaluateAll((list) => list.map((li) => ({ text: li.innerText, reason: li.querySelector("[data-testid=welcome-reason]")?.textContent ?? "" })));
    const of = (who) => people.findIndex((p) => p.text.includes(who.name));
    expect(of(twin) >= 0 && of(town) >= 0 && of(hidden) >= 0, `not all suggested: ${people.map((p) => p.text.split("\n")[0]).join(", ")}`);
    expect(of(twin) < of(town) && of(twin) < of(hidden), "the classmate is not ahead of the hometown matches");
    expect(people[of(twin)].reason === `Class of ${YEAR} · B.S. in ${MAJOR}`, people[of(twin)].reason);
    expect(people[of(town)].reason === "From Austin, Texas", people[of(town)].reason);
    expect(!/austin/i.test(people[of(hidden)].reason), "a suggestions-only hometown is named: " + people[of(hidden)].reason);
    await rows.nth(of(twin)).getByRole("button", { name: "Follow" }).click();
    await rows.nth(of(twin)).getByRole("button", { name: "Following" }).waitFor({ timeout: 15000 });
    expect((await val(`select count(*)::int from public.follows where follower_id = ${lit(userId)} and followee_id = ${lit(twin.id)}`)) === 1, "the follow is not saved");
    await page.locator("[data-testid=welcome-continue]").click();
    await page.waitForURL((u) => u.pathname === "/welcome/organizations", { timeout: 30000 });
  });
  await check("organizations to follow: the major's department first, then the class year's, each with why; Finish opens Home", async () => {
    const rows = page.locator("[data-testid=welcome-organization]");
    await rows.first().waitFor({ timeout: 15000 });
    const listed = await rows.evaluateAll((list) => list.map((li) => ({ text: li.innerText, reason: li.querySelector("[data-testid=welcome-reason]")?.textContent ?? "" })));
    const of = (name) => listed.findIndex((o) => o.text.includes(`${name} ${run}`));
    expect(of(`Department of ${MAJOR}`) === 0, `the department is not first: ${listed.map((o) => o.text.split("\n")[0]).join(", ")}`);
    expect(listed[0].reason.endsWith(`Matches your major: ${MAJOR}`), listed[0].reason);
    const council = of("Walk Class Council");
    expect(council > 0 && listed[council].reason.endsWith(`For the Class of ${YEAR}`), listed[council]?.reason ?? "the class council is not listed");
    await rows.first().getByRole("button", { name: "Follow" }).click();
    await rows.first().getByRole("button", { name: "Following" }).waitFor({ timeout: 15000 });
    await page.locator("[data-testid=welcome-finish]").click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: 30000 });
    expect((await val(`select onboarded_at is not null from public.profiles where id = ${lit(userId)}`)) === true, "the flow is not finished");
  });

  // --- Afterwards ------------------------------------------------------------------------------------------------------------------
  await check("Home asks for what was skipped (the photo) and opens that step; the flow no longer takes Home's place", async () => {
    const prompt = page.locator("[data-testid=finish-profile]");
    await prompt.waitFor({ timeout: 20000 });
    // The bio was written in step 6: the prompt asks for the photo ("a bio and a photo" before the words were split).
    expect(/a photo/.test(await prompt.innerText()), await prompt.innerText());
    await page.locator("[data-testid=finish-profile-open]").click();
    await page.waitForURL((u) => u.pathname === "/welcome/profile", { timeout: 30000 });
    expect((await step(page)) === "profile" && (await page.locator("[data-testid=welcome-finish-later]").count()) === 0, "the step opened as if the flow were still open");
  });
  await check("the profile shows the hometown its owner switched on and not the high school, to the owner and to a classmate", async () => {
    await page.goto(`${BASE}/profile/${userId}`);
    const own = await page.locator("[data-testid=profile-background]").innerText({ timeout: 20000 });
    expect(own === "From Austin, TX", own);
    const other = await fresh();
    await logIn(other.page, twin);
    await other.page.goto(`${BASE}/profile/${userId}`);
    const seen = await other.page.locator("[data-testid=profile-background]").innerText({ timeout: 20000 });
    expect(seen === "From Austin, TX" && !/Westlake/.test(await other.page.locator("main").innerText()), seen);
    await other.page.goto(`${BASE}/profile/${hidden.id}`);
    // The first: while the page streams in, the header can be in the document twice for a moment.
    await other.page.locator("[data-testid=profile-username]").first().waitFor({ timeout: 20000 });
    await other.page.waitForLoadState("networkidle");
    expect((await other.page.locator("[data-testid=profile-background]").count()) === 0, "a hometown kept for suggestions shows on the profile");
    await other.ctx.close();
  });
  await check("a professor is asked for a department and no class year, and can say they are a student while the flow is open", async () => {
    const prof = await fresh();
    await logIn(prof.page, professor);
    await prof.page.waitForURL((u) => u.pathname === "/welcome/academic", { timeout: 30000 });
    expect(/Department/.test(await prof.page.locator("label[for=program]").innerText()), "a professor is asked for a major");
    expect((await prof.page.locator("#graduationYear").count()) === 0, "a professor is asked for a class year");
    expect((await prof.page.locator("[data-testid=welcome-role]").count()) === 1, "the account type cannot be corrected");
    await prof.page.locator("[data-testid=welcome-finish-later]").click();
    await prof.page.waitForURL((u) => u.pathname === "/", { timeout: 30000 });
    await prof.page.locator("[data-testid=finish-profile]").waitFor({ timeout: 20000 });
    expect(/your department/.test(await prof.page.locator("[data-testid=finish-profile]").innerText()), "the prompt does not ask a professor for the department");
    await prof.ctx.close();
  });
  await check("the browser spoke to staging only, never to production", async () => {
    expect(![...hosts].some((h) => h.includes("dskbzoqreandwwpxiplh")), [...hosts].filter((h) => h.includes("supabase")).join(", "));
  });
} finally {
  await browser.close();
  // Everything this run made, and nothing else: its organizations, its catalog rows, its accounts.
  const ids = Object.values(orgs).map(lit).join(", ") || "null";
  await sql(`delete from public.organization_follows where organization_id in (${ids}); delete from public.organizations where id in (${ids});`).catch((e) => console.log(`  (organizations not removed: ${e.message.slice(0, 120)})`));
  await sql(`delete from public.course_catalog where university_id = ${lit(TX)} and code in (${COURSES.map((c) => lit(c.code)).join(", ")})`).catch((e) => console.log(`  (catalog rows not removed: ${e.message.slice(0, 120)})`));
  // A class taken off its list leaves its section's chat, and a chat nobody is left in is deleted with it.
  if (accounts.length) await sql(`delete from public.profile_classes where user_id in (${accounts.map(lit).join(", ")})`).catch((e) => console.log(`  (classes not removed: ${e.message.slice(0, 120)})`));
  for (const id of accounts) await admin.auth.admin.deleteUser(id).catch(() => undefined);
}
console.log(`${failures ? "✗" : "✓"} the sign-up flow on the website, on staging: ${passes} passed, ${failures} failed${skips ? `, ${skips} SKIPPED and not verified (it sends email: see it)` : ""}`);
process.exit(failures ? 1 : 0);
