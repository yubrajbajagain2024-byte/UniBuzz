// Organization accounts (migration 82) in a browser, against a site that points at the staging project (never
// production): the sign-up form, the closed account and what it is kept out of, the owner accepting, staff verifying,
// the open account without listings, Buzz or new conversations, its event under Official, the change of its
// registration address by code, and the hand-over by its two people, taken back, and by staff for the owner.
//
//   eval "$(node supabase/tests/staging/organization-e2e-accounts.mjs env)"       # after its `create`
//   NEXT_PUBLIC_SITE_URL=http://localhost:3062 npm run build -w web                # staging's public keys are built in
//   NEXT_PUBLIC_SITE_URL=http://localhost:3062 SUPABASE_SERVICE_ROLE_KEY=<staging's, for the Buzz API> \
//     npm run start -w web -- -p 3062
//   BASE=http://localhost:3062 PLAYWRIGHT_CHANNEL=chrome SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> \
//     node apps/web/e2e/organization-accounts.mjs
//
// A production build, not `npm run dev`: the development server ran an 8 GB Mac into swap and out of disk on
// 2026-12-16, and it streams a layout's redirect after the page's load event, which this script waits out anyway.
// That build points at staging: build again before anything else uses `.next`.
// The accounts come from supabase/tests/staging/organization-e2e-accounts.mjs (its state file); this script asks that
// tool for the two things a browser cannot do on staging: the codes of a change of address (staging's mailer sends two
// emails an hour and refuses made-up addresses) and an hour passing between two requests to hand over. Run it once
// per `create`: it walks the account from closed to open and back. Screenshots go to e2e/screenshots/organization-accounts/.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { totp } from "../../../supabase/tests/staging/mfa.mjs";

const BASE = (process.env.BASE ?? "http://localhost:3062").replace(/\/$/, "");
const PRODUCTION = "dskbzoqreandwwpxiplh";
const TOOL = new URL("../../../supabase/tests/staging/organization-e2e-accounts.mjs", import.meta.url).pathname;
const STATE = new URL("../../../supabase/tests/staging/.organization-e2e.json", import.meta.url);
const SHOTS = new URL("./screenshots/organization-accounts/", import.meta.url);
if (!fs.existsSync(STATE)) throw new Error("No accounts: run supabase/tests/staging/organization-e2e-accounts.mjs create first.");
const read = () => JSON.parse(fs.readFileSync(STATE, "utf8"));
const tool = (...args) => execFileSync("node", [TOOL, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const S = read();
if (S.url.includes(PRODUCTION)) throw new Error("The state file names production: refusing.");
const A = S.accounts, ORG = S.ids.organization, ORG_NAME = A.org.name;
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0, passes = 0, production = 0;
const notes = [];
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
const note = (text) => { notes.push(text); console.log(`    ${text}`); };

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const people = {};
/** A browser of one's own for each person, signed in on first use (staff pass their second factor). */
async function as(key) {
  if (people[key]) return people[key];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  page.on("request", (r) => { if (r.url().includes(PRODUCTION)) production++; });
  page.on("pageerror", (e) => notes.push(`page error (${key}): ${e.message.split("\n")[0].slice(0, 200)}`));
  people[key] = page;
  if (key === "nobody") return page;
  const u = A[key];
  await page.goto(`${BASE}/login`);
  await page.fill("#email", u.email);
  await page.fill("#password", u.password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 60000 });
  if (u.totp) {
    await page.goto(`${BASE}/two-factor`);
    const code = page.locator("input[inputmode=numeric]").first();
    await code.waitFor();
    const left = 30 - (Math.floor(Date.now() / 1000) % 30);
    if (left < 5) await page.waitForTimeout(left * 1000 + 300);
    await code.fill(totp(u.totp));
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/two-factor"), { timeout: 60000 });
  }
  return page;
}
const path = (page) => new URL(page.url()).pathname;
const shot = (page, name) => page.screenshot({ path: new URL(`${name}.png`, SHOTS).pathname, fullPage: true });
/** Opens a page and waits for its address to settle: a redirect from a layout is streamed, so it lands after "load". */
const open = async (page, p) => {
  await page.goto(BASE + p, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
  for (let last = "", same = 0; same < 3; ) {
    await page.waitForTimeout(400);
    if (page.url() === last) same++; else { last = page.url(); same = 0; }
  }
  return page;
};
const gone = async (page) => /Page not found|does not exist or was removed/i.test(await text(page));
const text = (page) => page.locator("body").innerText();
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const errorScreen = async (page) => /Something went wrong|Application error|Unhandled Runtime Error/.test(await text(page));

console.log(`Organization accounts in a browser: ${BASE} against staging (accounts of run ${S.run})`);

// --- Signed out: the form -----------------------------------------------------------------------------------------------------
await check("the sign-up page offers Student or Organization, and the organization's form asks for its details and its owner", async () => {
  const page = await as("nobody");
  await open(page, "/signup");
  await tid(page, "signup-kind").getByRole("link", { name: "Organization" }).click();
  await page.waitForURL((url) => url.searchParams.get("as") === "organization");
  await tid(page, "organization-signup").waitFor();
  for (const id of ["name", "kind", "universityId", "email", "password", "owner", "website", "phone", "address", "description", "services"]) expect(await page.locator(`#${id}`).count() === 1, `no field #${id}`);
  await shot(page, "01-signup-organization");
});
await check("a full form is taken and says a confirmation link was sent, or the mailer's limit is said in words", async () => {
  const page = people.nobody;
  await page.fill("#name", `Form Club ${S.run}`);
  await page.selectOption("#kind", "club");
  if (await page.locator("#universityId option").count() > 1) await page.selectOption("#universityId", S.ids.university);
  await page.fill("#email", `unibuzz-e2e-org-${S.run}-form@example.com`);
  await page.fill("#password", `Form-${S.run}-password!9`);
  await page.fill("#owner", `@${A.ann.username}`);
  await page.getByRole("button", { name: "Register organization" }).click();
  const answer = /confirmation link|Too many|already exists|invalid|rate limit|Error/i;
  await page.waitForFunction((re) => new RegExp(re, "i").test(document.body.innerText), answer.source, { timeout: 60000 });
  const said = (await text(page)).split("\n").find((l) => answer.test(l)) ?? "";
  note(`the form answered: ${said.trim().replace(S.run, "<run>").slice(0, 200)}`);
  await shot(page, "02-signup-sent");
});

// --- Closed --------------------------------------------------------------------------------------------------------------------
await check("the organization logs in and lands on its own page: three steps, its owner asked", async () => {
  const page = await as("org");
  await page.waitForURL((url) => url.pathname === "/organization", { timeout: 60000 });
  await tid(page, "organization-waiting").waitFor();
  const body = await text(page);
  expect(body.includes(ORG_NAME) && body.includes(`We asked @${A.ann.username}`), "its name or the owner it named is not on the page");
  await shot(page, "03-closed");
});
await check("closed, every page of the student side sends it back to its own page", async () => {
  const page = people.org;
  const wrong = [];
  for (const p of ["/", "/events", "/messages", "/profile/me", "/apartments", "/?tab=buzz", "/search", "/posts/new", `/organizations/${ORG}`]) {
    await open(page, p);
    if (path(page) !== "/organization") wrong.push(`${p} → ${path(page)}`);
  }
  expect(wrong.length === 0, wrong.join(", "));
});
await check("a student does not find the closed organization: its page and its profile are not there", async () => {
  const page = await as("cara");
  for (const [p, name] of [[`/organizations/${ORG}`, "03-closed-page-for-a-student"], [`/profile/${A.org.id}`, "03-closed-profile-for-a-student"]]) {
    await open(page, p);
    await shot(page, name);
    expect(!(await text(page)).includes(ORG_NAME), `${p} shows the organization`);
    expect(await gone(page), `${p} is not a not-found page`);
  }
});

// --- The owner accepts, staff verify ---------------------------------------------------------------------------------------
await check("the owner it named is told, opens the organization's page and accepts", async () => {
  const page = await as("ann");
  await open(page, "/notifications");
  expect((await text(page)).includes(ORG_NAME), "no notification naming the organization");
  await shot(page, "04-owner-notification");
  await open(page, `/organizations/${ORG}`);
  await tid(page, "owner-invitation").waitFor();
  await shot(page, "04-owner-invitation");
  await tid(page, "owner-accept").click();
  await tid(page, "owner-accepted").waitFor();
});
await check("the organization's page says its owner accepted and staff are reviewing", async () => {
  const page = await open(people.org, "/organization");
  const body = await text(page);
  expect(body.includes("answers for this account") && body.includes("In review"), "the steps did not move");
  await shot(page, "05-in-review");
});
// The organization's own row in the console: the one with its account's line (its events are rows below, with its name too).
const staffRow = (page) => page.locator("li").filter({ has: page.locator('[data-testid="organization-account-row"]') }).filter({ hasText: ORG_NAME });
await check("staff pass their second factor, find it in the console and verify it", async () => {
  const page = await as("staff");
  await open(page, "/admin/events");
  expect(!(await errorScreen(page)), "the console shows an error screen");
  const row = staffRow(page);
  await row.waitFor();
  await shot(page, "06-console-waiting");
  await row.getByRole("button", { name: "Verify", exact: true }).click();
  await row.getByRole("button", { name: "Unverify", exact: true }).waitFor();
  await shot(page, "06-console-verified");
});

// --- Open, registered outside the university -----------------------------------------------------------------------------------
await check("its account is open: its page says so, and that on Orbit it reads until it has a university email", async () => {
  const page = await open(people.org, "/organization");
  await tid(page, "organization-open").waitFor();
  expect((await text(page)).includes("On Orbit you read"), "nothing about reading Orbit");
  await shot(page, "07-open-reading");
});
await check("Home opens for it without a Buzz tab, with the note about reading Orbit; Buzz's address shows Home", async () => {
  const page = await open(people.org, "/");
  expect(path(page) === "/" && !(await errorScreen(page)), `landed on ${path(page)}`);
  expect(await page.locator('[data-testid="home-tab-buzz"]').count() === 0, "there is a Buzz tab");
  expect(await page.locator('a[href*="/organization#email"]').count() >= 1, "no link to its registration email");
  await shot(page, "08-home-reading");
  await open(page, "/?tab=buzz");
  expect(await page.locator('[data-testid="home-tab-buzz"]').count() === 0 && !(await errorScreen(page)), "Buzz showed");
});
await check("no listings, no Buzz pages, no post while it reads, no conversation it starts", async () => {
  const page = people.org;
  const wrong = [];
  for (const [p, want] of [["/apartments", "/"], ["/roommates", "/"], ["/marketplace", "/"], ["/buzz/mine", "/"], [`/buzz/${S.ids.buzz}`, "/"], ["/posts/new", "/organization"], ["/reels/new", "/organization"]]) {
    await open(page, p);
    if (path(page) !== want) wrong.push(`${p} → ${path(page)}`);
  }
  expect(wrong.length === 0, wrong.join(", "));
  await open(page, "/messages/new");
  await tid(page, "organization-no-new-chat").waitFor();
  await shot(page, "09-no-new-chat");
});
await check("the website's Buzz API refuses it: no buzz, no reply", async () => {
  const page = people.org;
  const answers = [];
  for (const [p, data] of [["/api/buzz", { text: `Robot night on Thursday. (e2e ${S.run})` }], [`/api/buzz/${S.ids.buzz}/replies`, { text: `We meet on Thursdays. (e2e ${S.run})` }]]) {
    const r = await page.request.post(BASE + p, { data });
    answers.push(`${p.replace(S.ids.buzz, "<buzz>")} → ${r.status()} ${(await r.text()).slice(0, 120)}`);
    expect(r.status() === 403 || r.status() === 401, `${p} answered ${r.status()}: ${(await r.text()).slice(0, 160)}`);
  }
  for (const a of answers) note(a);
});

// --- Events -----------------------------------------------------------------------------------------------------------------------
const when = () => { const d = new Date(Date.now() + 3 * 864e5); d.setMinutes(0, 0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
async function postEvent(page, title) {
  await open(page, "/events/new");
  await tid(page, "event-form").waitFor();
  await page.fill("#title", title);
  await page.fill("#startsAt", when());
  await page.fill("#location", "Rehearsal hall");
  await tid(page, "event-form").locator("button[type=submit]").click();
  await page.waitForURL((url) => /^\/events\/[0-9a-f-]{36}/.test(url.pathname), { timeout: 60000 });
  return path(page);
}
const titles = { org: `Robot night ${S.run}`, bob: `Board games ${S.run}` };
let orgEvent = "";
await check("its event is posted as the organization and shows its organization and who answers for it", async () => {
  const page = people.org;
  await open(page, "/events/new");
  expect((await text(page)).includes(`Posted as ${ORG_NAME}`), "the form does not say whom it posts as");
  orgEvent = await postEvent(page, titles.org);
  const body = await text(page);
  expect(body.includes(ORG_NAME) && body.includes(A.ann.username), "the event does not name the organization and its owner");
  await shot(page, "10-event-official");
});
await check("a student's event is their own; Official lists the organization's and Unofficial the student's", async () => {
  const bob = await as("bob");
  await postEvent(bob, titles.bob);
  await shot(bob, "10-event-unofficial");
  const page = people.cara;
  await open(page, "/events");
  await page.getByRole("link", { name: "Official", exact: true }).first().click();
  await page.waitForTimeout(1500);
  let body = await text(page);
  expect(body.includes(titles.org) && !body.includes(titles.bob), "Official is not the organization's event alone");
  await shot(page, "11-events-official");
  await page.getByRole("link", { name: "Unofficial", exact: true }).first().click();
  await page.waitForTimeout(1500);
  body = await text(page);
  expect(body.includes(titles.bob) && !body.includes(titles.org), "Unofficial is not the student's event alone");
  await shot(page, "11-events-unofficial");
});
await check("a student opens the organization's profile and its page: its details, its owner", async () => {
  const page = people.cara;
  await open(page, `/profile/${A.org.id}`);
  expect((await text(page)).includes(ORG_NAME) && !(await errorScreen(page)), "its profile does not show");
  await shot(page, "12-profile");
  await open(page, `/organizations/${ORG}`);
  expect((await text(page)).includes(A.ann.username), "its page does not name its owner");
  await shot(page, "12-organization-page");
});

// --- The registration email ---------------------------------------------------------------------------------------------------
const NEW_EMAIL = `unibuzz-e2e-org-${S.run}-club@txstate.edu`;
await check("an outside address is refused by the form itself; a university one goes to Supabase Auth, whose answer is shown", async () => {
  const page = await open(people.org, "/organization");
  const form = tid(page, "organization-email");
  await form.locator("#new-email").fill(`somebody-${S.run}@gmail.com`);
  await form.locator("button[type=submit]").first().click();
  await form.getByText("Use an address at your own university's domain.").waitFor();
  await shot(page, "13-email-outside-refused");
  await form.locator("#new-email").fill(NEW_EMAIL);
  await form.locator("button[type=submit]").first().click();
  await page.waitForFunction(() => /We sent a code|Too many|invalid|rate limit|Error/i.test(document.querySelector('[data-testid="organization-email"]')?.innerText ?? ""), null, { timeout: 60000 });
  const said = (await form.innerText()).split("\n").find((l) => /We sent a code|Too many|invalid|rate limit|Error/i.test(l)) ?? "";
  note(`asking for ${NEW_EMAIL.replace(S.run, "<run>")}, the form answered: ${said.trim().slice(0, 200)}`);
  await shot(page, "13-email-asked");
});
await check("with the codes entered (both addresses, where the project asks both) the address is its university's and Orbit opens to it", async () => {
  note(tool("codes", NEW_EMAIL).replace(S.run, "<run>"));
  const codes = read().codes;
  const page = await open(people.org, "/organization");
  const form = tid(page, "organization-email-code");
  await form.waitFor();
  await shot(page, "14-email-code");
  for (const [address, code] of [[codes.for, codes.email_change_new], ...(codes.secure ? [[codes.current, codes.email_change_current]] : [])]) {
    const f = tid(page, "organization-email-code");
    await f.waitFor();
    if (await f.locator("#code-address").count()) await f.locator("#code-address").selectOption(address);
    await f.locator("#email-code").fill(code);
    await f.getByRole("button", { name: "Confirm" }).click();
    await page.waitForTimeout(3500);
  }
  await open(page, "/organization");
  const body = await text(page);
  expect(body.includes(`signed in as ${NEW_EMAIL}`), "the page does not show the new address");
  expect(!body.includes("On Orbit you read"), "it still says it reads Orbit");
  await shot(page, "14-email-changed");
  await open(page, "/posts/new");
  expect(path(page) === "/posts/new", `the post form sent it to ${path(page)}`);
  await open(page, "/");
  expect(await page.locator('a[href*="/organization#email"]').count() === 0, "Home still says it reads Orbit");
  await shot(page, "14-home-posting");
});
await check("from a university address the form still refuses an outside one", async () => {
  const page = await open(people.org, "/organization");
  const form = tid(page, "organization-email");
  await form.locator("#new-email").fill(A.org.email);
  await form.locator("button[type=submit]").first().click();
  await form.getByText("Use an address at your own university's domain.").waitFor();
  await shot(page, "15-email-way-back-refused");
});

// --- Handing over ---------------------------------------------------------------------------------------------------------------
const ask = async (username) => {
  tool("hour");
  const page = await open(people.org, "/organization");
  const section = tid(page, "organization-handover");
  await section.locator("#handover-owner").fill(`@${username}`);
  await section.getByRole("button", { name: "Ask them" }).click();
  await tid(page, "organization-handover-pending").waitFor();
  return page;
};
const ownerShown = async () => { const page = await open(people.cara, `/organizations/${ORG}`); return text(page); };
await check("it asks Bob to take over: the request waits for two answers, and one answer changes nothing", async () => {
  const page = await ask(A.bob.username);
  await shot(page, "16-handover-asked");
  const bob = await open(await as("bob"), `/organizations/${ORG}`);
  await tid(bob, "owner-handover").waitFor();
  await shot(bob, "16-handover-incoming");
  await tid(bob, "owner-accept").click();
  await tid(bob, "owner-handover-waiting").waitFor();
  await shot(bob, "16-handover-incoming-waiting");
  expect((await ownerShown()).includes(A.ann.username), "the owner changed on one answer");
  await open(people.org, "/organization");
  await shot(people.org, "16-handover-one-answer");
});
await check("the owner in place agrees: Bob is the owner on its page at once", async () => {
  const ann = await open(people.ann, `/organizations/${ORG}`);
  await tid(ann, "owner-release").waitFor();
  await shot(ann, "17-handover-release");
  await tid(ann, "owner-release-accept").click();
  await ann.waitForTimeout(3000);
  const body = await ownerShown();
  expect(body.includes(A.bob.username), "Bob is not shown as the owner");
  await shot(people.cara, "17-handover-done");
});
await check("a request can be taken back before anyone hands over", async () => {
  const page = await ask(A.ann.username);
  await tid(page, "organization-handover-pending").getByRole("button", { name: "Take it back" }).click();
  await tid(page, "organization-handover-pending").waitFor({ state: "detached" });
  const ann = await open(people.ann, `/organizations/${ORG}`);
  expect(await tid(ann, "owner-handover").count() === 0, "Ann is still asked");
});
await check("staff agree in place of the owner; the account goes back to Ann once she accepts", async () => {
  await ask(A.ann.username);
  const staff = await open(people.staff, "/admin/events");
  const row = staffRow(staff);
  await row.locator('[data-testid="organization-handover-row"]').waitFor();
  await shot(staff, "18-console-handover");
  await row.getByRole("button", { name: "Approve for the owner" }).click();
  await staff.waitForTimeout(3000);
  expect((await ownerShown()).includes(A.bob.username), "the owner changed on staff's answer alone");
  const ann = await open(people.ann, `/organizations/${ORG}`);
  await tid(ann, "owner-handover").waitFor();
  await tid(ann, "owner-accept").click();
  await ann.waitForTimeout(3000);
  expect((await ownerShown()).includes(A.ann.username), "Ann is not the owner again");
  await shot(people.cara, "18-handover-by-staff-done");
});

// --- The owner steps down ----------------------------------------------------------------------------------------------------
await check("the owner steps down: the account is closed again, its event and its profile gone for students", async () => {
  const ann = await open(people.ann, `/organizations/${ORG}`);
  await tid(ann, "owner-step-down").click();
  await tid(ann, "owner-step-down-confirm").click();
  await ann.waitForTimeout(3000);
  const page = await open(people.org, "/");
  expect(path(page) === "/organization", `the organization landed on ${path(page)}`);
  await tid(page, "organization-waiting").waitFor();
  await shot(page, "19-closed-again");
  await open(people.cara, orgEvent);
  expect(await gone(people.cara) && !(await text(people.cara)).includes(titles.org), "its event still shows to a student");
  await open(people.cara, `/profile/${A.org.id}`);
  expect(await gone(people.cara), "its profile still shows to a student");
});

await browser.close();
console.log(`  ${production === 0 ? "✓" : "✗"} requests to production: ${production}`);
if (notes.some((n) => n.startsWith("page error"))) for (const n of notes.filter((x) => x.startsWith("page error"))) console.log(`  ! ${n}`);
console.log(`${failures || production ? "✗" : "✓"} organization accounts in a browser: ${passes} passed, ${failures} failed (screenshots in apps/web/e2e/screenshots/organization-accounts/)`);
process.exit(failures || production ? 1 : 0);
