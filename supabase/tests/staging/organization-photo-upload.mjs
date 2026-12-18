// An organization account's own picture before it is approved (migration 88) on the staging project, through the real
// Supabase stack the apps use: Auth, Storage and its policies, and the apps' own upload, signing and details code.
// Never runs against production: it refuses production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/organization-photo-upload.mjs [--restore]
//
// What it asks, each as the apps would: the state production has (an organization account that is not open yet is
// refused its picture; a student uploads); 88 on its own, recorded as db:setup records it; the picture going up to
// the account's own organizations folder, its details taking it, and the account reading it back through a signed
// link; that nothing else opened (no other folder, no other account's folder, no deeper path, no other bucket) and
// that nobody else reads the file (a student, another organization account, nobody signed out). Then the rollback
// (the public schema as it was, object by object, and the storage policy's own text) and 88 again. Everything made
// is deleted at the end and every table's row count compared with the start. With --restore, 88 is rolled back once
// more afterwards, so staging ends as it started. The twenty files a closed account may hold are counted offline
// (supabase/tests/organization-photo-upload.test.mjs), not here.
//
// It needs migration 82 on staging first (production has it; apply 83, then 82), and refuses without it.
// mail: none: every account is made with the admin API, confirmed, and nothing here makes Auth send an email.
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
const MIGRATION = "20261222000000_organization_photo_upload.sql";
const ROLLBACK = "supabase/rollbacks/20261222000000_organization_photo_upload.down.sql";
const NEEDS = "20261216000000_organization_accounts.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const { getOrganizationAccount, saveOrganizationAccount } = await S("queries/events.ts");
const { organizationStartMetadata } = await S("schemas/events.ts");
const { uploadImage } = await S("queries/storage.ts");
const { signUpload, uploadPathOf } = await S("uploads.ts");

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
  await sleep(3000);
};
const rollBack = async () => {
  await sql(`begin;\n${read(ROLLBACK)}\n;\ndelete from public._migrations where name = ${lit(MIGRATION)};\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(3000);
};
/** The upload rule every insert passes, as the database holds it: the one thing 88 changes outside the public schema. */
const insertRule = () => val("select with_check from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'objects_business_uploads_insert'");
/** A 1×1 PNG. Each upload gets its own random name, so the same bytes make separate files. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const png = () => new Uint8Array(PNG);

const run = Date.now().toString(36);
const accounts = [];
const files = [];
console.log(`Staging project ${project.name}: an organization account's own picture before it is approved, migration 88 (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);

if (!(await applied(NEEDS))) throw new Error("Staging lacks migration 82: apply 83, then 82 first, and roll them back afterwards.");
if (await applied(MIGRATION)) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
const original = await catalog(sql);
const originalRule = await insertRule();
const baseline = await counts();
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");

/** A signed-in account made with the admin API (no email sent). */
async function account(key, domain, metadata) {
  const email = `st-pho-${run}-${key}@${domain}`;
  const password = `Ph-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: metadata });
  if (error) throw new Error(`${key}: ${error.message}`);
  accounts.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(`${key}: ${s.error.message}`);
  return { id: data.user.id, c };
}
/** Uploads through the apps' own code; the address, or "refused" when Storage's policies turned it away. */
async function put(who, kind, folderOf = who) {
  try {
    const url = await uploadImage(who.c, { kind, userId: folderOf.id, file: png(), contentType: "image/png" });
    files.push(uploadPathOf(url));
    return url;
  } catch (e) {
    if (/row-level security/i.test(String(e?.message ?? e))) return "refused";
    throw e;
  }
}
/**
 * The same for a path the apps never write, straight to Storage: "stored", or "refused" whoever said no (in the uploads
 * bucket only the policies may; another bucket's own rule, such as the file types it takes, may answer before them).
 */
async function putAt(who, bucket, path) {
  const { error } = await who.c.storage.from(bucket).upload(path, png(), { contentType: "image/png", upsert: false });
  if (!error) { if (bucket === "uploads") files.push(path); return "stored"; }
  if (bucket !== "uploads" || /row-level security/i.test(error.message)) return "refused";
  throw new Error(`${bucket}/${path.replaceAll(who.id, "<its id>")}: ${error.message}`);
}
const signs = async (who, url) => (await signUpload(who.c, uploadPathOf(url))) !== null;

let maya, orgA, orgB, logo;
try {
  await check("the accounts: a student of the campus and two organization accounts made as the app's first two steps make them, both closed", async () => {
    maya = await account("maya", "txstate.edu", { full_name: "Maya Rehearsal" });
    orgA = await account("orga", "gmail.com", organizationStartMetadata({ name: `Photo Rehearsal A ${run}`, kind: "club", universityId: TX }));
    orgB = await account("orgb", "gmail.com", organizationStartMetadata({ name: `Photo Rehearsal B ${run}`, kind: "club", universityId: TX }));
    for (const o of [orgA, orgB]) {
      const state = await getOrganizationAccount(o.c);
      expect(state.organization && state.open === false, JSON.stringify({ organization: Boolean(state.organization), open: state.open }));
    }
  });

  await check("without 88, as production is: a closed organization account is refused its own picture, and a student uploads", async () => {
    expect(!(await applied(MIGRATION)), "88 is applied");
    expect((await put(orgA, "organizations")) === "refused", "the picture went up");
    expect((await put(maya, "avatars")) !== "refused", "a student was refused");
  });

  await check("88 applies on its own and is recorded; signed out there is nothing to call", async () => {
    const started = Date.now();
    await apply();
    console.log(`    applied in ${Date.now() - started - 3000} ms`);
    expect(await applied(MIGRATION), "not recorded");
    const grants = (await sql("select has_function_privilege('anon', 'public.organization_upload_ok(text, text)', 'execute') as anon, has_function_privilege('authenticated', 'public.organization_upload_ok(text, text)', 'execute') as signed_in"))[0];
    expect(grants.anon === false && grants.signed_in === true, JSON.stringify(grants));
  });

  await check("the closed account uploads its picture through the apps' code, its details take it, and it reads it back by a signed link", async () => {
    logo = await put(orgA, "organizations");
    expect(logo !== "refused" && uploadPathOf(logo).startsWith(`organizations/${orgA.id}/`), `the picture: ${logo === "refused" ? "refused" : "elsewhere"}`);
    await saveOrganizationAccount(orgA.c, { avatarUrl: logo });
    const state = await getOrganizationAccount(orgA.c);
    expect(state.organization.avatar_url === logo && state.open === false, JSON.stringify({ kept: state.organization.avatar_url === logo, open: state.open }));
    const link = await signUpload(orgA.c, uploadPathOf(logo));
    expect(link !== null, "it cannot sign its own picture");
    const got = await fetch(link);
    expect(got.ok && (got.headers.get("content-type") ?? "").startsWith("image/"), `the signed link answered ${got.status}`);
  });

  await check("…and nothing else opened: no other folder, no other account's folder, no deeper or shallower path, no other bucket", async () => {
    for (const kind of ["posts", "stories", "events", "avatars", "apartments", "items", "messages"]) expect((await put(orgA, kind)) === "refused", `its ${kind} folder took a file`);
    expect((await put(orgA, "organizations", orgB)) === "refused", "another organization's folder took its file");
    expect((await put(orgA, "organizations", maya)) === "refused", "a student's folder took its file");
    expect((await putAt(orgA, "uploads", `organizations/${orgA.id}/deep/${run}.png`)) === "refused", "a deeper path took a file");
    expect((await putAt(orgA, "uploads", `organizations/${run}.png`)) === "refused", "the folder above its own took a file");
    expect((await putAt(orgA, "uploads", `buzz/anon/${run}${run}.png`)) === "refused", "Buzz's folder took a file");
    for (const bucket of ["message-media", "snaps"]) expect((await putAt(orgA, bucket, `organizations/${orgA.id}/${run}.png`)) === "refused", `the ${bucket} bucket took a file`);
  });

  await check("nobody else reads the picture of an account that is not open: not a student, not another organization account, nobody signed out", async () => {
    expect(!(await signs(maya, logo)), "a student signs it");
    expect(!(await signs(orgB, logo)), "another organization account signs it");
    expect(!(await signs({ c: createClient(URL_, ANON, opts) }, logo)), "signed out, it is signed");
    const direct = await fetch(logo);
    expect(!direct.ok, `its public address answered ${direct.status}`);
  });

  await check("a student uploads as before, and not into the organization's folder", async () => {
    expect((await put(maya, "posts")) !== "refused", "a student was refused");
    expect((await put(maya, "organizations", orgA)) === "refused", "a student wrote into the organization's folder");
  });

  await check("the rollback leaves the public schema as it was, object by object, and the upload rule's own text; a closed account is refused again and keeps its file", async () => {
    await rollBack();
    const changed = diffCatalogs(original, await catalog(sql));
    expect(changed.length === 0, changed.slice(0, 8).join("; "));
    expect((await insertRule()) === originalRule, "the upload rule's text differs from the start");
    expect(!(await applied(MIGRATION)), "still recorded");
    expect((await put(orgB, "organizations")) === "refused", "a closed account still uploads");
    expect(await signs(orgA, logo), "the file it had added is gone, or closed to it");
    expect((await put(maya, "avatars")) !== "refused", "a student was refused after the rollback");
  });

  await check("88 applies again", async () => {
    await apply();
    expect((await put(orgB, "organizations")) !== "refused", "not applied");
  });
} finally {
  // --- Cleanup -----------------------------------------------------------------------------------------------------------------
  await check("everything made is deleted, and every table's row count is as at the start", async () => {
    const ours = accounts.map(lit).join(", ") || "null";
    const left = (await sql(`select name from storage.objects where bucket_id = 'uploads' and owner_id in (${ours})`)).map((r) => r.name);
    const all = [...new Set([...files.filter(Boolean), ...left])];
    if (all.length) await admin.storage.from("uploads").remove(all);
    await sql(`delete from public.organizations where account_id in (${ours})`);
    if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
    for (const id of accounts) await admin.auth.admin.deleteUser(id);
    await sleep(2000);
    const after = await counts();
    // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds
    // 88's row while it is applied.
    const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
    const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== baseline[t]).map(([t, n]) => `${t}: ${baseline[t]} → ${n}`);
    expect((await val(`select count(*)::int from storage.objects where bucket_id = 'uploads' and owner_id in (${ours})`)) === 0, "files of this run were left behind");
    expect(drift.length === 0, drift.join(", "));
  });
}
if (RESTORE) {
  await check("88 rolled back: staging's schema is as it started", async () => {
    await rollBack();
    const changed = diffCatalogs(original, await catalog(sql));
    expect(changed.length === 0 && (await insertRule()) === originalRule, changed.slice(0, 8).join("; ") || "the upload rule's text differs");
  });
}
console.log(`  88 is ${(await applied(MIGRATION)) ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} an organization account's own picture on staging: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
