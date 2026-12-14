// Uploaded photos are private (migration 80), in a browser and over HTTP, against a site that points at the staging
// project (never production: the accounts are made there with the admin API and deleted afterwards):
//
//   BASE=http://localhost:3061 SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node apps/web/e2e/private-uploads.mjs
//
// with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_SITE_URL=$BASE` of the staging project
// in the site's environment, and 80 applied there (supabase/tests/staging/private-uploads.mjs, which needs 79).
// PLAYWRIGHT_CHANNEL=chrome uses the installed Chrome. Ana posts a Global photo and a Friends-only one and sets a
// profile photo; Cy, a stranger, logs in. Signed out, the site's /api/uploads/… answers 401 and the stored addresses
// open nothing. Signed in, Cy's browser is redirected to a signed link for the Global photo and the profile photo (kept
// private, under an hour), never for the Friends-only one; the post's page and Ana's profile draw their photos through
// the route, and they load.
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = (process.env.BASE ?? "http://localhost:3061").replace(/\/$/, "");
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This test makes and deletes accounts: it never runs against production.");
const mgmt = async (path, body) => {
  const r = await fetch(`https://api.supabase.com${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${path.replace(REF, "<staging>")} -> ${r.status}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const applied = await mgmt(`/v1/projects/${REF}/database/query`, { query: "select count(*)::int as n from public._migrations where name = '20261214000000_private_uploads.sql'" });
if (!applied[0]?.n) throw new Error("Migration 80 is not on staging: run supabase/tests/staging/private-uploads.mjs first");
const keys = await mgmt(`/v1/projects/${REF}/api-keys?reveal=true`);
const URL_ = `https://${REF}.supabase.co`;
const ANON = keys.find((k) => k.name === "anon").api_key;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, keys.find((k) => k.name === "service_role").api_key, opts);

const run = Date.now().toString(36);
let failures = 0, passes = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
const step = async (n, fn) => { try { await fn(); ok(n); } catch (e) { fail(n, e); } };
const check = (cond, message) => { if (!cond) throw new Error(message); };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const MARKER = "/storage/v1/object/public/uploads/";
const route = (url) => `/api/uploads/${url.slice(url.indexOf(MARKER) + MARKER.length)}`;

const ids = [];
const files = [];
async function account(name) {
  const email = `web-uploads-${run}-${name}@txstate.edu`;
  const password = `Up-${run}-${name}-pass!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `${name[0].toUpperCase()}${name.slice(1)} Uploads` } });
  if (error) throw new Error(`creating ${name}: ${error.message}`);
  ids.push(data.user.id);
  const client = createClient(URL_, ANON, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(s.error.message);
  return { id: data.user.id, email, password, client };
}
async function upload(who, kind) {
  const path = `${kind}/${who.id}/${Date.now()}-${Math.random().toString(16).slice(2, 10)}.png`;
  const { error } = await who.client.storage.from("uploads").upload(path, PNG, { contentType: "image/png" });
  if (error) throw new Error(`upload: ${error.message}`);
  files.push(path);
  return `${URL_}${MARKER}${path}`;
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const ana = await account("ana");
  const cy = await account("cy");
  const university = (await admin.from("universities").select("id").eq("email_domain", "txstate.edu").single()).data.id;
  const g = await upload(ana, "posts");
  const f = await upload(ana, "posts");
  const avatar = await upload(ana, "avatars");
  const post = async (audience, url) => {
    const r = await ana.client.from("feed_posts").insert({ author_id: ana.id, kind: "post", body: `Uploads check ${audience} ${run}`, audience, university_id: university, images: [url] }).select("id").single();
    if (r.error) throw new Error(`posting: ${r.error.message}`);
    return r.data.id;
  };
  const gPost = await post("global", g);
  await post("friends", f);
  await ana.client.from("profiles").update({ avatar_url: avatar }).eq("id", ana.id);

  console.log("Signed out");
  await step("the stored addresses open nothing", async () => {
    for (const url of [g, f, avatar]) check((await fetch(url)).status !== 200, `opens: ${url.slice(-30)}`);
  });
  await step("the site's /api/uploads/… answers 401, with nothing cached", async () => {
    for (const url of [g, avatar]) {
      const r = await fetch(BASE + route(url), { redirect: "manual" });
      check(r.status === 401, `HTTP ${r.status}`);
      check(/no-store/.test(r.headers.get("cache-control") ?? ""), `cache-control ${r.headers.get("cache-control")}`);
    }
  });
  await step("a made-up path and ones climbing out of the bucket never get a link", async () => {
    for (const p of ["/api/uploads/x.jpg", "/api/uploads/posts/%2E%2E/secret.jpg", "/api/uploads/posts/../../etc/passwd"]) {
      const r = await fetch(BASE + p, { redirect: "manual" });
      check(r.status !== 200 && !(r.headers.get("location") ?? "").includes("/object/sign/"), `${p}: HTTP ${r.status}`);
    }
  });

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  console.log("Signed in as a stranger");
  await step("Cy logs in", async () => {
    await page.goto(BASE + "/login");
    await page.fill("input#email", cy.email);
    await page.fill("input#password", cy.password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.waitForURL((u) => u.pathname !== "/login");
  });
  await step("the Global photo and the profile photo redirect to a link signed for an hour, kept private", async () => {
    for (const url of [g, avatar]) {
      const r = await page.request.get(BASE + route(url), { maxRedirects: 0 });
      check(r.status() === 302, `HTTP ${r.status()}`);
      const to = r.headers()["location"] ?? "";
      check(to.startsWith(`${URL_}/storage/v1/object/sign/uploads/`) && to.includes("token="), `location ${to.slice(0, 80)}`);
      check(/^private, max-age=\d+$/.test(r.headers()["cache-control"] ?? "") && Number(r.headers()["cache-control"].split("=")[1]) < 3600, `cache-control ${r.headers()["cache-control"]}`);
      const file = await fetch(to);
      check(file.status === 200, `the signed link answers ${file.status}`);
    }
  });
  await step("the Friends-only photo is refused (404)", async () => {
    const r = await page.request.get(BASE + route(f), { maxRedirects: 0 });
    check(r.status() === 404, `HTTP ${r.status()}`);
  });
  await step("the post's page draws its photo through the route, and it loads", async () => {
    await page.goto(`${BASE}/posts/${gPost}`, { waitUntil: "networkidle" });
    const img = page.locator(`img[src*="${route(g)}"]`).first();
    await img.waitFor({ state: "attached" });
    await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await img.elementHandle());
  });
  await step("Ana's profile draws her profile photo through the route, and it loads", async () => {
    await page.goto(`${BASE}/profile/${ana.id}`, { waitUntil: "networkidle" });
    const img = page.locator(`img[src*="${route(avatar)}"]`).first();
    await img.waitFor({ state: "attached" });
    await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await img.elementHandle());
  });
  await step("no page asks for an upload's public address", async () => {
    const asked = [];
    page.on("request", (r) => { if (r.url().includes(MARKER)) asked.push(r.url()); });
    for (const p of [`/posts/${gPost}`, `/profile/${ana.id}`, "/"]) await page.goto(BASE + p, { waitUntil: "networkidle" });
    check(asked.length === 0, `asked for ${asked.length}: ${asked[0]?.slice(-40)}`);
  });
  await ctx.close();
} catch (e) {
  fail("setup", e);
} finally {
  await browser.close();
  if (files.length > 0) await admin.storage.from("uploads").remove(files).catch((e) => fail("removing files", e));
  for (const id of ids) {
    await admin.from("feed_posts").delete().eq("author_id", id);
    await admin.auth.admin.deleteUser(id).catch((e) => fail(`deleting ${id}`, e));
  }
}
console.log(`${failures ? "✗" : "✓"} private uploads in the browser: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
