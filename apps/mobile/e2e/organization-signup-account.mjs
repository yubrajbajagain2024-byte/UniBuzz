// What the app's organization sign-up flows (e2e/flows/14, 15 and 16) need on the staging project, and what they left
// there. Never production: it refuses production's ref and any project not named as staging. It needs migrations 82
// and 87 on staging and applies nothing.
// mail: none: it reads what the sandbox caught and sends nothing (the flow's own "Send code" is the sender).
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node apps/mobile/e2e/organization-signup-account.mjs seed
//       # two students of the campus who could answer for the organization, the first with a profile photo, made
//       # with the admin API (no email); prints the address to sign up with in the app
//   eval "$(… organization-signup-account.mjs values <address>)"
//       # ORG_NAME, SEARCH (what to type to find the two), OWNER and OWNER_NAME, OTHER and OTHER_NAME, for the flows
//   … MAILTRAP_API_TOKEN=… MAILTRAP_SANDBOX_ID=… organization-signup-account.mjs code <address>
//       # the code in the confirmation email the sandbox caught for the address
//   … organization-signup-account.mjs state <address>     # what the database and the account's metadata hold
//   … organization-signup-account.mjs answer <address> accept|decline
//       # the person the account named answers, signed in as themselves, through the apps' own query
//   … organization-signup-account.mjs verify <address>    # a member of staff of the run verifies the organization,
//                                                         # by the function behind the console's button
//   … organization-signup-account.mjs delete <address>    # the account, its organization, its photo and the run's people
//
// Staging's keys for Metro come from recovery-account.mjs: eval "$(node e2e/recovery-account.mjs env)".
import zlib from "node:zlib";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { caughtMail } from "../../../scripts/mail-sandbox.mjs";
import { enrolAuthenticator } from "../../../supabase/tests/staging/mfa.mjs";

// The shared sources import their siblings without an extension, as the bundlers resolve them; this hook adds it, so
// the apps' own queries run here against staging.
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

const REF = process.env.STAGING_SUPABASE_REF, TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === "dskbzoqreandwwpxiplh") throw new Error("This tool makes and deletes accounts: it never runs against production.");
const mgmt = async (path, body) => {
  const r = await fetch(`https://api.supabase.com${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`the Management API answered ${r.status}`);
  return r.json();
};
const project = await mgmt(`/v1/projects/${REF}`);
if (!/staging/i.test(project.name)) throw new Error(`Refusing: project "${project.name}" is not named as a staging project.`);
const sql = (query) => mgmt(`/v1/projects/${REF}/database/query`, { query });
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const val = async (q) => { const row = (await sql(q))[0]; return row ? row[Object.keys(row)[0]] : undefined; };
const keys = await mgmt(`/v1/projects/${REF}/api-keys?reveal=true`);
const url = `https://${REF}.supabase.co`;
const key = (name) => keys.find((k) => k.name === name).api_key;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, key("service_role"), opts);
const S = (rel) => import(new URL(`../../../packages/shared/src/${rel}`, import.meta.url));

const [command, address, answer] = process.argv.slice(2);
/** This tool's own addresses: app-org-<run>@example.com signs up in the app; app-org-<run>-<name>@txstate.edu are the people around it. */
const runOf = (email) => /^app-org-([a-z0-9]+)@example\.com$/.exec(String(email ?? "").toLowerCase())?.[1] ?? null;
const run = command === "seed" ? Date.now().toString(36) : runOf(address);
const values = (r) => ({
  ORG_NAME: `Rehearsal Robotics ${r}`,
  SEARCH: `own${r}`,
  OWNER: `own${r}olive`, OWNER_NAME: `Olive Rehearsal${r}`,
  OTHER: `own${r}oscar`, OTHER_NAME: `Oscar Rehearsal${r}`,
});
/** A plain square PNG, so the owner's photo is something to see in the search's row. */
function png(size, [red, green, blue]) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) raw.set([red, green, blue], y * (size * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/** Signs a person of the run in with a password set for the occasion (the admin API; no email). */
async function signedIn(id) {
  const password = `Org-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const set = await admin.auth.admin.updateUserById(id, { password });
  if (set.error) throw new Error(set.error.message);
  const c = createClient(url, key("anon"), opts);
  const s = await c.auth.signInWithPassword({ email: set.data.user.email, password });
  if (s.error) throw new Error(s.error.message);
  return c;
}
const person = async (name, username, fullName) => {
  const { data, error } = await admin.auth.admin.createUser({ email: `app-org-${run}-${name}@txstate.edu`, password: `Org-${run}-${Math.random().toString(36).slice(2, 10)}!`, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error) throw new Error(`${name}: ${error.message}`);
  if (username) await sql(`update public.profiles set username = ${lit(username)} where id = ${lit(data.user.id)}`);
  return data.user.id;
};
const account = async () => {
  const id = await val(`select id from auth.users where email = ${lit(address.toLowerCase())}`);
  if (!id) throw new Error("no such account: the app has not signed it up yet");
  return id;
};

if (command === "seed") {
  if (!(await val("select to_regprocedure('public.organization_owner_search(text)') is not null"))) throw new Error("Migration 87 is not on staging: apply it first (supabase/tests/staging/organization-owner-search.mjs).");
  const v = values(run);
  const olive = await person("olive", v.OWNER, v.OWNER_NAME);
  await person("oscar", v.OTHER, v.OTHER_NAME);
  const { uploadImage } = await S("queries/storage.ts");
  const c = await signedIn(olive);
  const photo = await uploadImage(c, { kind: "avatars", userId: olive, file: new Uint8Array(png(96, [22, 111, 229])), contentType: "image/png" });
  const saved = await c.from("profiles").update({ avatar_url: photo }).eq("id", olive);
  if (saved.error) throw new Error(saved.error.message);
  console.log(`app-org-${run}@example.com`);
} else if (command === "values" && run) {
  for (const [k, v] of Object.entries(values(run))) console.log(`${k}=${JSON.stringify(v)}`);
} else if (command === "code" && run) {
  const caught = await caughtMail({ to: address, since: Date.now() - 10 * 60_000 });
  if (!caught?.code) throw new Error(caught ? "the caught email has no code standing alone" : "no email was caught for the address in the last ten minutes");
  console.log(caught.code);
} else if (command === "state" && run) {
  const id = await account();
  const [state] = await sql(`select
    (select jsonb_build_object('name', o.name, 'kind', o.kind, 'campus', (select u.name from public.universities u where u.id = o.university_id), 'about', o.description, 'website', o.website,
        'contact_email', o.contact_email, 'phone', o.phone, 'location', o.address, 'services', o.services, 'photo', o.avatar_url is not null, 'hours', o.hours is not null,
        'verified', o.verified, 'owner_status', o.owner_status, 'owner', (select p.username from public.profiles p where p.id = o.owner_id), 'times_named', o.owner_invites)
      from public.organizations o where o.account_id = ${lit(id)}) as organization,
    (select jsonb_build_object('step', u.raw_user_meta_data ->> 'organization_step', 'owner_picked', u.raw_user_meta_data ->> 'organization_owner', 'confirmed', u.email_confirmed_at is not null)
      from auth.users u where u.id = ${lit(id)}) as account,
    (select not public.organization_account_closed(${lit(id)})) as open,
    (select count(*)::int from public.notifications n where n.data ->> 'event' = 'organization_owner_invite'
        and n.user_id in (select id from auth.users where email like ${lit(`app-org-${run}-%@txstate.edu`)})) as invitations,
    (select coalesce(jsonb_agg(jsonb_build_object('searches_this_hour', s.hour_searches, 'people_shown', cardinality(s.shown))), '[]'::jsonb)
      from public.organization_owner_searches s where s.account_id = ${lit(id)}) as searches`);
  console.log(JSON.stringify(state, null, 2));
} else if (command === "answer" && run && ["accept", "decline"].includes(answer)) {
  const id = await account();
  const o = (await sql(`select id, owner_id, owner_status from public.organizations where account_id = ${lit(id)}`))[0];
  if (!o?.owner_id || o.owner_status !== "invited") throw new Error(`nobody is waiting to answer: ${JSON.stringify(o ?? null)}`);
  const { respondToOrganizationOwnership } = await S("queries/events.ts");
  const status = await respondToOrganizationOwnership(await signedIn(o.owner_id), o.id, answer === "accept");
  console.log(`${await val(`select username from public.profiles where id = ${lit(o.owner_id)}`)}: ${status}`);
} else if (command === "verify" && run) {
  const id = await account();
  const org = await val(`select id from public.organizations where account_id = ${lit(id)}`);
  const staff = (await val(`select id from auth.users where email = ${lit(`app-org-${run}-staff@txstate.edu`)}`)) ?? (await person("staff", null, `Staff Rehearsal${run}`));
  await sql(`insert into public.staff (user_id, role) values (${lit(staff)}, 'admin') on conflict (user_id) do update set role = excluded.role`);
  const c = await signedIn(staff);
  await enrolAuthenticator(c);
  const r = await c.rpc("events_console_set_organization", { p_org: org, p_verified: true, p_note: `App check ${run}` });
  if (r.error) throw new Error(r.error.message);
  console.log(`verified: the account is ${(await val(`select not public.organization_account_closed(${lit(id)})`)) ? "open" : "still closed"}`);
} else if (command === "delete" && run) {
  const users = await sql(`select id, email from auth.users where email = ${lit(address.toLowerCase())} or email like ${lit(`app-org-${run}-%@txstate.edu`)}`);
  const ours = users.map((u) => lit(u.id)).join(", ") || "null";
  const files = (await sql(`select name from storage.objects where bucket_id = 'uploads' and owner_id in (${users.map((u) => lit(u.id)).join(", ") || "null"})`)).map((r) => r.name);
  if (files.length) await admin.storage.from("uploads").remove(files);
  await sql(`delete from public.organizations where account_id in (${ours})`);
  await sql(`delete from public.staff where user_id in (${ours})`);
  if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  for (const u of users) { const d = await admin.auth.admin.deleteUser(u.id); if (d.error) throw new Error(d.error.message); }
  console.log(`deleted ${users.length} account${users.length === 1 ? "" : "s"}, the organization and ${files.length} file${files.length === 1 ? "" : "s"}`);
} else {
  console.error("usage: organization-signup-account.mjs seed | values <address> | code <address> | state <address> | answer <address> accept|decline | verify <address> | delete <address>   (an address `seed` printed)");
  process.exit(2);
}
