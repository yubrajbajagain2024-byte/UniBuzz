// Migrations 80 and 81 (uploaded photos are private) rehearsed on the staging project through the real Supabase stack:
// Auth, Storage, the REST API and the management API's SQL, with the apps' own upload code (packages/shared:
// uploadImage, moveUpload, deleteImageByUrl, and the signer the app uses). It needs 79 there and neither 80 nor 81.
// Three throwaway students: Ana posts a Global photo and a Friends-only one and keeps a third unposted; Bo is her
// friend; Cy a stranger. Before 80 anyone without an account opens Ana's photos by their address. With 80 alone the
// bucket stays public (older app builds keep working) and Cy can already get a signed link for the Global photo. After
// 81: no address opens anything signed out (public address, the authenticated endpoint with the public key, a signed
// link asked for with it); Ana reads all of hers; Cy gets a signed link for the Global photo only, Bo for the
// Friends-only one too; listing Ana's folder names only what the reader could open; a profile photo opens while it is
// the photo; uploading, moving and deleting one's own files work as before, and nobody writes or deletes in someone
// else's folder. Addresses that should still open are asked for as fresh requests (a unique query string each time).
// Then the rollbacks (81's, then 80's), then both again (with --restore they are
// left rolled back). Everything the run made is deleted (rows, files, accounts) and every table's row count and the
// bucket's file count compared with the start. Never runs against production.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/private-uploads.mjs [--restore]
import fs from "node:fs";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";

// The shared sources import their siblings without an extension, as the bundlers resolve them; this hook adds it (as the
// unit tests in packages/shared/tests do), so the apps' own upload code runs here against staging.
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
if (REF === PRODUCTION) throw new Error("This rehearsal applies and rolls back a migration: it never runs against production.");

const { uploadImage, moveUpload, deleteImageByUrl } = await import("../../../packages/shared/src/queries/storage.ts");
const { createUploadSigner, signUpload, uploadPathOf } = await import("../../../packages/shared/src/uploads.ts");

const ROOT = new URL("../../../", import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), "utf8");
const NEEDS = "20261213000000_signed_in_only.sql";
const RULE = "20261214000000_private_uploads.sql";
const BUCKET = "20261215000000_uploads_bucket_private.sql";
const rollbackOf = (name) => `supabase/rollbacks/${name.replace(/\.sql$/, ".down.sql")}`;

async function mgmt(method, path, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (r.ok) return text ? JSON.parse(text) : null;
    if (r.status < 500 || i >= 3) throw new Error(`${method} ${path.replace(REF, "<staging>")} -> ${r.status}: ${text.slice(0, 300)}`);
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
const visitor = createClient(URL_, ANON, opts);
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const val = async (query) => { const row = (await sql(query))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0, passes = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 400)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((r) => r.relname);
  const rows = Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
  rows["storage: uploads files"] = await val("select count(*)::int from storage.objects where bucket_id = 'uploads'");
  return rows;
}
const applied = async (name) => Boolean(await val(`select count(*)::int from public._migrations where name = ${lit(name)}`));
const bucketPublic = async () => val("select public from storage.buckets where id = 'uploads'");
async function apply(name) {
  await sql(`begin;\n${read(`supabase/migrations/${name}`)}\n;\ninsert into public._migrations (name) values (${lit(name)});\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(3000);
}
async function rollBack(name) {
  await sql(`begin;\n${read(rollbackOf(name))}\n;\ndelete from public._migrations where name = ${lit(name)};\ncommit;`);
  await sql("notify pgrst, 'reload schema'");
  await sleep(3000);
}

/** A 1×1 PNG. Each upload gets its own random name, so the same bytes make separate files. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const png = () => new Uint8Array(PNG);
/** Does this address open with no session at all (what anyone holding it gets)? */
const opensSignedOut = async (url) => (await fetch(url, { redirect: "follow" })).status === 200;
/** The same, as a fresh request each time (a unique query string). */
const originServes = async (url) => (await fetch(`${url}?fresh=${Date.now()}-${Math.random().toString(36).slice(2)}`)).status === 200;
/** The authenticated endpoint with the public key alone (the signed-out role through Storage's own check). */
const opensWithPublicKey = async (path) => (await fetch(`${URL_}/storage/v1/object/authenticated/uploads/${path}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } })).status === 200;

const run = Date.now().toString(36);
const accounts = [];
console.log(`Staging project ${project.name}: private uploads, migrations 80 and 81 (run ${run})${RESTORE ? ", left rolled back afterwards" : ""}`);
if (!(await applied(NEEDS))) throw new Error(`${NEEDS} is not on staging: apply 79 first (supabase/tests/staging/signed-in-only.mjs)`);
for (const name of [BUCKET, RULE]) if (await applied(name)) throw new Error(`${name} is already on staging: roll it back first to rehearse it`);
const baseline = await counts();

async function account(name) {
  const email = `pu80-${run}-${name}@txstate.edu`;
  const password = `Pu-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `${name[0].toUpperCase()}${name.slice(1)} Rehearsal` } });
  if (error) throw new Error(`${name}: ${error.message}`);
  accounts.push(data.user.id);
  const client = createClient(URL_, ANON, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(`${name}: ${s.error.message}`);
  return { id: data.user.id, client };
}
const ana = await account("ana");
const bo = await account("bo");
const cy = await account("cy");
const txstate = await val("select id from public.universities where email_domain = 'txstate.edu'");
await sql(`insert into public.follows (follower_id, followee_id) values (${lit(ana.id)}, ${lit(bo.id)}), (${lit(bo.id)}, ${lit(ana.id)})`);

const upload = (who, kind) => uploadImage(who.client, { kind, userId: who.id, file: png(), contentType: "image/png" });
const g = await upload(ana, "posts");
const f = await upload(ana, "posts");
const draft = await upload(ana, "posts");
const avatar = await upload(ana, "avatars");
const path = (url) => uploadPathOf(url);
const post = async (audience, url) => {
  const r = await ana.client.from("feed_posts").insert({ author_id: ana.id, kind: "post", body: `Rehearsal ${audience} ${run}`, audience, university_id: txstate, images: [url] }).select("id").single();
  if (r.error) throw new Error(`posting (${audience}): ${r.error.message}`);
  return r.data.id;
};
await post("global", g);
await post("friends", f);
{
  const r = await ana.client.from("profiles").update({ avatar_url: avatar }).eq("id", ana.id);
  if (r.error) throw new Error(`profile photo: ${r.error.message}`);
}

await check("before 80: the uploads bucket is public, and anyone opens Ana's photos by their address, Friends-only and unposted included", async () => {
  expect((await bucketPublic()) === true, "the bucket is already private");
  for (const url of [g, f, draft]) expect(await originServes(url), `closed: ${path(url)}`);
  expect((await signUpload(cy.client, path(g))) === null, "Cy got a signed link before 80 (migration 60: the uploader only)");
});

await check("80 applies on its own and leaves the bucket public: older builds keep loading addresses, new ones sign", async () => {
  await apply(RULE);
  expect(await applied(RULE), "no _migrations row");
  expect((await bucketPublic()) === true, "80 made the bucket private");
  expect(await originServes(g), "the Global photo's address stopped working");
  const link = await signUpload(cy.client, path(g));
  expect(link && (await fetch(link)).status === 200, "Cy cannot get the Global photo signed");
  expect((await signUpload(cy.client, path(f))) === null, "Cy got the Friends-only photo signed");
});
await check("81 applies on its own: the bucket is private", async () => {
  await apply(BUCKET);
  expect(await applied(BUCKET), "no _migrations row");
  expect((await bucketPublic()) === false, "the bucket is still public");
});
await check("signed out, no address opens: the public address, the authenticated endpoint with the public key, a signed link asked for with it", async () => {
  for (const url of [g, f, draft, avatar]) {
    expect(!(await opensSignedOut(url)), `the public address opens ${path(url)}`);
    expect(!(await opensWithPublicKey(path(url))), `the public key opens ${path(url)}`);
    expect((await signUpload(visitor, path(url))) === null, `the public key got a signed link for ${path(url)}`);
  }
});
await check("Ana (the uploader) gets a signed link for each of her files, and it serves the file", async () => {
  for (const url of [g, f, draft, avatar]) {
    const link = await signUpload(ana.client, path(url));
    expect(link, `no link for ${path(url)}`);
    const r = await fetch(link);
    expect(r.status === 200 && (r.headers.get("content-type") ?? "").startsWith("image/"), `the link answers ${r.status}`);
  }
});
await check("Cy (a stranger) gets the Global photo and the profile photo; not the Friends-only one, not the unposted one", async () => {
  const link = await signUpload(cy.client, path(g));
  expect(link && (await fetch(link)).status === 200, "the Global photo");
  expect(await signUpload(cy.client, path(avatar)), "the profile photo");
  expect((await signUpload(cy.client, path(f))) === null, "Cy got the Friends-only photo");
  expect((await signUpload(cy.client, path(draft))) === null, "Cy got the unposted photo");
  const direct = await fetch(`${URL_}/storage/v1/object/authenticated/uploads/${path(f)}`, { headers: { apikey: ANON, Authorization: `Bearer ${(await cy.client.auth.getSession()).data.session.access_token}` } });
  expect(direct.status !== 200, "the authenticated endpoint served Cy the Friends-only photo");
});
await check("Bo (her friend) gets the Friends-only photo too, not the unposted one", async () => {
  expect(await signUpload(bo.client, path(f)), "the Friends-only photo");
  expect((await signUpload(bo.client, path(draft))) === null, "Bo got the unposted photo");
});
await check("the app's signer: one request for a screen's photos, a link for each one Cy may see, nothing for the rest", async () => {
  const signer = createUploadSigner(cy.client);
  const mux = "https://image.mux.com/abc/thumbnail.jpg";
  const [lg, lf, ld, la, lm] = await signer.signAll([g, f, draft, avatar, mux]);
  expect(lg && la && lf === null && ld === null && lm === mux, JSON.stringify([Boolean(lg), lf, ld, Boolean(la), lm]));
  expect(signer.peek(g) === lg, "the link is not kept for the next screen");
});
await check("listing Ana's folder names only what the reader could open", async () => {
  const names = async (who) => ((await who.client.storage.from("uploads").list(`posts/${ana.id}`, { limit: 100 })).data ?? []).map((o) => o.name).sort();
  const file = (url) => path(url).split("/").pop();
  expect(JSON.stringify(await names(cy)) === JSON.stringify([file(g)]), `Cy lists ${JSON.stringify(await names(cy))}`);
  expect(JSON.stringify(await names(bo)) === JSON.stringify([file(f), file(g)].sort()), `Bo lists ${JSON.stringify(await names(bo))}`);
  expect((await names(ana)).length === 3, `Ana lists ${(await names(ana)).length}`);
});
await check("a replaced profile photo goes back to its owner alone", async () => {
  const next = await upload(ana, "avatars");
  const r = await ana.client.from("profiles").update({ avatar_url: next }).eq("id", ana.id);
  expect(!r.error, r.error?.message);
  expect(await signUpload(cy.client, path(next)), "the new photo is closed");
  expect((await signUpload(cy.client, path(avatar))) === null, "the old photo still opens");
  expect(await signUpload(ana.client, path(avatar)), "Ana lost her old photo");
});
await check("writes as before: Ana uploads, moves a photo to her stories and deletes her own; Cy cannot write or delete in Ana's folder", async () => {
  const fresh = await upload(ana, "posts");
  const moved = await moveUpload(ana.client, fresh, "stories", ana.id);
  expect(path(moved).startsWith(`stories/${ana.id}/`), `moved to ${path(moved)}`);
  expect(await signUpload(ana.client, path(moved)), "Ana cannot open her moved photo");
  await deleteImageByUrl(ana.client, moved);
  expect((await signUpload(ana.client, path(moved))) === null, "the deleted photo still signs");
  const intrude = await cy.client.storage.from("uploads").upload(`posts/${ana.id}/intruder-${run}.png`, png(), { contentType: "image/png" });
  expect(intrude.error, "Cy uploaded into Ana's folder");
  await cy.client.storage.from("uploads").remove([path(g)]);
  expect(await signUpload(ana.client, path(g)), "Cy deleted Ana's photo");
});
await check("81's rollback makes the bucket public again (the addresses open signed out); then 80's drops the rule", async () => {
  await rollBack(BUCKET);
  expect(!(await applied(BUCKET)), "81's _migrations row is still there");
  expect((await bucketPublic()) === true, "the bucket is still private");
  expect(await originServes(g), "the Global photo's address is closed");
  expect(await signUpload(cy.client, path(g)), "81's rollback took Cy's signed link away");
  await rollBack(RULE);
  expect(!(await applied(RULE)), "80's _migrations row is still there");
  expect((await signUpload(cy.client, path(g))) === null, "Cy still gets a signed link: the rule is still there");
  const left = await val("select count(*)::int from pg_proc where proname in ('upload_visible', 'upload_buzz_visible', 'upload_staff_reader')");
  expect(left === 0, `${left} functions left behind`);
  expect(!(await val("select count(*)::int from pg_policies where schemaname = 'storage' and policyname = 'uploads_read_visible'")), "the policy is still there");
});
if (!RESTORE) {
  await check("80 and 81 apply again", async () => {
    await apply(RULE);
    await apply(BUCKET);
    expect((await bucketPublic()) === false, "the bucket is public");
    expect(!(await originServes(g)), "the public address opens");
    expect(await signUpload(cy.client, path(g)), "Cy lost the Global photo");
  });
}

await check("everything made is deleted (rows, files, accounts); every table's row count and the bucket's file count are as at the start", async () => {
  const ours = accounts.map(lit).join(", ");
  await sql(`delete from public.feed_posts where author_id in (${ours})`);
  await sql(`delete from public.follows where follower_id in (${ours}) or followee_id in (${ours})`);
  const files = [];
  for (const id of accounts) for (const kind of ["posts", "avatars", "stories"]) {
    const { data } = await admin.storage.from("uploads").list(`${kind}/${id}`, { limit: 1000 });
    for (const o of data ?? []) files.push(`${kind}/${id}/${o.name}`);
  }
  if (files.length > 0) {
    const { error } = await admin.storage.from("uploads").remove(files);
    expect(!error, error?.message);
  }
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
  await sleep(2000);
  const after = await counts();
  const expected = { ...baseline, _migrations: baseline._migrations + (RESTORE ? 0 : 2) };
  const drift = Object.entries(after).filter(([t, n]) => t !== "media_jobs" && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  expect(drift.length === 0, drift.join(", "));
});
console.log(`${failures ? "✗" : "✓"} private uploads on staging: ${passes} passed, ${failures} failed; 80 and 81 ${RESTORE ? "rolled back" : "applied"} on staging`);
process.exit(failures ? 1 : 0);
