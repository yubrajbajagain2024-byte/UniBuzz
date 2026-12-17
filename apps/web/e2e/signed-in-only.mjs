// UniBuzz for signed-in students only (migration 79), in a browser and through the API, against a site that points at
// the staging project (never production: the accounts are made there with the admin API and deleted afterwards):
//
//   BASE=http://localhost:3061 SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node apps/web/e2e/signed-in-only.mjs
//
// mail: none. /signup and /forgot-password are opened and their password fields tried, never submitted; the accounts
// are made by the admin API, which sends nothing, and the one form it submits is Log in.
// with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_SITE_URL=$BASE` of the staging project
// in the site's environment, and 79 applied there (supabase/tests/staging/signed-in-only.mjs). PLAYWRIGHT_CHANNEL=chrome
// uses the installed Chrome. Signed out: every student page sends the visitor to /login (remembering the page), the
// sign-in, recovery, legal and Support pages open, the website's API and the database's API refuse them (the
// universities list and the sign-up calls excepted). Every password field starts hidden and its eye button shows and
// hides it. An account whose email is not confirmed cannot log in. A confirmed student logs in and lands on the page
// they asked for, comes back still signed in, is sent away from /login, logs out to /login, and a session that has
// ended (refresh refused) is sent to /login too.
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = (process.env.BASE ?? "http://localhost:3061").replace(/\/$/, "");
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This test makes and deletes accounts: it never runs against production.");
const mgmt = async (path) => {
  const r = await fetch(`https://api.supabase.com${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  if (!r.ok) throw new Error(`${path} -> ${r.status}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const keys = await mgmt(`/v1/projects/${REF}/api-keys?reveal=true`);
const URL_ = `https://${REF}.supabase.co`;
const ANON = keys.find((k) => k.name === "anon").api_key;
const admin = createClient(URL_, keys.find((k) => k.name === "service_role").api_key, { auth: { persistSession: false, autoRefreshToken: false } });

const run = Date.now().toString(36);
const student = { email: `web-gate-${run}@txstate.edu`, password: `Gate-${run}-pass!` };
const unconfirmed = { email: `web-gate-unconfirmed-${run}@txstate.edu`, password: `Wait-${run}-pass!` };
let failures = 0, passes = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
const step = async (n, fn) => { try { await fn(); ok(n); } catch (e) { fail(n, e); } };
const check = (cond, message) => { if (!cond) throw new Error(message); };

/** Every kind of student page; each must send a signed-out visitor to /login. */
const GATED = ["/", "/?tab=buzz", "/?tab=reels", "/posts/00000000-0000-0000-0000-000000000000", "/reels", "/buzz", "/events", "/events/saved", "/organizations/00000000-0000-0000-0000-000000000000", "/apartments", "/roommates", "/marketplace", "/deals", "/businesses/00000000-0000-0000-0000-000000000000", "/search?q=river", "/profile/me", "/profile/00000000-0000-0000-0000-000000000000", "/messages", "/notifications", "/saved", "/settings/profile", "/admin", "/two-factor", "/design/posts"];
const PUBLIC = ["/login", "/signup", "/forgot-password", "/reset-password", "/privacy", "/terms", "/guidelines", "/support", "/business/login", "/business/signup"];

const ids = [];
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  for (const a of [student, unconfirmed]) {
    const { data, error } = await admin.auth.admin.createUser({ email: a.email, password: a.password, email_confirm: a === student, user_metadata: { full_name: a === student ? "Gate Test" : "Unconfirmed Test" } });
    if (error) throw new Error(`creating ${a.email}: ${error.message}`);
    ids.push(data.user.id);
  }

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const path = () => { const u = new URL(page.url()); return u.pathname + u.search; };

  console.log("Signed out");
  for (const p of GATED) {
    await step(`${p} → the login page`, async () => {
      const res = await page.goto(BASE + p, { waitUntil: "domcontentloaded" });
      const u = new URL(page.url());
      check(u.pathname === "/login", `landed on ${path()}`);
      check(res && res.status() < 400, `HTTP ${res?.status()}`);
      if (p !== "/") check(u.searchParams.get("next") === p, `next=${u.searchParams.get("next")}`);
    });
  }
  for (const p of PUBLIC) {
    await step(`${p} opens`, async () => {
      const res = await page.goto(BASE + p, { waitUntil: "domcontentloaded" });
      check(res && res.status() < 400, `HTTP ${res?.status()}`);
      check(new URL(page.url()).pathname === p, `landed on ${path()}`);
    });
  }
  await step("the login page links to Help & Support, the guidelines, privacy and terms", async () => {
    await page.goto(BASE + "/login");
    for (const name of ["Help & Support", "Community Guidelines", "Privacy", "Terms"]) check(await page.getByRole("link", { name, exact: true }).count() === 1, name);
  });
  await step("the sitemap lists only the open pages", async () => {
    const xml = await (await fetch(`${BASE}/sitemap.xml`)).text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname).sort();
    check(JSON.stringify(urls) === JSON.stringify(["/guidelines", "/login", "/privacy", "/signup", "/support", "/terms"]), urls.join(", "));
  });
  await step("the website's API refuses a signed-out caller", async () => {
    const buzz = await fetch(`${BASE}/api/buzz`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const geo = await fetch(`${BASE}/api/geocode?q=San%20Marcos`);
    const video = await fetch(`${BASE}/api/video/uploads`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    check(buzz.status === 401 && geo.status === 401 && video.status === 401, `buzz ${buzz.status}, geocode ${geo.status}, video ${video.status}`);
  });
  await step("the database's API refuses the public key alone, except the campuses and the sign-up calls", async () => {
    const rest = (p, init = {}) => fetch(`${URL_}/rest/v1/${p}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "content-type": "application/json", ...(init.headers ?? {}) } });
    const refused = [];
    for (const t of ["feed_posts?select=id&limit=1", "profiles?select=id,full_name&limit=1", "post_comments?select=id&limit=1", "apartments?select=id&limit=1", "items?select=id&limit=1", "roommate_posts?select=id&limit=1", "events?select=id&limit=1", "organizations?select=id&limit=1", "deals?select=id&limit=1", "businesses?select=id&limit=1", "discover_post_ranks?select=*&limit=1"]) {
      const r = await rest(t);
      if (r.status !== 401 && r.status !== 403) refused.push(`${t.split("?")[0]} ${r.status}`);
    }
    for (const [fn, body] of [["discover_feed", { p_university_id: null, p_limit: 5, p_offset: 0 }], ["follow_stats", { p_user_ids: [ids[0]] }], ["profile_stats", { p_user_id: ids[0] }], ["reels_feed", { p_university_id: null, p_limit: 5, p_offset: 0 }]]) {
      const r = await rest(`rpc/${fn}`, { method: "POST", body: JSON.stringify(body) });
      if (r.status !== 401 && r.status !== 403 && r.status !== 404) refused.push(`rpc/${fn} ${r.status}`);
    }
    check(refused.length === 0, `still open: ${refused.join(", ")}`);
    const uni = await rest("universities?select=email_domain&email_domain=eq.txstate.edu");
    const domains = await rest("rpc/allowed_email_domains", { method: "POST", body: "{}" });
    check(uni.status === 200 && (await uni.json()).length === 1, `universities ${uni.status}`);
    check(domains.status === 200 && (await domains.json()).includes("txstate.edu"), `allowed_email_domains ${domains.status}`);
  });

  console.log("Password fields");
  // Sign-up's password is on the flow's account step (migration 84); /signup alone asks student or professor first.
  for (const p of ["/login", "/signup?role=student", "/business/login", "/business/signup"]) {
    await step(`${p}: hidden at first, the eye shows it and hides it again`, async () => {
      await page.goto(BASE + p);
      const input = page.locator("input#password");
      await input.fill("Secret-123");
      check((await input.getAttribute("type")) === "password", "not hidden at first");
      await page.getByRole("button", { name: "Show password" }).click();
      check((await input.getAttribute("type")) === "text", "not shown");
      check((await input.inputValue()) === "Secret-123", "value lost");
      await page.getByRole("button", { name: "Hide password" }).click();
      check((await input.getAttribute("type")) === "password", "not hidden again");
    });
  }

  console.log("Signing in");
  await step("an account whose email is not confirmed cannot log in", async () => {
    await page.goto(BASE + "/login");
    await page.fill("input#email", unconfirmed.email);
    await page.fill("input#password", unconfirmed.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.getByText("Confirm your email first").waitFor();
    check(new URL(page.url()).pathname === "/login", `landed on ${path()}`);
  });
  await step("a student asking for /profile/me logs in and lands there", async () => {
    await page.goto(BASE + "/profile/me");
    check(path() === "/login?next=%2Fprofile%2Fme", `landed on ${path()}`);
    await page.fill("input#email", student.email);
    await page.fill("input#password", student.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.waitForURL((u) => u.pathname !== "/login");
    check(new URL(page.url()).pathname.startsWith("/profile"), `landed on ${path()}`);
  });
  await step("coming back, the student is still signed in and goes straight to Home", async () => {
    const res = await page.goto(BASE + "/");
    check(res && res.status() < 400 && new URL(page.url()).pathname === "/", `landed on ${path()}`);
    await page.getByRole("button", { name: "Account menu" }).waitFor();
  });
  await step("signed in, /login and /signup send the student Home", async () => {
    await page.goto(BASE + "/login");
    check(new URL(page.url()).pathname === "/", `login: ${path()}`);
    await page.goto(BASE + "/signup");
    check(new URL(page.url()).pathname === "/", `signup: ${path()}`);
  });
  await step("logging out lands on /login, and Home then asks to log in", async () => {
    await page.goto(BASE + "/");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await page.waitForURL((u) => u.pathname === "/login");
    await page.goto(BASE + "/");
    check(new URL(page.url()).pathname === "/login", `landed on ${path()}`);
  });
  await step("a session that has ended (its refresh refused) is sent to /login", async () => {
    await page.goto(BASE + "/login");
    await page.fill("input#email", student.email);
    await page.fill("input#password", student.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/");
    // End every session of the account on the server, and age the browser's copy so it must be refreshed.
    const { data: s } = await admin.auth.signInWithPassword(student);
    await admin.auth.admin.signOut(s.session.access_token, "global");
    const cookies = await ctx.cookies();
    const auth = cookies.filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name));
    check(auth.length > 0, "no session cookie");
    const raw = auth.map((c) => c.value).join("");
    const session = JSON.parse(Buffer.from(raw.replace(/^base64-/, ""), "base64url").toString("utf8"));
    session.expires_at = Math.floor(Date.now() / 1000) - 60;
    await ctx.clearCookies();
    await ctx.addCookies([{ ...auth[0], name: auth[0].name.replace(/\.\d+$/, ""), value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}` }]);
    // The page still open notices the ended session and leaves for /login by itself (a production build does it at
    // once), which can abort this navigation: either way the browser must end up on /login.
    await page.goto(BASE + "/notifications").catch((e) => { if (!/ERR_ABORTED/.test(String(e?.message))) throw e; });
    await page.waitForURL((u) => u.pathname === "/login", { timeout: 20000 }).catch(() => undefined);
    check(new URL(page.url()).pathname === "/login", `landed on ${path()}`);
    await page.goto(BASE + "/notifications");
    check(new URL(page.url()).pathname === "/login", `asked again, landed on ${path()}`);
  });
  await ctx.close();
} catch (e) {
  fail("run", e);
} finally {
  await browser.close();
  for (const id of ids) await admin.auth.admin.deleteUser(id).catch((e) => fail(`deleting ${id}`, e));
}
console.log(failures ? `✗ signed-in only: ${failures} failed, ${passes} passed` : `✓ signed-in only: all ${passes} checks passed`);
process.exit(failures ? 1 : 0);
