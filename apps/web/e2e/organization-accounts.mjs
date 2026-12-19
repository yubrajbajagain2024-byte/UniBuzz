// Organization accounts (migration 82) in a browser, against a site that points at the staging project (never
// production): the sign-up form, the closed account and what it is kept out of, the owner accepting, staff verifying,
// the open account without listings, Buzz or new conversations, its event under Official, the change of its
// registration address by code, its own post, like and comment on Orbit, and the change of its owner (migration 89):
// the three confirmations in their order (the owner's password, the code emailed to the organization's sign-in
// address, the new owner's acceptance), the sign-in address held meanwhile, the request cancelled by the organization,
// declined by the person asked, cancelled by the owner in place and ended by staff, who are offered no approval for an
// owner who can approve; then, while staging's mail is caught, a whole change of owner and one back, started by the
// new owner from his own account. After each, the organization's account is closed: the browser it was signed in on
// is sent to log in, the password it had is refused, a new password (set on the reset page) shows the closed panel
// and a code instead of the account, and the account opens once the new owner typed that code with his own password
// on the organization's page. Staff approving in the place of an owner who cannot is not walked here: no browser
// deletes or deactivates an account (supabase/tests/organization-ownership-transfer.test.mjs covers it).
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
// tool for the three things a browser cannot do on staging: the codes of a change of address (staging's mailer sends two
// emails an hour and refuses made-up addresses), an hour passing between two requests to hand over, and the link of a
// "Forgot password" email for the organization's account (made with the admin API, so no email is sent). Run it once
// per `create`: it walks the account from closed to open and back. Screenshots go to e2e/screenshots/organization-accounts/.
//
// It ends with the owner stepping down, which closes the account again, and with what the organization posted on the
// way closing with it: a student's Home and the post it commented on open without it (they broke, on a post with no
// author to read, until migration 82 hid a closed organization's posts and comments with its profile). A second
// student keeps tabs open from before the closing. Three of them hear the database's announcement (Home, the
// organization's post and its profile): each loses what the organization posted without a reload and without asking
// the database for the feed again. Three are kept deaf (their Realtime socket never reaches the server, as on a
// laptop that was asleep): a like, a comment and a save sent from them are refused by the database, each says so in a
// notice ("This post is no longer available … Nothing was sent.") and takes the post off. Reloaded, all are without it.
// STOP_AFTER="<words of a check's name>" ends the walk after that check and leaves the accounts as they then are.
//
// Three things here make Auth send an email to a made-up address (the sign-up form, the change of the sign-in address,
// and "Email me the code" of a change of owner, twice):
// they are submitted only while the staging project's mail is caught by a sandbox and the site is a local build
// (scripts/mail-sandbox.mjs). Otherwise each is reported as skipped, never as passed; the walk goes on, since the codes
// of the change come from the account tool either way.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { totp } from "../../../supabase/tests/staging/mfa.mjs";
import { caughtMail, mailSandbox, mailTurn } from "../../../scripts/mail-sandbox.mjs";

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

let failures = 0, passes = 0, production = 0, skips = 0;
const notes = [];
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
const mail = await mailSandbox({ ref: process.env.STAGING_SUPABASE_REF, token: process.env.SUPABASE_ACCESS_TOKEN, site: BASE });
console.log(`  mail: ${mail.ok ? mail.why : `the forms that send an email are not submitted: ${mail.why}`}`);
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
// STOP_AFTER="<words of a check's name>" ends the walk after that check and leaves the accounts as they then are, for a
// look at the app or the portal in that state (say "its account is open": verified, its owner in place, reading Orbit).
const STOP_AFTER = process.env.STOP_AFTER ?? "";
async function check(name, fn) {
  try { await fn(); ok(name); } catch (e) { fail(name, e); }
  if (STOP_AFTER && name.includes(STOP_AFTER)) {
    await browser.close();
    console.log(`${failures || production ? "✗" : "✓"} stopped after "${STOP_AFTER}": ${passes} passed, ${failures} failed, requests to production: ${production}`);
    process.exit(failures || production ? 1 : 0);
  }
}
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
await check("the sign-up page offers an organization its own form, which asks for its details and its owner", async () => {
  const page = await as("nobody");
  await open(page, "/signup");
  await tid(page, "signup-kind").getByRole("link", { name: "Organization" }).click();
  await page.waitForURL((url) => url.searchParams.get("as") === "organization");
  await tid(page, "organization-signup").waitFor();
  for (const id of ["name", "kind", "universityId", "email", "password", "owner", "website", "phone", "address", "description", "services"]) expect(await page.locator(`#${id}`).count() === 1, `no field #${id}`);
  await shot(page, "01-signup-organization");
});
const formTurn = mail.ok ? await mailTurn() : mail;
if (!formTurn.ok) skip("a full form is taken and says a confirmation link was sent, or the mailer's limit is said in words", formTurn.why);
else await check("a full form is taken and says a confirmation link was sent, or the mailer's limit is said in words", async () => {
  const page = people.nobody;
  const sentAt = Date.now();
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
  // The form said a link was sent: the email is in the sandbox, to the organization's own address, with Auth's link.
  if (/confirmation link/i.test(said)) {
    const caught = await caughtMail({ to: `unibuzz-e2e-org-${S.run}-form@example.com`, since: sentAt, subject: "Confirm your email address" });
    expect(caught, "the form said a confirmation link was sent, and no email was caught for the address in 45 seconds");
    expect(caught.links.some((l) => /\/auth\/v1\/verify\?.*type=signup/.test(l)), "the caught email has no sign-up link through Auth");
    note("the confirmation email was caught by the sandbox, with Auth's sign-up link in it");
  }
});
await check("Log in and Forgot password ask for an email, and the line under the field does not tell an organization to use a university address", async () => {
  const page = await as("nobody");
  for (const p of ["/login", "/forgot-password"]) {
    await open(page, p);
    const label = (await page.locator('label[for="email"]').first().innerText()).trim();
    expect(/^Email\b/.test(label) && !/university/i.test(label), `${p}: the field is labelled "${label}"`);
    const body = await text(page);
    expect(body.includes("organizations, the email they signed up with."), `${p}: nothing is said to an organization`);
    expect(!/Use your @|Use your university email/i.test(body), `${p}: still tells everyone to use a university address`);
    await shot(page, `01-${p.slice(1)}-email-field`);
  }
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
  // Kept out on purpose: a notice in plain words, never a failed load with Retry.
  await tid(page, "access-notice").waitFor();
  const said = await tid(page, "access-notice").innerText();
  expect(said.includes("Buzz is for students") && !/didn.t load|on us|try again|retry/i.test(await text(page)), `Buzz's address said: ${said.slice(0, 160)}`);
  await shot(page, "08-buzz-notice");
});
await check("no listings, no Buzz pages, no post while it reads, no conversation it starts", async () => {
  const page = people.org;
  const wrong = [];
  for (const [p, want, notice] of [["/apartments", "/", "explore"], ["/roommates", "/", "explore"], ["/marketplace", "/", "explore"], ["/buzz/mine", "/", "buzz"], [`/buzz/${S.ids.buzz}`, "/", "buzz"], ["/posts/new", "/organization"], ["/reels/new", "/organization"]]) {
    await open(page, p);
    if (path(page) !== want) wrong.push(`${p} → ${path(page)}`);
    // Sent home from a page it is kept out of: Home says which and why.
    else if (notice && (await tid(page, "access-notice").getAttribute("data-notice").catch(() => null)) !== notice) wrong.push(`${p}: Home shows no ${notice} notice`);
  }
  expect(wrong.length === 0, wrong.join(", "));
  // While it reads, Explore's notice does not tell it to post or share Stories.
  await open(page, "/apartments");
  const explore = await tid(page, "access-notice").innerText();
  expect(explore.includes("Explore is for students") && !explore.includes("Post, share Stories"), `Explore's notice said: ${explore.slice(0, 200)}`);
  await shot(page, "09-explore-notice");
  await open(page, "/messages/new");
  await tid(page, "organization-no-new-chat").waitFor();
  await shot(page, "09-no-new-chat");
});
await check("while it reads, a like says why and sends nothing; its empty Messages list does not tell it to write first", async () => {
  const page = people.org;
  await open(page, `/posts/${S.ids.post}`);
  const like = page.locator('button[aria-label="Like"]').first();
  await like.waitFor();
  await like.click();
  await tid(page, "access-notice-bar").waitFor();
  expect((await tid(page, "access-notice-bar").innerText()).includes("reads Orbit"), "the notice does not say it reads Orbit");
  expect((await like.getAttribute("aria-pressed")) === "false", "the heart stayed on");
  await shot(page, "09-like-notice");
  await open(page, "/messages");
  const body = await text(page);
  expect(!/Message a listing owner|start a new chat/i.test(body), "its Messages tell it to message a listing owner or to start a chat");
  expect(body.includes("People who message your organization appear here"), "its empty list has no words of its own");
  expect(await page.locator('a[aria-label="New message"]').count() === 0, "its list offers a new message");
  await shot(page, "09-messages-empty");
});
await check("while it reads, a comment says why and is not kept", async () => {
  const page = await open(people.org, `/posts/${S.ids.post}`);
  const words = `A comment that must not be kept ${S.run}`;
  const box = page.locator('textarea[aria-label="Write a comment"]').first();
  if (!(await box.count())) await page.locator('button[aria-label="Comment"]').first().click();
  await box.waitFor();
  await box.fill(words);
  await page.locator('button[aria-label="Post comment"]').first().click();
  await tid(page, "access-notice-bar").waitFor();
  expect((await tid(page, "access-notice-bar").innerText()).includes("reads Orbit"), "the notice does not say it reads Orbit");
  await shot(page, "09-comment-notice");
  const cara = await open(await as("cara"), `/posts/${S.ids.post}`);
  expect(!(await text(cara)).includes(words), "a student sees the comment");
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
  // Two addresses, told apart by name: the one it signs in with, and the one its profile shows.
  const words = await form.innerText();
  expect(words.includes("Sign-in email") && words.includes("not shown on your profile") && !words.includes("Registration email"), "the section does not say it is the sign-in email");
  expect((await tid(page, "organization-contact-line").innerText()).includes("contact email"), "the section does not say what the profile shows");
  expect((await tid(page, "organization-details").innerText()).includes("Public contact email"), "the details do not call the profile's address the public contact email");
  await form.locator("#new-email").fill(`somebody-${S.run}@gmail.com`);
  await form.locator("button[type=submit]").first().click();
  await form.getByText("Use an address at your own university's domain.").waitFor();
  await shot(page, "13-email-outside-refused");
  // A university address makes Auth send its codes by email, two at once where both addresses confirm: asked through
  // the form only where the mail is caught, on a sandbox plan that takes two emails together.
  const turn = mail.ok ? await mailTurn(2) : mail;
  if (!turn.ok) {
    skip("a university address asked through the form: what Supabase Auth answers", turn.why);
    return;
  }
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
  // The profile was left showing the address it no longer signs in with: the new one is offered in its place, once.
  await tid(page, "organization-contact-stale").waitFor();
  await shot(page, "14-contact-stale");
  await tid(page, "organization-contact-stale").getByRole("button").click();
  await page.getByText("Your profile now shows").waitFor();
  await open(page, "/organization");
  expect((await tid(page, "organization-contact-line").innerText()).includes("this address as its contact email too"), "the profile does not show the new address");
  expect((await page.locator("#contactEmail").inputValue()) === NEW_EMAIL, "the details form still holds the old contact email");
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
// --- Orbit, once its address is its university's: its own post, like and comment, made through the pages ---------------------
const POST_WORDS = `Robotics meets on Thursdays ${S.run}`, COMMENT_WORDS = `See you there ${S.run}`;
let orgPost = null;
await check("on its university address it posts on Orbit through the form, and a student reads the post under its name", async () => {
  const page = await open(people.org, "/posts/new");
  expect(path(page) === "/posts/new", `the post form sent it to ${path(page)}`);
  await page.locator("#body").fill(POST_WORDS);
  await page.locator("form").filter({ has: page.locator("#body") }).locator("button[type=submit]").click();
  await page.waitForURL(/\/posts\/[0-9a-f-]{36}$/, { timeout: 60000 });
  orgPost = path(page);
  expect((await text(page)).includes(POST_WORDS), "its post does not show its words");
  expect(await tid(page, "access-notice-bar").count() === 0, "a notice shows though it may post");
  await shot(page, "14-org-post");
  const cara = await open(people.cara, orgPost);
  const body = await text(cara);
  expect(body.includes(POST_WORDS) && body.includes(ORG_NAME), "a student does not read the post under the organization's name");
  await shot(cara, "14-org-post-as-student");
});
await check("it likes a student's post and comments on it: both are kept, a student sees them, and no notice shows", async () => {
  const page = await open(people.org, `/posts/${S.ids.post}`);
  const like = page.locator('button[aria-label="Like"], button[aria-label="Unlike"]').first();
  await like.waitFor();
  expect((await like.getAttribute("aria-pressed")) === "false", "the post was liked before the tap");
  await like.click();
  await page.waitForTimeout(2500);
  expect((await like.getAttribute("aria-pressed")) === "true", "the heart did not stay on");
  const box = page.locator('textarea[aria-label="Write a comment"]').first();
  if (!(await box.count())) await page.locator('button[aria-label="Comment"]').first().click();
  await box.waitFor();
  await box.fill(COMMENT_WORDS);
  await page.locator('button[aria-label="Post comment"]').first().click();
  await page.getByText(COMMENT_WORDS).first().waitFor();
  expect(await tid(page, "access-notice-bar").count() === 0, "a notice shows though it may like and comment");
  await shot(page, "14-org-like-comment");
  // Reloaded, and as a student: what the database kept, not what the page drew.
  await open(page, `/posts/${S.ids.post}`);
  expect((await page.locator('button[aria-label="Like"], button[aria-label="Unlike"]').first().getAttribute("aria-pressed")) === "true", "the like was not kept");
  const cara = await open(people.cara, `/posts/${S.ids.post}`);
  const body = await text(cara);
  expect(body.includes(COMMENT_WORDS) && body.includes(ORG_NAME), "a student does not see the organization's comment");
  await shot(cara, "14-org-comment-as-student");
});
await check("from a university address the form still refuses an outside one", async () => {
  const page = await open(people.org, "/organization");
  const form = tid(page, "organization-email");
  await form.locator("#new-email").fill(A.org.email);
  await form.locator("button[type=submit]").first().click();
  await form.getByText("Use an address at your own university's domain.").waitFor();
  await shot(page, "15-email-way-back-refused");
});

// --- Changing the owner (migration 89) -------------------------------------------------------------------------------------------
// Who owns it now, and who is asked: Ann and Bob, changing places only when a whole change of owner went through.
let owner = "ann";
const other = () => (owner === "ann" ? "bob" : "ann");
const orgPage = `/organizations/${ORG}`;
const ask = async (username, { hour = true } = {}) => {
  if (hour) tool("hour");
  const page = await open(people.org, "/organization");
  const section = tid(page, "organization-handover");
  await section.locator("#handover-owner").fill(`@${username}`);
  await section.getByRole("button", { name: "Ask them" }).click();
  await tid(page, "organization-handover-pending").waitFor();
  return page;
};
const ownerShown = async () => { const page = await open(people.cara, orgPage); return text(page); };
/** The owner in place approves on the organization's page, with their password typed again. */
const approve = async () => {
  const page = await open(await as(owner), orgPage);
  await tid(page, "owner-release").waitFor();
  await page.fill("#owner-release-password", A[owner].password);
  await tid(page, "owner-release-accept").click();
  await page.locator('[data-testid="owner-release"][data-step="code"]').waitFor();
  return page;
};
/**
 * The organization has the code emailed to its sign-in address (one email: the caller took its turn) and enters it.
 * Auth sends one such email a minute to an address, so a second code in this walk waits for that minute first.
 */
let codeSentAt = 0;
/** The address the organization signs in with by now, and its password (a change of owner takes the password away). */
let signInAddress = A.org.email, accountPassword = A.org.password, resets = 0;
const confirmCode = async () => {
  const page = await open(people.org, "/organization");
  // The address it signs in with by now: the university's one, where the change of address above went through.
  const address = (signInAddress = (await text(page)).includes(NEW_EMAIL) ? NEW_EMAIL : A.org.email);
  const minute = codeSentAt + 65000 - Date.now();
  if (minute > 0) await page.waitForTimeout(minute);
  const sentAt = (codeSentAt = Date.now());
  await tid(page, "transfer-code-send").click();
  await page.locator("#transfer-code").waitFor();
  const caught = await caughtMail({ to: address, since: sentAt });
  const code = caught?.code ?? caught?.text.match(/\b\d{6,10}\b/)?.[0];
  expect(code, "no code was caught for the organization's sign-in address in 45 seconds");
  await page.fill("#transfer-code", code);
  await tid(page, "transfer-code-confirm").click();
  await page.locator('[data-testid="organization-handover-pending"][data-step="new_owner"]').waitFor();
  return page;
};
const noLongerAsked = async (who) => {
  const org = await open(people.org, "/organization");
  expect(await tid(org, "organization-handover-pending").count() === 0, `${who}: the organization's page still shows a request waiting`);
  expect(await tid(org, "organization-email-held").count() === 0, `${who}: its sign-in address is still held`);
  const asked = await open(await as(other()), orgPage);
  expect(await tid(asked, "owner-handover").count() === 0, `${who}: ${other()} is still asked`);
  const owning = await open(await as(owner), orgPage);
  expect(await tid(owning, "owner-release").count() === 0, `${who}: ${owner} is still asked to approve`);
  expect((await ownerShown()).includes(A[owner].username), `${who}: the owner changed`);
};
await check("it asks Bob to become its owner: he cannot accept yet, its sign-in address is held, a wrong password approves nothing, and the owner's password is the first confirmation alone", async () => {
  // No hour is moved first: its owner was invited minutes ago, and that invitation is not a change of owner.
  const page = await ask(A.bob.username, { hour: false });
  expect((await tid(page, "organization-handover-pending").getAttribute("data-step")) === "owner", "a new request does not wait for the owner");
  await tid(page, "organization-email-held").waitFor();
  expect(await tid(page, "transfer-code-send").count() === 0, "the code is offered before the owner approved");
  await shot(page, "16-transfer-asked");
  const bob = await open(await as("bob"), orgPage);
  await tid(bob, "owner-handover").waitFor();
  expect(await tid(bob, "owner-accept").count() === 0, "the person asked can accept before the other two confirmations");
  await shot(bob, "16-transfer-incoming");
  const ann = await open(people.ann, orgPage);
  await tid(ann, "owner-release").waitFor();
  await shot(ann, "16-transfer-owner");
  await ann.fill("#owner-release-password", `not-${A.ann.password}`);
  await tid(ann, "owner-release-accept").click();
  await tid(ann, "transfer-said").getByText("That password is not right").waitFor();
  expect((await tid(ann, "owner-release").getAttribute("data-step")) === "owner", "a wrong password approved");
  await approve();
  expect((await ownerShown()).includes(A.ann.username), "the owner changed on the first confirmation");
  await open(people.org, "/organization");
  await tid(people.org, "transfer-code-send").waitFor();
  await shot(people.org, "16-transfer-approved");
});
await check("the organization cancels its request: nobody is asked any more and its sign-in address is free again", async () => {
  const page = await open(people.org, "/organization");
  await tid(page, "transfer-cancel").click();
  await tid(page, "organization-handover-pending").waitFor({ state: "detached" });
  await noLongerAsked("cancelled by the organization");
});
await check("the person asked declines: the request ends and the owner stays", async () => {
  await ask(A.bob.username);
  const bob = await open(people.bob, orgPage);
  await tid(bob, "owner-handover").waitFor();
  await tid(bob, "owner-decline").click();
  await bob.waitForTimeout(3000);
  await noLongerAsked("declined by the person asked");
  await shot(people.org, "17-transfer-declined");
});
await check("the owner in place cancels: the request ends and the owner stays", async () => {
  await ask(A.bob.username);
  const ann = await open(people.ann, orgPage);
  await tid(ann, "owner-release").waitFor();
  await tid(ann, "owner-release-decline").click();
  await ann.waitForTimeout(3000);
  await noLongerAsked("cancelled by the owner");
  await shot(ann, "17-transfer-kept");
});
await check("staff are offered no approval for an owner who can approve, and end the request in the console: the owner stays, and the row no longer shows it", async () => {
  await ask(A.bob.username);
  const staff = await open(people.staff, "/admin/events");
  const row = staffRow(staff);
  await row.locator('[data-testid="organization-handover-row"]').waitFor();
  expect(await row.locator('[data-testid="organization-handover-approve"]').count() === 0, "staff are offered an approval while the owner can approve");
  await shot(staff, "18-console-transfer");
  await row.locator('[data-testid="organization-handover-end"]').click();
  await staff.waitForTimeout(3000);
  await open(staff, "/admin/events");
  expect(await staffRow(staff).locator('[data-testid="organization-handover-row"]').count() === 0, "the console still lists the request");
  await shot(staff, "18-console-transfer-ended");
  await noLongerAsked("ended by staff");
});
/** The organization's account at the login page, with a password. Returns its page, wherever that landed. */
const logInAccount = async (password) => {
  const page = await open(people.org, "/login");
  expect(path(page) === "/login", `the account's browser was not asked to log in: it is at ${path(page)}`);
  await page.fill("#email", signInAddress);
  await page.fill("#password", password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForTimeout(3000);
  return page;
};
/**
 * After a change of owner: the account is closed, and its new owner opens it as a person would. The browser it was
 * signed in on is at the login page and the password it had is refused; a new password is chosen on the reset page
 * (reached by a one-time address from the account tool: what a "Forgot password" email links to, without the email);
 * logging in with it shows the closed panel, which gives a code for that password; the owner types the code with
 * their own password on the organization's page (a wrong code first); the account's password once more opens it.
 */
const openAccount = async (ownerKey, shots) => {
  // The browser the account was signed in on: its session ended with the change.
  const old = await logInAccount(accountPassword);
  expect(path(old) === "/login" && /don't match|not right|Invalid|incorrect/i.test(await text(old)), `the password it had was not refused: ${path(old)}`);
  if (shots) await shot(old, `${shots}-old-password`);
  const owning = await open(await as(ownerKey), orgPage);
  await tid(owning, "organization-account-to-open").waitFor();
  expect(await tid(owning, "owner-transfer-open").count() === 0, "the owner is offered a new change of owner while the account is closed");
  if (shots) await shot(owning, `${shots}-owner-card`);
  // A new password, on the reset page.
  const password = `Ob-${S.run}-${++resets}-${Math.random().toString(36).slice(2, 8)}!`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const reset = await ctx.newPage();
  reset.setDefaultTimeout(45000);
  reset.on("request", (r) => { if (r.url().includes(PRODUCTION)) production++; });
  await reset.goto(tool("recover", BASE), { waitUntil: "load" });
  await reset.waitForURL((u) => u.pathname === "/reset-password", { timeout: 30000 });
  await reset.locator("#password").waitFor({ timeout: 30000 });
  await reset.fill("#password", password);
  await reset.fill("#confirm", password);
  await reset.locator("button[type=submit]").first().click();
  await reset.getByText("Your password is changed.").waitFor({ timeout: 30000 });
  // The link's own session is not the account either: its page is the closed panel.
  await open(reset, "/");
  expect(path(reset) === "/organization", `the reset link's session landed on ${path(reset)}`);
  await tid(reset, "organization-account-closed").waitFor();
  await ctx.close();
  // Logging in with the new password: the closed panel, never the account.
  const page = await logInAccount(password);
  await open(page, "/");
  expect(path(page) === "/organization", `with a new password alone the account landed on ${path(page)}`);
  const panel = tid(page, "organization-account-closed");
  await panel.waitFor();
  expect(await tid(page, "organization-handover").count() === 0 && await tid(page, "organization-email").count() === 0, "the closed account is offered its forms");
  if (shots) await shot(page, `${shots}-closed`);
  await page.fill("#account-closed-password", `not-${password}`);
  await tid(page, "organization-account-closed-submit").click();
  await tid(page, "organization-account-closed-said").getByText("That password is not right").waitFor();
  expect(await tid(page, "organization-account-code").count() === 0, "a wrong password was given a code");
  await page.fill("#account-closed-password", password);
  await tid(page, "organization-account-closed-submit").click();
  await tid(page, "organization-account-code").waitFor();
  const code = (await tid(page, "organization-account-code").innerText()).replace(/\D/g, "");
  expect(code.length === 8, `the code shown has ${code.length} digits`);
  // The owner approves it from their own account: a wrong code first, then the right one.
  await open(owning, orgPage);
  await owning.fill("#account-open-code", String((Number(code) + 1) % 1e8).padStart(8, "0"));
  await owning.fill("#account-open-password", A[ownerKey].password);
  await tid(owning, "organization-account-approve").click();
  await tid(owning, "transfer-said").getByText("That code is not right").waitFor();
  await owning.fill("#account-open-code", code);
  await owning.fill("#account-open-password", A[ownerKey].password);
  await tid(owning, "organization-account-approve").click();
  // The form goes with the approval; what it said stays on the page until it is opened again.
  await tid(owning, "organization-account-to-open").waitFor({ state: "detached" });
  await tid(owning, "organization-account-opened").getByText("Approved").waitFor();
  if (shots) await shot(owning, `${shots}-approved`);
  // The account's browser is from before the approval: the password once more, and it is the account again.
  await open(page, "/");
  expect(path(page) === "/organization" && (await tid(page, "organization-account-closed").getAttribute("data-why")) === "sign_in", "the browser that showed the code is the account without typing the approved password");
  await page.fill("#account-closed-password", password);
  await tid(page, "organization-account-closed-submit").click();
  await tid(page, "organization-open").waitFor();
  if (shots) await shot(page, `${shots}-open`);
  await open(page, "/");
  expect(path(page) === "/", `the opened account landed on ${path(page)}`);
  accountPassword = password;
};
// A whole change of owner needs the code Auth emails to the organization's sign-in address: one email each.
const WHOLE = "the three confirmations in order: the owner's password, the emailed code, then Bob accepts and is the owner at once";
const BACK = "the new owner hands it back from his own account: asking with his password is his approval, the organization confirms a second code, and Ann accepts";
const wholeTurn = mail.ok ? await mailTurn() : mail;
if (!wholeTurn.ok) skip(WHOLE, wholeTurn.why);
else await check(WHOLE, async () => {
  await ask(A.bob.username);
  await approve();
  const page = await confirmCode();
  await shot(page, "19-transfer-code-confirmed");
  expect((await ownerShown()).includes(A.ann.username), "the owner changed before the new owner accepted");
  const bob = await open(people.bob, orgPage);
  await tid(bob, "owner-accept").click();
  await bob.waitForTimeout(3000);
  expect((await ownerShown()).includes(A.bob.username), "Bob is not shown as the owner");
  owner = "bob";
  const ann = await open(people.ann, orgPage);
  expect(await tid(ann, "owner-step-down").count() === 0 && await tid(ann, "owner-transfer-open").count() === 0 && await tid(ann, "organization-account-to-open").count() === 0, "the previous owner still has an owner's buttons");
  await shot(people.cara, "19-transfer-done");
});
const OPENED = "the change closed the organization's account: its browser is sent to log in and the password it had is refused; a new password alone shows the closed panel and a code; the new owner approves it with the code and his own password; the password once more opens the account";
if (owner !== "bob") skip(OPENED, "the change of owner before it did not happen");
else await check(OPENED, async () => {
  await openAccount("bob", "19-account");
  expect((await ownerShown()).includes(A.bob.username), "the owner changed while the account was opened");
});
const backTurn = owner === "bob" ? (mail.ok ? await mailTurn() : mail) : { ok: false, why: "the change of owner before it did not happen" };
if (!backTurn.ok) skip(BACK, backTurn.why);
else await check(BACK, async () => {
  tool("hour");
  const bob = await open(people.bob, orgPage);
  await tid(bob, "owner-transfer-open").click();
  await bob.fill("#owner-transfer-username", `@${A.ann.username}`);
  await bob.fill("#owner-transfer-password", A.bob.password);
  await tid(bob, "owner-transfer-ask").click();
  await bob.locator('[data-testid="owner-release"][data-step="code"]').waitFor();
  await shot(bob, "19-transfer-back-asked");
  await confirmCode();
  const ann = await open(people.ann, orgPage);
  await tid(ann, "owner-accept").click();
  await ann.waitForTimeout(3000);
  expect((await ownerShown()).includes(A.ann.username), "Ann is not the owner again");
  owner = "ann";
  await shot(people.cara, "19-transfer-back-done");
  // Closed again by this change: Ann opens it, so the account is there for what follows.
  await openAccount("ann", null);
});

// --- Tabs a student keeps open from before the closing ------------------------------------------------------------------------
const STALE_WORDS = `Still on? ${S.run}`;
const likeIn = (scope) => scope.locator('button[aria-label="Like"], button[aria-label="Unlike"]').first();
/** The card on Home: the nearest thing around the post's words that holds a heart. */
const cardOn = (page) => page.getByText(POST_WORDS).first().locator('xpath=ancestor::*[.//button[@aria-label="Like" or @aria-label="Unlike"]][1]');
const live = { home: null, post: null, profile: null }, deaf = { home: null, post: null, save: null };
// What the tabs that hear the announcement ask for between the closing and the post leaving: the feed is not read again.
const asked = [];
let closingAt = 0;
await check("before the closing, a student has Home, the organization's post and its profile open in tabs that hear the database, and Home and the post twice more in tabs that do not", async () => {
  const bob = await as("bob");
  const tab = async (hears) => {
    const page = await bob.context().newPage();
    page.setDefaultTimeout(45000);
    page.on("request", (r) => { if (r.url().includes(PRODUCTION)) production++; });
    // A tab that missed the announcement: its Realtime socket opens and nothing ever answers it, as on a laptop that
    // slept through it. Everything else it sends goes out as usual.
    if (!hears) await page.routeWebSocket(/\/realtime\/v1\/websocket/, () => undefined);
    else page.on("request", (r) => { if (closingAt && (/\/rest\/v1\//.test(r.url()) || r.headers()["next-action"])) asked.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    return page;
  };
  for (const k of Object.keys(live)) live[k] = await tab(true);
  for (const k of Object.keys(deaf)) deaf[k] = await tab(false);
  for (const page of [live.home, deaf.home]) {
    await open(page, "/");
    expect((await text(page)).includes(POST_WORDS), "the organization's post is not on the student's Home");
  }
  for (const page of [live.post, deaf.post, deaf.save]) {
    await open(page, orgPost);
    expect((await text(page)).includes(POST_WORDS), "the organization's post does not open for the student");
  }
  expect((await likeIn(deaf.home).count()) > 0 && (await likeIn(cardOn(deaf.home)).getAttribute("aria-pressed")) === "false", "the student had liked it already");
  await open(live.profile, `/profile/${A.org.id}`);
  expect((await text(live.profile)).includes(ORG_NAME) && !(await gone(live.profile)), "the organization's profile does not open for the student");
  // The listening tabs have joined by now: a moment for the last of them.
  await live.profile.waitForTimeout(4000);
});

// --- The owner steps down ----------------------------------------------------------------------------------------------------
await check("the owner steps down: the account is closed again, its event and its profile gone for students", async () => {
  const owning = await open(people[owner], orgPage);
  await tid(owning, "owner-step-down").click();
  closingAt = Date.now();
  await tid(owning, "owner-step-down-confirm").click();
  await owning.waitForTimeout(3000);
  const page = await open(people.org, "/");
  expect(path(page) === "/organization", `the organization landed on ${path(page)}`);
  await tid(page, "organization-waiting").waitFor();
  await shot(page, "19-closed-again");
  await open(people.cara, orgEvent);
  expect(await gone(people.cara) && !(await text(people.cara)).includes(titles.org), "its event still shows to a student");
  await open(people.cara, `/profile/${A.org.id}`);
  expect(await gone(people.cara), "its profile still shows to a student");
});
await check("…and what it posted closes with it: a student's Home and the post it commented on open as before, without it, and its own post is gone", async () => {
  const cara = people.cara;
  await open(cara, "/");
  let body = await text(cara);
  expect(path(cara) === "/" && !(await errorScreen(cara)), `Home did not open for a student: ${body.slice(0, 160)}`);
  expect(!body.includes(POST_WORDS), "its post is still on a student's Home");
  await shot(cara, "20-home-after-close");
  await open(cara, `/posts/${S.ids.post}`);
  body = await text(cara);
  expect(!(await errorScreen(cara)) && !(await gone(cara)), `the student's post did not open: ${body.slice(0, 160)}`);
  expect(!body.includes(COMMENT_WORDS) && !body.includes(ORG_NAME), "its comment or its name is still under the student's post");
  await shot(cara, "20-post-after-close");
  await open(cara, orgPost);
  expect(await gone(cara) && !(await text(cara)).includes(POST_WORDS), "its own post still opens for a student");
  // The person it named still reads it, as they still read its profile.
  await open(people[owner], orgPost);
  expect((await text(people[owner])).includes(POST_WORDS) && !(await errorScreen(people[owner])), "the person it named no longer reads its post");
});
await check("…and the tabs that heard the closing lost it by themselves: Home is without the post, the post's page and the profile say it is no longer available, with no reload and no second read of the feed", async () => {
  // None of the three was reloaded or touched: the database's one announcement did it.
  await tid(live.post, "content-unavailable").waitFor({ timeout: 20000 });
  expect(!(await text(live.post)).includes(POST_WORDS), "the post's page still shows its words");
  expect((await text(live.post)).includes("This post is no longer available"), "the post's page does not say the post is gone");
  await shot(live.post, "21-open-post-left");
  await live.home.getByText(POST_WORDS).first().waitFor({ state: "detached", timeout: 20000 });
  expect(!(await errorScreen(live.home)) && path(live.home) === "/", "Home did not stay as it was");
  await shot(live.home, "21-open-home-left");
  await tid(live.profile, "content-unavailable").waitFor({ timeout: 20000 });
  expect((await text(live.profile)).includes("This account is no longer available"), "the profile does not say the account is gone");
  await shot(live.profile, "21-open-profile-left");
  const reads = asked.filter((a) => /feed_posts|post_comments|post_likes|stories|profiles|rpc\//.test(a));
  note(`the three listening tabs sent ${asked.length} request(s) to the database or the site's actions after the closing${asked.length ? `: ${[...new Set(asked)].join(", ").slice(0, 300)}` : ""}`);
  expect(reads.length === 0, `a listening tab read the database again to drop the post: ${reads.join(", ")}`);
  for (const page of Object.values(live)) await page.close();
});
await check("…and a tab that missed the closing is told when its like is refused: Home's card says the post is no longer available and that nothing was sent, and leaves", async () => {
  const page = deaf.home;
  expect((await text(page)).includes(POST_WORDS), "the deaf Home lost the post without a tap: it was not deaf");
  await likeIn(cardOn(page)).click();
  const bar = tid(page, "content-unavailable-bar");
  await bar.waitFor({ timeout: 20000 });
  const said = (await bar.innerText()).replace(/\s+/g, " ").trim();
  expect(/This post is no longer available/.test(said) && /Nothing was sent\./.test(said), `the notice says: ${said}`);
  await shot(page, "22-refused-like-notice");
  await page.getByText(POST_WORDS).first().waitFor({ state: "detached", timeout: 15000 });
  await bar.getByRole("button", { name: "Close" }).click();
  await bar.waitFor({ state: "detached" });
  await page.close();
});
await check("…a comment from such a tab is refused with the same notice, nothing is added, and the post's page then says the post is no longer available", async () => {
  const page = deaf.post;
  expect((await text(page)).includes(POST_WORDS), "the deaf post's page lost the post without a tap: it was not deaf");
  const box = page.locator('textarea[aria-label="Write a comment"]').first();
  if (!(await box.count())) await page.locator('button[aria-label="Comment"]').first().click();
  await box.waitFor();
  await box.fill(STALE_WORDS);
  await page.locator('button[aria-label="Post comment"]').first().click();
  const bar = tid(page, "content-unavailable-bar");
  await bar.waitFor({ timeout: 20000 });
  const said = (await bar.innerText()).replace(/\s+/g, " ").trim();
  expect(/This post is no longer available/.test(said) && /Nothing was sent\./.test(said), `the notice says: ${said}`);
  await tid(page, "content-unavailable").waitFor({ timeout: 15000 });
  expect(!(await text(page)).includes(STALE_WORDS) || (await box.count()) === 0, "the refused comment is shown as posted");
  await shot(page, "22-refused-comment-notice");
  await page.close();
});
await check("…and a save from such a tab likewise: the notice, and no bookmark kept", async () => {
  const page = deaf.save;
  expect((await text(page)).includes(POST_WORDS), "the second deaf post's page lost the post without a tap: it was not deaf");
  await page.locator('button[aria-label="Save"]').first().click();
  const bar = tid(page, "content-unavailable-bar");
  await bar.waitFor({ timeout: 20000 });
  const said = (await bar.innerText()).replace(/\s+/g, " ").trim();
  expect(/This post is no longer available/.test(said) && /Nothing was sent\./.test(said), `the notice says: ${said}`);
  await tid(page, "content-unavailable").waitFor({ timeout: 15000 });
  await shot(page, "22-refused-save-notice");
  // Read again: Home without it, its page not found, nothing of the student's on its Saved page; and the person it
  // named, who still reads the post, finds no comment kept.
  await open(page, "/");
  expect(!(await errorScreen(page)) && !(await text(page)).includes(POST_WORDS), "reloaded, Home still shows the post or did not open");
  await open(page, orgPost);
  expect(await gone(page), "reloaded, the post's page still opens for the student");
  await open(page, "/saved");
  expect(!(await errorScreen(page)) && !(await text(page)).includes(POST_WORDS), "the refused save is on the student's Saved page");
  await page.close();
  await open(people[owner], orgPost);
  const forAnn = await text(people[owner]);
  expect(forAnn.includes(POST_WORDS) && !forAnn.includes(STALE_WORDS), "the comment sent from the deaf tab was written");
});

await browser.close();
console.log(`  ${production === 0 ? "✓" : "✗"} requests to production: ${production}`);
if (notes.some((n) => n.startsWith("page error"))) for (const n of notes.filter((x) => x.startsWith("page error"))) console.log(`  ! ${n}`);
console.log(`${failures || production ? "✗" : "✓"} organization accounts in a browser: ${passes} passed, ${failures} failed${skips ? `, ${skips} SKIPPED and not verified (they send email: see each)` : ""} (screenshots in apps/web/e2e/screenshots/organization-accounts/)`);
process.exit(failures || production ? 1 : 0);
