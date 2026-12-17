// Staff hiding an organization account and showing it again, by the buttons themselves, in a browser against sites that
// point at the staging project (never production): the website's console (/admin/events: Hide, Restore, Unverify) and
// the Master Admin Portal (/support: Verify and Hide for an organization that waits for verification; /organizations:
// every organization, with Verify or Unverify, Hide and Restore, a confirmation before an open one is taken down, and
// the note in the audit log). After each button, what a student reads: through the REST API under row-level security
// (the organization's profile, its posts, its comments, its Stories) and on the website (its post's page, its profile,
// Home). And who the portal's page lets in: nobody without the second factor, no student. One more tab of the student's
// is left on the organization's profile with its Realtime socket cut, so that it misses the closing: its Message button
// then opens no chat and says the account is no longer available.
// mail: none: it signs in accounts that exist and presses staff buttons; no form here makes Auth send an email.
//
// It needs migration 82 on staging, the accounts of supabase/tests/staging/organization-e2e-accounts.mjs, and the
// organization open with a post of its own, which the walk of organization-accounts.mjs leaves when stopped there:
//   STOP_AFTER="it likes a student's post and comments on it" … node apps/web/e2e/organization-accounts.mjs
// Then, with the website built for staging on BASE (see that script's header) and the portal the same way
// (NEXT_PUBLIC_SITE_URL=http://localhost:3063 npm run build -w admin; npx next start -p 3063 in apps/admin):
//   BASE=http://localhost:3062 ADMIN_BASE=http://localhost:3063 PLAYWRIGHT_CHANNEL=chrome node apps/web/e2e/organization-hide.mjs
// It ends as it began: the organization verified, shown and open. Screenshots go to e2e/screenshots/organization-hide/.
import fs from "node:fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { totp } from "../../../supabase/tests/staging/mfa.mjs";

const BASE = (process.env.BASE ?? "http://localhost:3062").replace(/\/$/, "");
const ADMIN = (process.env.ADMIN_BASE ?? "http://localhost:3063").replace(/\/$/, "");
const PRODUCTION = "dskbzoqreandwwpxiplh";
const STATE = new URL("../../../supabase/tests/staging/.organization-e2e.json", import.meta.url);
const SHOTS = new URL("./screenshots/organization-hide/", import.meta.url);
if (!fs.existsSync(STATE)) throw new Error("No accounts: run supabase/tests/staging/organization-e2e-accounts.mjs create first.");
const S = JSON.parse(fs.readFileSync(STATE, "utf8"));
if (S.url.includes(PRODUCTION)) throw new Error("The state file names production: refusing.");
for (const site of [BASE, ADMIN]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(site)) throw new Error(`${site} is not a local build: this script presses staff buttons and runs against local sites on staging only.`);
const A = S.accounts, ORG_NAME = A.org.name, ORG_PROFILE = A.org.id;
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0, passes = 0, production = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
const check = async (name, fn) => { try { await fn(); ok(name); } catch (e) { fail(name, e); } };
const expect = (cond, message) => { if (!cond) throw new Error(message); };
const note = (text) => console.log(`    ${text}`);

// --- What a student reads, through the API ------------------------------------------------------------------------------
const cara = createClient(S.url, S.anon, { auth: { persistSession: false, autoRefreshToken: false } });
{
  const { error } = await cara.auth.signInWithPassword({ email: A.cara.email, password: A.cara.password });
  if (error) throw new Error(`the student's sign-in: ${error.message}`);
}
const rows = async (query) => { const { data, error } = await query; if (error) throw new Error(error.message); return data; };
/** The organization as the student may read it now: its profile, its posts (a Reel is one), its comments, its Stories. */
const studentReads = async () => ({
  profile: (await rows(cara.from("profiles").select("id").eq("id", ORG_PROFILE))).length,
  posts: (await rows(cara.from("feed_posts").select("id").eq("author_id", ORG_PROFILE))).length,
  comments: (await rows(cara.from("post_comments").select("id").eq("user_id", ORG_PROFILE))).length,
  stories: (await rows(cara.from("stories").select("id").eq("author_id", ORG_PROFILE))).length,
});
const nothing = (r) => r.profile + r.posts + r.comments + r.stories === 0;
const open0 = await studentReads();
if (!open0.profile || !open0.posts) throw new Error(`The organization is not open with a post of its own (a student reads ${JSON.stringify(open0)}): run organization-accounts.mjs with STOP_AFTER first.`);
const POST = (await rows(cara.from("feed_posts").select("id").eq("author_id", ORG_PROFILE).eq("kind", "post").limit(1)))[0]?.id;
if (!POST) throw new Error("The organization has no Orbit post.");
const same = (r) => r.profile === open0.profile && r.posts === open0.posts && r.comments === open0.comments && r.stories === open0.stories;

// --- Browsers -----------------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  page.on("request", (r) => { if (r.url().includes(PRODUCTION)) production++; });
  return page;
}
// An authenticator's code is taken once: a second sign-in waits for the next one.
let lastCode = "";
async function code(secret, page) {
  for (;;) {
    const left = 30 - (Math.floor(Date.now() / 1000) % 30);
    const now = totp(secret);
    if (left >= 5 && now !== lastCode) return (lastCode = now);
    await page.waitForTimeout(1000);
  }
}
const settle = async (page) => {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
  for (let last = "", n = 0; n < 3; ) { await page.waitForTimeout(400); if (page.url() === last) n++; else { last = page.url(); n = 0; } }
  return page;
};
const open = async (page, url) => { await page.goto(url, { waitUntil: "load" }); return settle(page); };
const text = (page) => page.locator("body").innerText();
const errorScreen = async (page) => /Something went wrong|Application error|Unhandled Runtime Error/.test(await text(page));
const shot = (page, name) => page.screenshot({ path: new URL(`${name}.png`, SHOTS).pathname, fullPage: true });

/** The website, signed in: a student, or staff past their second factor. `prepare` runs on the page before it opens anything. */
async function website(key, prepare) {
  const page = await newPage(), u = A[key];
  if (prepare) await prepare(page);
  await page.goto(`${BASE}/login`);
  await page.fill("#email", u.email);
  await page.fill("#password", u.password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 60000 });
  if (u.totp) {
    await page.goto(`${BASE}/two-factor`);
    const field = page.locator("input[inputmode=numeric]").first();
    await field.waitFor();
    await field.fill(await code(u.totp, page));
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/two-factor"), { timeout: 60000 });
  }
  return page;
}
/** The portal's login form, filled in and sent: the page it lands on is the caller's to judge. */
async function portalLogin(page, u, next) {
  await page.goto(`${ADMIN}/login?next=${encodeURIComponent(next)}`);
  await page.waitForLoadState("networkidle");
  await page.fill("#email", u.email);
  await page.fill("#password", u.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
}
/** The portal, signed in as staff: it asks for the second factor before any page. `before` runs while it still waits for the code. */
async function portal(before) {
  const page = await newPage(), u = A.staff;
  await portalLogin(page, u, "/support");
  // The code's field, not the words "two-factor": the login page says them too, before the password is taken.
  const field = page.locator("input[name='code']");
  await field.waitFor();
  await page.waitForLoadState("networkidle");
  if (before) await before(page);
  await field.waitFor();
  await field.fill(await code(u.totp, page));
  await field.press("Enter");
  await page.getByRole("heading", { name: "Support", exact: true }).first().waitFor();
  return page;
}

console.log(`Hiding an organization by the staff buttons: ${BASE} (console) and ${ADMIN} (portal) against staging (accounts of run ${S.run})`);
const consoleRow = (page) => page.locator("li").filter({ has: page.locator('[data-testid="organization-account-row"]') }).filter({ hasText: ORG_NAME });
// The portal's row, on Support and on Organizations: once a button answered, the buttons give way to the answer
// ("Hidden", "Verified …") until the list is read again, and then the row offers the next ones.
const portalRow = (page) => page.locator('li[data-testid="organization-row"]').filter({ hasText: ORG_NAME }).filter({ hasText: "Account" });
const pill = (row, words) => row.getByText(words, { exact: true });
/**
 * A press on one of the portal row's buttons, waited out: the button gives way to the answer, or the list was read
 * again and the row changed its buttons or left. Moving on sooner would cut the request short.
 */
async function press(page, row, name) {
  const pressed = button(row, name);
  await pressed.click();
  await pressed.waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}
/** The portal's Organizations page, by standing ("" for all) and search. */
const organizations = (page, show = "", q = "") => open(page, `${ADMIN}/organizations${show || q ? `?${new URLSearchParams({ ...(show ? { show } : {}), ...(q ? { q } : {}) })}` : ""}`);
const button = (row, name) => row.getByRole("button", { name, exact: true });
/** What the student's own browser shows of the organization: its post's page, its profile, Home. */
async function studentSees(page) {
  const seen = {};
  for (const [key, path] of [["post", `/posts/${POST}`], ["profile", `/profile/${ORG_PROFILE}`], ["home", "/"]]) {
    await open(page, BASE + path);
    expect(!(await errorScreen(page)), `${path} shows an error screen`);
    seen[key] = (await text(page)).includes(ORG_NAME);
  }
  return seen;
}

/** The student's chats with the organization, as she reads them (none: she never wrote to it). */
const chatsWithIt = async () => (await rows(cara.from("conversation_members").select("conversation_id").eq("user_id", ORG_PROFILE))).length;

let staff, student, deaf, desk;
try {
  staff = await website("staff");
  student = await website("cara");
  // A tab that will not hear the closing: its Realtime socket is never answered, as on a laptop that was asleep.
  deaf = await website("cara", (page) => page.routeWebSocket(/\/realtime\/v1\/websocket/, () => undefined));
  await open(deaf, `${BASE}/profile/${ORG_PROFILE}`);

  await check("the console lists the organization verified and shown, with Unverify and Hide; a student reads it and sees its post and its profile", async () => {
    await open(staff, `${BASE}/admin/events`);
    expect(!(await errorScreen(staff)), "the console shows an error screen");
    const row = consoleRow(staff);
    await row.waitFor();
    await button(row, "Unverify").waitFor();
    await button(row, "Hide").waitFor();
    expect(!(await row.getByText("hidden", { exact: true }).count()), "the row already says hidden");
    const seen = await studentSees(student);
    expect(seen.post && seen.profile, `the student's browser: ${JSON.stringify(seen)}`);
    await shot(staff, "01-console-shown");
  });

  await check("the console's Hide: the row says hidden and offers Restore; the student reads none of it, and its post's page, its profile and Home are without it", async () => {
    const row = consoleRow(staff);
    await row.getByPlaceholder("Note for the audit log (optional)").fill(`Browser check ${S.run}: hide`);
    await button(row, "Hide").click();
    await button(row, "Restore").waitFor();
    await row.getByText("hidden", { exact: true }).waitFor();
    const reads = await studentReads();
    expect(nothing(reads), `hidden, the student still reads ${JSON.stringify(reads)}`);
    const seen = await studentSees(student);
    expect(!seen.post && !seen.profile && !seen.home, `hidden, the student's browser still shows it: ${JSON.stringify(seen)}`);
    await shot(staff, "02-console-hidden");
    await open(student, `${BASE}/posts/${POST}`);
    await shot(student, "02-student-post-hidden");
    note(`its post's page says: ${(await text(student)).split("\n").map((l) => l.trim()).filter((l) => /not|no longer|removed|unavailable/i.test(l))[0] ?? "(no such line)"}`);
  });

  await check("a tab that missed the closing: Message on the profile it still shows opens no chat, says the account is no longer available, and the profile leaves the page", async () => {
    const message = deaf.getByRole("button", { name: "Message", exact: true });
    expect((await text(deaf)).includes(ORG_NAME) && (await message.count()) > 0, "the tab left open no longer shows the profile with its Message button");
    const before = await chatsWithIt();
    await message.first().click();
    const bar = deaf.locator('[data-testid="content-unavailable-bar"]');
    await bar.waitFor();
    const said = (await bar.innerText()).replace(/\s+/g, " ").trim();
    expect(said.includes("This account is no longer available. It was closed or removed. Nothing was sent."), `the bar says: ${said}`);
    await deaf.locator('[data-testid="content-unavailable"]').first().waitFor();
    expect(!(await message.count()), "the Message button stayed on the page");
    expect(new URL(deaf.url()).pathname === `/profile/${ORG_PROFILE}`, `the tab moved to ${deaf.url()}`);
    expect((await chatsWithIt()) === before && before === 0, `the student's chats with it: ${before} before, ${await chatsWithIt()} after`);
    note(`the bar says: ${said}`);
    await shot(deaf, "02-student-message-refused");
  });

  await check("the console's Restore: the row is shown again with Hide; the student reads all of it again and sees its post and its profile", async () => {
    const row = consoleRow(staff);
    await button(row, "Restore").click();
    await button(row, "Hide").waitFor();
    expect(!(await row.getByText("hidden", { exact: true }).count()), "the row still says hidden");
    const reads = await studentReads();
    expect(same(reads), `restored, the student reads ${JSON.stringify(reads)}, before ${JSON.stringify(open0)}`);
    const seen = await studentSees(student);
    expect(seen.post && seen.profile, `restored, the student's browser: ${JSON.stringify(seen)}`);
  });

  await check("the console's Unverify: the row waits for verification and offers Verify; the account is closed, the student reads none of it", async () => {
    const row = consoleRow(staff);
    await button(row, "Unverify").click();
    await button(row, "Verify").waitFor();
    await row.getByText("awaiting verification", { exact: true }).waitFor();
    const reads = await studentReads();
    expect(nothing(reads), `unverified, the student still reads ${JSON.stringify(reads)}`);
  });

  // --- The Master Admin Portal ------------------------------------------------------------------------------------------
  let asked = "";
  desk = await portal(async (page) => {
    // Signed in with the password alone: the page of organizations is not reachable without the second factor.
    await page.goto(`${ADMIN}/organizations`);
    await settle(page);
    asked = new URL(page.url()).pathname;
    await page.goto(`${ADMIN}/security?next=${encodeURIComponent("/support")}`);
    await page.waitForLoadState("networkidle");
  });
  await check("the portal asks for the second factor before Organizations opens, and a student's account is shown no page of it", async () => {
    expect(asked.startsWith("/security"), `with the password alone, /organizations opened ${asked}`);
    const page = await newPage();
    try {
      await portalLogin(page, A.cara, "/organizations");
      await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 60000 }).catch(() => undefined);
      await settle(page);
      const at = new URL(page.url()).pathname;
      expect(at.startsWith("/no-access") || at.startsWith("/login"), `a student landed on ${at}`);
      await page.goto(`${ADMIN}/organizations`);
      await settle(page);
      expect(!(await page.locator('li[data-testid="organization-row"]').count()), "a student is shown organizations in the portal");
      expect(!new URL(page.url()).pathname.startsWith("/organizations"), `a student opened ${page.url()}`);
    } finally {
      await page.context().close();
    }
  });

  await check("the portal's Support page lists it among the organizations asking to be verified, with Verify and Hide and no Restore, and links to all organizations", async () => {
    expect(!(await errorScreen(desk)), "the portal shows an error screen");
    const row = portalRow(desk);
    await row.waitFor();
    await button(row, "Verify").waitFor();
    await button(row, "Hide").waitFor();
    expect(!(await button(row, "Restore").count()), "a Restore button on a shown organization");
    await desk.getByRole("link", { name: /All organizations/ }).waitFor();
    await shot(desk, "03-portal-waiting");
  });

  await check("the portal's Hide on Support: no question for an organization students do not see, it answers Hidden, leaves Support's list, and the console shows it hidden", async () => {
    const row = portalRow(desk);
    let questions = 0;
    const count = (d) => { questions++; void d.accept(); };
    desk.on("dialog", count);
    await row.getByPlaceholder("Note for the audit log (optional)").fill(`Browser check ${S.run}: hide in the portal`);
    await press(desk, row, "Hide");
    desk.off("dialog", count);
    expect(questions === 0, "it asked before hiding an organization that was closed already");
    await shot(desk, "04-portal-hidden");
    await open(desk, `${ADMIN}/support`);
    expect(!(await desk.getByText(ORG_NAME).count()), "hidden, Support still lists it");
    await open(staff, `${BASE}/admin/events`);
    const at = consoleRow(staff);
    await at.getByText("hidden", { exact: true }).waitFor();
    await button(at, "Restore").waitFor();
    expect(nothing(await studentReads()), "hidden and unverified, the student reads something of it");
  });

  await check("the portal's Organizations page lists it under Hidden, with Restore; Restore there shows it again, back in Support's list, still closed while it waits", async () => {
    await organizations(desk, "hidden");
    expect(!(await errorScreen(desk)), "Organizations shows an error screen");
    await desk.getByRole("heading", { name: "Organizations", exact: true }).first().waitFor();
    const row = portalRow(desk);
    await row.waitFor();
    await pill(row, "hidden").waitFor();
    await pill(row, "closed to students").waitFor();
    expect(!(await button(row, "Hide").count()), "a Hide button on a hidden organization");
    await shot(desk, "05-portal-organizations-hidden");
    await row.getByPlaceholder("Note for the audit log (optional)").fill(`Browser check ${S.run}: restore in the portal`);
    await press(desk, row, "Restore");
    // Read again, the Hidden list no longer has it; every standing does, without the pill.
    await organizations(desk);
    const all = portalRow(desk);
    await all.waitFor();
    expect(!(await pill(all, "hidden").count()), "restored, the row still says hidden");
    await button(all, "Verify").waitFor();
    await button(all, "Hide").waitFor();
    await organizations(desk, "hidden");
    expect(!(await portalRow(desk).count()), "restored, the Hidden list still has it");
    await open(desk, `${ADMIN}/support`);
    await portalRow(desk).waitFor();
    expect(nothing(await studentReads()), "shown but unverified, the student reads something of it");
  });

  await check("the portal's Verify: it answers Verified, the account is open, and the student reads all of it again and sees its post and its profile", async () => {
    const row = portalRow(desk);
    await press(desk, row, "Verify");
    await shot(desk, "06-portal-verified");
    await organizations(desk, "verified");
    const at = portalRow(desk);
    await at.waitFor();
    await pill(at, "verified").waitFor();
    await pill(at, "open to students").waitFor();
    const reads = await studentReads();
    expect(same(reads), `verified again, the student reads ${JSON.stringify(reads)}, before ${JSON.stringify(open0)}`);
    const seen = await studentSees(student);
    expect(seen.post && seen.profile, `verified again, the student's browser: ${JSON.stringify(seen)}`);
  });

  const HIDE_NOTE = `Browser check ${S.run}: hide an open one in the portal`;
  await check("the portal's Hide of an open organization asks first: refused, nothing changes; accepted, it is hidden, closed to students, and the student reads none of it", async () => {
    await organizations(desk, "verified");
    let row = portalRow(desk);
    await row.waitFor();
    await button(row, "Unverify").waitFor();
    let question = "";
    desk.once("dialog", (d) => { question = d.message(); void d.dismiss(); });
    await button(row, "Hide").click();
    await desk.waitForTimeout(1500);
    expect(question.includes(ORG_NAME) && /posts, Reels, Stories and comments/.test(question), `the question was: ${question || "(none)"}`);
    expect(same(await studentReads()), "refused at the question, something was hidden all the same");
    await button(row, "Hide").waitFor();
    await row.getByPlaceholder("Note for the audit log (optional)").fill(HIDE_NOTE);
    desk.once("dialog", (d) => void d.accept());
    await press(desk, row, "Hide");
    await organizations(desk, "hidden");
    row = portalRow(desk);
    await row.waitFor();
    await pill(row, "hidden").waitFor();
    await pill(row, "closed to students").waitFor();
    // Still verified: hiding is not unverifying, and Restore alone brings it back.
    await pill(row, "verified").waitFor();
    await button(row, "Restore").waitFor();
    await shot(desk, "07-portal-open-one-hidden");
    const reads = await studentReads();
    expect(nothing(reads), `hidden in the portal, the student still reads ${JSON.stringify(reads)}`);
    const seen = await studentSees(student);
    expect(!seen.post && !seen.profile && !seen.home, `hidden in the portal, the student's browser still shows it: ${JSON.stringify(seen)}`);
  });

  await check("the portal's audit log has the hiding, with the note written beside the button", async () => {
    await open(desk, `${ADMIN}/audit`);
    expect(!(await errorScreen(desk)), "the audit log shows an error screen");
    await desk.getByText(HIDE_NOTE).first().waitFor();
    await shot(desk, "08-portal-audit");
  });

  await check("the portal's Restore of a verified organization: open to students again at once, the student reads all of it, and the console shows it as at the start", async () => {
    await organizations(desk, "hidden");
    const row = portalRow(desk);
    await row.waitFor();
    await press(desk, row, "Restore");
    await organizations(desk, "verified");
    const at = portalRow(desk);
    await at.waitFor();
    await pill(at, "open to students").waitFor();
    expect(!(await pill(at, "hidden").count()), "restored, the row still says hidden");
    await shot(desk, "09-portal-restored");
    const reads = await studentReads();
    expect(same(reads), `restored in the portal, the student reads ${JSON.stringify(reads)}, before ${JSON.stringify(open0)}`);
    const seen = await studentSees(student);
    expect(seen.post && seen.profile, `restored in the portal, the student's browser: ${JSON.stringify(seen)}`);
    await open(staff, `${BASE}/admin/events`);
    const con = consoleRow(staff);
    await button(con, "Unverify").waitFor();
    await button(con, "Hide").waitFor();
  });

  await check("the portal's search finds it by its name, and says so when nothing matches", async () => {
    await organizations(desk, "", ORG_NAME.slice(0, 12));
    await portalRow(desk).waitFor();
    await organizations(desk, "", `no-such-organization-${S.run}`);
    expect(!(await desk.locator('li[data-testid="organization-row"]').count()), "a search for nonsense lists organizations");
    await desk.getByText(/No organization matches/).waitFor();
  });
} catch (e) {
  fail("the walk stopped", e);
} finally {
  await browser.close();
}
console.log(`${failures || production ? "✗" : "✓"} ${passes} passed, ${failures} failed, requests to production: ${production}`);
process.exit(failures || production ? 1 : 0);
