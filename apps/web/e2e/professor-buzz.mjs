// Buzz without professors (migration 85) and hidden courses in a suggestion (migration 86) in a browser, against a
// site that points at the staging project (never production). A professor's Home has no Buzz tab, Buzz's address and
// each of its pages land on Home under a notice in the professor's own words (never a failed load), Create and the
// settings offer no Buzz, and the website's Buzz write API refuses a buzz and a reply. A student keeps all of it. The
// student's people to follow name the course a classmate shows, and say nothing of the course a classmate keeps to
// themselves: that classmate is listed like anyone else on the campus.
//
//   eval "$(node supabase/tests/staging/professor-e2e-accounts.mjs env)"          # after its `create`
//   NEXT_PUBLIC_SITE_URL=http://localhost:3062 npm run build -w web                # staging's public keys are built in
//   NEXT_PUBLIC_SITE_URL=http://localhost:3062 SUPABASE_SERVICE_ROLE_KEY=<staging's, for the Buzz API> \
//     npm run start -w web -- -p 3062
//   BASE=http://localhost:3062 PLAYWRIGHT_CHANNEL=chrome node apps/web/e2e/professor-buzz.mjs
//
// A production build, not `npm run dev` (the development server ran an 8 GB Mac into swap on 2026-12-16). That build
// points at staging: build again before anything else uses `.next`. The accounts come from
// supabase/tests/staging/professor-e2e-accounts.mjs (its state file); staging needs migrations 85 and 86 applied.
// It sends no email and writes nothing: the two requests to the Buzz API are refused. Without the service-role key
// the server answers them 503 before asking who is writing, and that check is reported as skipped, never as passed.
// Screenshots go to e2e/screenshots/professor-buzz/.
import fs from "node:fs";
import { chromium } from "playwright";

const BASE = (process.env.BASE ?? "http://localhost:3062").replace(/\/$/, "");
const PRODUCTION = "dskbzoqreandwwpxiplh";
const STATE = new URL("../../../supabase/tests/staging/.professor-e2e.json", import.meta.url);
const SHOTS = new URL("./screenshots/professor-buzz/", import.meta.url);
if (!fs.existsSync(STATE)) throw new Error("No accounts: run supabase/tests/staging/professor-e2e-accounts.mjs create first.");
const S = JSON.parse(fs.readFileSync(STATE, "utf8"));
if (S.url.includes(PRODUCTION)) throw new Error("The state file names production: refusing.");
const A = S.accounts;
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0, passes = 0, production = 0, skips = 0;
const notes = [];
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
const note = (text) => { notes.push(text); console.log(`    ${text}`); };

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const people = {};
/** A browser of one's own for each person, signed in on first use. */
async function as(key) {
  if (people[key]) return people[key];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  page.on("request", (r) => { if (r.url().includes(PRODUCTION)) production++; });
  page.on("pageerror", (e) => notes.push(`page error (${key}): ${e.message.split("\n")[0].slice(0, 200)}`));
  people[key] = page;
  await page.goto(`${BASE}/login`);
  await page.fill("#email", A[key].email);
  await page.fill("#password", A[key].password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 60000 });
  return page;
}
const where = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };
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
const text = (page) => page.locator("body").innerText();
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const errorScreen = async (page) => /Something went wrong|Application error|Unhandled Runtime Error/.test(await text(page));
const createOffers = async (page) => {
  await page.getByRole("button", { name: "Create" }).first().click();
  await page.locator('a[href="/events/new"]').first().waitFor();
  const offers = { post: await page.locator('a[href="/posts/new"]').count(), buzz: await page.locator('a[href="/buzz/new"]').count() };
  await page.keyboard.press("Escape");
  return offers;
};
const NOWHERE = "00000000-0000-4000-8000-000000000000";

console.log(`Buzz without professors in a browser: ${BASE} against staging (accounts of run ${S.run})`);

// --- The professor ---------------------------------------------------------------------------------------------------------------
await check("a professor's Home opens with its sections and no Buzz tab", async () => {
  const page = await open(await as("professor"), "/");
  expect(where(page) === "/" && !(await errorScreen(page)), `landed on ${where(page)}`);
  expect(await page.locator('[data-testid^="home-tab-"]').count() >= 1, "Home has no section tabs at all");
  expect(await tid(page, "home-tab-buzz").count() === 0, "there is a Buzz tab");
  await shot(page, "01-professor-home");
});
await check("Buzz's address lands on Home under a notice in the professor's own words: what stays theirs, and who corrects a mistaken choice", async () => {
  const page = await open(people.professor, "/?tab=buzz");
  expect(where(page) === "/?notice=buzz" && !(await errorScreen(page)), `landed on ${where(page)}`);
  await tid(page, "access-notice").waitFor();
  expect((await tid(page, "access-notice").getAttribute("data-notice")) === "buzz", "the notice is not Buzz's");
  const said = await tid(page, "access-notice").innerText();
  expect(said.includes("Buzz is for students") && /professors do not open it/.test(said) && /Everything else on UniBuzz is yours/.test(said) && /write to UniBuzz support/.test(said), `the notice said: ${said.slice(0, 300)}`);
  // Kept out on purpose: never a failed load with Retry.
  expect(!/didn.t load|on us|try again|retry/i.test(await text(page)) && await tid(page, "home-tab-buzz").count() === 0, "Home reads as a failed load, or shows a Buzz tab");
  await shot(page, "02-professor-buzz-notice");
});
await check("each of Buzz's pages sends a professor to Home with the same notice: their buzzes, a new buzz, the search, a thread", async () => {
  const page = people.professor;
  const wrong = [];
  for (const p of ["/buzz/mine", "/buzz/new", "/buzz/search", `/buzz/${NOWHERE}`]) {
    await open(page, p);
    if (where(page) !== "/?notice=buzz") wrong.push(`${p} → ${where(page)}`);
    else if ((await tid(page, "access-notice").getAttribute("data-notice").catch(() => null)) !== "buzz") wrong.push(`${p}: Home shows no Buzz notice`);
  }
  expect(wrong.length === 0, wrong.join(", "));
});
await check("Create offers a professor a post and no buzz; the settings offer no Buzz links", async () => {
  const page = await open(people.professor, "/");
  const offers = await createOffers(page);
  expect(offers.post >= 1 && offers.buzz === 0, JSON.stringify(offers));
  await open(page, "/settings/profile");
  expect(where(page) === "/settings/profile" && !(await errorScreen(page)), `landed on ${where(page)}`);
  expect(await tid(page, "settings-buzz").count() === 0 && await page.locator('a[href="/buzz/mine"]').count() === 0, "the settings link to Buzz");
  await shot(page, "03-professor-settings");
});
const API_REFUSES = "the website's Buzz API refuses a professor: no buzz, no reply";
{
  const page = people.professor ?? (await as("professor"));
  const answers = [];
  for (const [p, data] of [["/api/buzz", { text: `Office hours moved to Thursday. (e2e ${S.run})` }], [`/api/buzz/${NOWHERE}/replies`, { text: `See me after class. (e2e ${S.run})` }]]) {
    const r = await page.request.post(BASE + p, { data });
    answers.push({ p: p.replace(NOWHERE, "<buzz>"), status: r.status(), body: (await r.text()).slice(0, 160) });
  }
  if (answers.some((a) => a.status === 503)) skip(API_REFUSES, "the server has no SUPABASE_SERVICE_ROLE_KEY, so it answered 503 before asking who is writing");
  else await check(API_REFUSES, async () => {
    for (const a of answers) {
      note(`${a.p} → ${a.status} ${a.body}`);
      expect(a.status === 403 && /Buzz is for students/.test(a.body), `${a.p} answered ${a.status}: ${a.body}`);
    }
  });
}
await check("everything else is a professor's still: a new post's page, Events, Explore, their profile and messages open", async () => {
  const page = people.professor;
  const wrong = [];
  for (const p of ["/posts/new", "/events", "/apartments", "/messages", "/profile/me"]) {
    await open(page, p);
    if (new URL(page.url()).searchParams.get("notice") || /\/login$/.test(new URL(page.url()).pathname) || (await errorScreen(page))) wrong.push(`${p} → ${where(page)}`);
  }
  expect(wrong.length === 0, wrong.join(", "));
});

// --- A student -------------------------------------------------------------------------------------------------------------------
await check("a student keeps Buzz: the tab on Home, Buzz at its address with no notice, a buzz under Create, the links in the settings", async () => {
  const page = await open(await as("student"), "/");
  expect(await tid(page, "home-tab-buzz").count() === 1, "a student's Home has no Buzz tab");
  const offers = await createOffers(page);
  expect(offers.post >= 1 && offers.buzz >= 1, JSON.stringify(offers));
  await open(page, "/?tab=buzz");
  expect(where(page) === "/?tab=buzz" && !(await errorScreen(page)) && await tid(page, "access-notice").count() === 0, `landed on ${where(page)}`);
  await shot(page, "04-student-buzz");
  await open(page, "/buzz/mine");
  expect(!where(page).includes("notice=") && !(await errorScreen(page)), `their own buzzes landed on ${where(page)}`);
  await open(page, "/settings/profile");
  expect(await tid(page, "settings-buzz").count() === 1, "the settings lost their Buzz links");
});

// --- People to follow: the course a classmate hides --------------------------------------------------------------------------------
await check("people to follow: the classmate who shows their Classes is suggested by the course; the one who hides them is listed like anyone on the campus, no course and no number", async () => {
  const page = await open(people.student, "/welcome/people");
  await tid(page, "welcome-people").waitFor();
  const reasonOf = async (name) => {
    const row = tid(page, "welcome-person").filter({ hasText: name });
    expect(await row.count() === 1, `${name} is not suggested`);
    return { reason: (await row.locator('[data-testid="welcome-reason"]').innerText()).trim(), all: await row.innerText() };
  };
  const open_ = await reasonOf(A.open.name), hidden = await reasonOf(A.hidden.name);
  note(`${A.open.name.split(" ")[0]}: "${open_.reason}" · ${A.hidden.name.split(" ")[0]}: "${hidden.reason}"`);
  expect(open_.reason === S.course, `the open classmate's reason: ${open_.reason}`);
  expect(hidden.reason === `At ${S.campus}` && !/MGEO|\d+ (shared )?course/i.test(hidden.all), `the hidden classmate's row: ${hidden.all}`);
  // Both share the course, so both stand above the people who share nothing: the professor among them.
  const names = await tid(page, "welcome-person").evaluateAll((rows) => rows.map((r) => r.innerText));
  const at = (name) => names.findIndex((n) => n.includes(name));
  expect(at(A.professor.name) < 0 || Math.max(at(A.open.name), at(A.hidden.name)) < at(A.professor.name), "a classmate is ranked below someone who shares nothing");
  await shot(page, "05-student-people");
});

await browser.close();
console.log(`  ${production === 0 ? "✓" : "✗"} requests to production: ${production}`);
for (const n of notes.filter((x) => x.startsWith("page error"))) console.log(`  ! ${n}`);
console.log(`${failures || production ? "✗" : "✓"} Buzz without professors in a browser: ${passes} passed, ${failures} failed${skips ? `, ${skips} SKIPPED and not verified` : ""} (screenshots in apps/web/e2e/screenshots/professor-buzz/)`);
process.exit(failures || production ? 1 : 0);
