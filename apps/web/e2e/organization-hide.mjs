// Staff hiding an organization account and showing it again, by the buttons themselves, in a browser against sites that
// point at the staging project (never production): the website's console (/admin/events: Hide, Restore, Unverify) and
// the Master Admin Portal (/support: Hide and Verify, for an organization that waits for verification; it lists no
// other, so it has no Restore). After each button, what a student reads: through the REST API under row-level security
// (the organization's profile, its posts, its comments, its Stories) and on the website (its post's page, its profile,
// Home).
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

/** The website, signed in: a student, or staff past their second factor. */
async function website(key) {
  const page = await newPage(), u = A[key];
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
/** The portal, signed in as staff: it asks for the second factor before any page. */
async function portal() {
  const page = await newPage(), u = A.staff;
  await page.goto(`${ADMIN}/login?next=${encodeURIComponent("/support")}`);
  await page.waitForLoadState("networkidle");
  await page.fill("#email", u.email);
  await page.fill("#password", u.password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.getByText(/two-factor/i).first().waitFor();
  await page.waitForLoadState("networkidle");
  const field = page.locator("input[name='code']");
  await field.waitFor();
  await field.fill(await code(u.totp, page));
  await field.press("Enter");
  await page.getByRole("heading", { name: "Support", exact: true }).first().waitFor();
  return page;
}

console.log(`Hiding an organization by the staff buttons: ${BASE} (console) and ${ADMIN} (portal) against staging (accounts of run ${S.run})`);
const consoleRow = (page) => page.locator("li").filter({ has: page.locator('[data-testid="organization-account-row"]') }).filter({ hasText: ORG_NAME });
// The portal's row keeps its place once a button answered: the buttons give way to the answer ("Hidden", "Verified …").
const portalRow = (page) => page.locator("li").filter({ hasText: ORG_NAME }).filter({ hasText: "Account" });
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

let staff, student, desk;
try {
  staff = await website("staff");
  student = await website("cara");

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

  desk = await portal();
  await check("the portal's Support page lists it among the organizations asking to be verified, with Verify and Hide and no Restore", async () => {
    expect(!(await errorScreen(desk)), "the portal shows an error screen");
    const row = portalRow(desk);
    await row.waitFor();
    await button(row, "Verify").waitFor();
    await button(row, "Hide").waitFor();
    expect(!(await button(row, "Restore").count()), "a Restore button on a shown organization");
    await shot(desk, "03-portal-waiting");
  });

  await check("the portal's Hide: it answers Hidden, the organization leaves the portal's list, and the console shows it hidden", async () => {
    const row = portalRow(desk);
    await row.getByPlaceholder("Note for the audit log (optional)").fill(`Browser check ${S.run}: hide in the portal`);
    await button(row, "Hide").click();
    await row.getByText("Hidden", { exact: true }).waitFor();
    await shot(desk, "04-portal-hidden");
    await open(desk, `${ADMIN}/support`);
    expect(!(await desk.getByText(ORG_NAME).count()), "hidden, the portal still lists it");
    await open(staff, `${BASE}/admin/events`);
    const at = consoleRow(staff);
    await at.getByText("hidden", { exact: true }).waitFor();
    await button(at, "Restore").waitFor();
    expect(nothing(await studentReads()), "hidden and unverified, the student reads something of it");
  });

  await check("only the console restores it: shown again there, it is back in the portal's list, still closed while it waits", async () => {
    const at = consoleRow(staff);
    await button(at, "Restore").click();
    await button(at, "Hide").waitFor();
    await open(desk, `${ADMIN}/support`);
    await portalRow(desk).waitFor();
    expect(nothing(await studentReads()), "shown but unverified, the student reads something of it");
  });

  await check("the portal's Verify: it answers Verified, the account is open, and the student reads all of it again and sees its post and its profile", async () => {
    const row = portalRow(desk);
    await button(row, "Verify").click();
    await row.getByText(/^Verified/).waitFor();
    await shot(desk, "05-portal-verified");
    const reads = await studentReads();
    expect(same(reads), `verified again, the student reads ${JSON.stringify(reads)}, before ${JSON.stringify(open0)}`);
    const seen = await studentSees(student);
    expect(seen.post && seen.profile, `verified again, the student's browser: ${JSON.stringify(seen)}`);
    await open(staff, `${BASE}/admin/events`);
    const at = consoleRow(staff);
    await button(at, "Unverify").waitFor();
    await button(at, "Hide").waitFor();
  });
} catch (e) {
  fail("the walk stopped", e);
} finally {
  await browser.close();
}
console.log(`${failures || production ? "✗" : "✓"} ${passes} passed, ${failures} failed, requests to production: ${production}`);
process.exit(failures || production ? 1 : 0);
