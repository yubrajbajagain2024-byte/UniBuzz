// Staging accounts for looking at organization accounts in a browser (apps/web/e2e/organization-accounts.mjs) and in the
// app on a simulator: three students of one campus (Ann, the owner the organization names; Bob, whom it later asks to
// take over; Cara, who only looks), a staff admin with an authenticator, and an organization signed up with an address
// outside every university. All made by the admin API, confirmed, no email sent. The organization starts as a sign-up
// leaves it: closed, its owner not yet asked. Bob has a post on Orbit and a buzz, for the organization to meet.
// It needs migration 82 on staging and applies nothing: apply 82 first (and 83 before it, to look at Buzz as production
// has it), and roll them back afterwards if staging did not have them.
// Passwords, the authenticator's key and the codes live only in the git-ignored state file beside this script
// (.organization-e2e.json, mode 0600). Never runs against production: it refuses production's ref and any project not
// named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/organization-e2e-accounts.mjs create
//       makes the accounts (once: `delete` first to start again); prints their emails and roles only
//   eval "$(node supabase/tests/staging/organization-e2e-accounts.mjs env)"
//       sets NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY and EXPO_PUBLIC_SUPABASE_URL / _ANON_KEY of staging for the website and
//       the app, without printing them (the anon key is public by design)
//   … organization-e2e-accounts.mjs codes <new address>
//       asks Supabase Auth, through the admin API, for the organization's change of address: the change is left pending
//       and its codes are kept in the state file (staging's mailer sends two emails an hour and refuses made-up addresses)
//   … organization-e2e-accounts.mjs hour
//       moves back the clock of "one request to hand over an hour"
//   … organization-e2e-accounts.mjs recover <site>
//       prints a one-time address on <site> that lands the organization's account on the reset page, as the link of a
//       "Forgot password" email would (made with the admin API: no email). For the account after a change of owner
//       (migration 89), which opens only with a new password. The caller reads it; it is never logged.
//   … organization-e2e-accounts.mjs password
//       gives the organization's account a new password with the admin API and keeps it, with the address it signs in
//       with by now (`signInEmail`), in the state file: after a change of owner that closes the account until its owner approves the
//       password, which is the state the app's closed screen is looked at in
//   … organization-e2e-accounts.mjs delete
//       removes everything the accounts made and the accounts, compares every table's row count with the start, then
//       removes the state file
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { enrolAuthenticator } from "./mfa.mjs";

// The shared sources import their siblings without an extension, as the bundlers resolve them; this hook adds it (as the
// unit tests in packages/shared/tests do), so the apps' own schemas and queries run here.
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
const STATE_FILE = new URL("./.organization-e2e.json", import.meta.url);
const MIGRATION = "20261216000000_organization_accounts.sql";
const [command = "", arg1] = process.argv.slice(2);

const readState = () => (fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : null);
const saveState = (s) => fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 1), { mode: 0o600 });
const shellQuote = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

// --- The one command that only reads the state file ---------------------------------------------------------------------------
if (command === "env") {
  const state = readState();
  if (!state?.url) throw new Error("No accounts yet: run `create` first (with SUPABASE_ACCESS_TOKEN and STAGING_SUPABASE_REF).");
  for (const prefix of ["NEXT_PUBLIC", "EXPO_PUBLIC"]) {
    console.log(`export ${prefix}_SUPABASE_URL=${shellQuote(state.url)}`);
    console.log(`export ${prefix}_SUPABASE_ANON_KEY=${shellQuote(state.anon)}`);
  }
  process.exit(0);
}
if (!["create", "codes", "hour", "recover", "password", "delete"].includes(command)) throw new Error("Usage: organization-e2e-accounts.mjs create | env | codes <new address> | hour | recover <site> | password | delete");

// --- Staging ----------------------------------------------------------------------------------------------------------------------
const REF = process.env.STAGING_SUPABASE_REF;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!REF || !TOKEN) throw new Error("Set STAGING_SUPABASE_REF and SUPABASE_ACCESS_TOKEN");
if (REF === PRODUCTION) throw new Error("These are test accounts: this never runs against production.");
async function mgmt(method, path, body) {
  const r = await fetch(`https://api.supabase.com${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path.replace(REF, "<staging ref>")} -> ${r.status}: ${text.slice(0, 600)}`);
  return text ? JSON.parse(text) : null;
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
const exists = (table) => val(`select to_regclass('public.${table}') is not null`);
async function counts() {
  const tables = (await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((r) => r.relname);
  return Object.fromEntries((await sql(`select ${tables.map((t) => `(select count(*)::int from public."${t}") as "${t}"`).join(", ")}`)).map((r) => Object.entries(r))[0]);
}
if (!(await val(`select count(*)::int from public._migrations where name = ${lit(MIGRATION)}`))) throw new Error(`${MIGRATION} is not on staging: apply it first (this script applies nothing).`);

const state = readState();
const organizationId = async () => val(`select id from public.organizations where account_id = ${lit(state.accounts.org.id)}`);

// --- codes: a change of the organization's address, left pending, without an email -----------------------------------------
if (command === "codes") {
  if (!state || !arg1) throw new Error("Usage: codes <new address> (after `create`)");
  const current = await val(`select email::text from auth.users where id = ${lit(state.accounts.org.id)}`);
  const secure = (await mgmt("GET", `/v1/projects/${REF}/config/auth`)).mailer_secure_email_change_enabled === true;
  const codes = { for: arg1.toLowerCase(), current, secure };
  // The new address's code first, then (where the project asks both sides) the current one's: each call keeps the other's.
  for (const type of secure ? ["email_change_new", "email_change_current"] : ["email_change_new"]) {
    const { data, error } = await admin.auth.admin.generateLink({ type, email: current, newEmail: codes.for });
    if (error) throw new Error(`${type}: ${error.status ?? "?"} ${error.message}`);
    codes[type] = data.properties.email_otp;
  }
  state.codes = codes;
  saveState(state);
  console.log(`A change to ${codes.for} is pending; ${secure ? "both addresses confirm" : "the new address confirms"} (codes in the state file).`);
  process.exit(0);
}

// --- hour: the hand-over's clock -------------------------------------------------------------------------------------------------
if (command === "hour") {
  if (!state) throw new Error("No accounts yet: run `create` first.");
  await sql(`update public.organization_handover_asks set asked_at = now() - interval '2 hours' where organization_id = (select id from public.organizations where account_id = ${lit(state.accounts.org.id)})`);
  console.log("The organization may ask again.");
  process.exit(0);
}

// --- recover: a one-time way to the reset page for the organization's account, without an email ------------------------------------
if (command === "recover") {
  if (!state || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(arg1 ?? "")) throw new Error("Usage: recover <site> (a local site, after `create`)");
  const email = await val(`select email::text from auth.users where id = ${lit(state.accounts.org.id)}`);
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error) throw new Error(`recovery: ${error.status ?? "?"} ${error.message}`);
  console.log(`${arg1}/auth/callback?token_hash=${data.properties.hashed_token}&type=recovery`);
  process.exit(0);
}

// --- password: a new password for the organization's account, kept in the state file ---------------------------------------------
if (command === "password") {
  if (!state) throw new Error("No accounts yet: run `create` first.");
  const password = `Oe2e-${randomBytes(15).toString("base64url")}!9`;
  const { error } = await admin.auth.admin.updateUserById(state.accounts.org.id, { password });
  if (error) throw new Error(`password: ${error.status ?? "?"} ${error.message}`);
  state.accounts.org.password = password;
  state.accounts.org.signInEmail = await val(`select email::text from auth.users where id = ${lit(state.accounts.org.id)}`);
  saveState(state);
  console.log("The organization's account has a new password (in the state file).");
  process.exit(0);
}

// --- delete ----------------------------------------------------------------------------------------------------------------------
if (command === "delete") {
  if (!state) { console.log("No state file: nothing to delete."); process.exit(0); }
  // The accounts in the state file, and any other made with this run's addresses (the browser's own sign-up).
  const ids = [...new Set([...Object.values(state.accounts).map((a) => a.id).filter(Boolean), ...(await sql(`select id from auth.users where email like ${lit(`unibuzz-e2e-org-${state.run}%`)}`)).map((r) => r.id)])];
  const ours = ids.map(lit).join(", ") || "null";
  const org = state.accounts.org?.id ? await organizationId() : null;
  const events = (await sql(`select id from public.events where author_id in (${ours})${org ? ` or organization_id = ${lit(org)}` : ""}`)).map((r) => r.id);
  const buzz = [...(await sql(`select id from public.buzz_posts where author_id in (${ours})`)), ...(await sql(`select id from public.buzz_comments where author_id in (${ours})`))].map((r) => r.id);
  const posts = (await sql(`select id from public.feed_posts where author_id in (${ours})`)).map((r) => r.id);
  const entities = [...events, ...buzz, ...posts].map(lit).join(", ") || "null";
  await sql(`delete from public.reports where reporter_id in (${ours})`);
  for (const t of ["report_auto_hides", "mod_queue", "moderation_events"]) {
    if (await exists(t)) await sql(`delete from public.${t} where entity_id in (${entities})`).catch(() => undefined);
  }
  await sql(`delete from public.conversations where id in (select conversation_id from public.conversation_members where user_id in (${ours}))`);
  await sql(`delete from public.events where id in (${events.map(lit).join(", ") || "null"})`);
  await sql(`delete from public.post_comments where user_id in (${ours})`);
  await sql(`delete from public.post_likes where user_id in (${ours})`);
  await sql(`delete from public.feed_posts where author_id in (${ours})`);
  await sql(`delete from public.buzz_posts where author_id in (${ours})`);
  await sql(`delete from public.buzz_comments where author_id in (${ours})`);
  await sql(`delete from public.buzz_rate_log where user_id in (${ours})`).catch(() => undefined);
  await sql(`delete from public.organizations where account_id in (${ours})`);
  await sql(`delete from public.staff where user_id in (${ours})`);
  if (await exists("audit_request_context")) await sql(`delete from public.audit_request_context where actor_id in (${ours})`);
  // The audit logs are append-only: these accounts' rows stay, and are counted so the comparison allows for them.
  const targets = [org, ...events].filter(Boolean).map(lit).join(", ") || "null";
  const kept = {};
  for (const log of ["staff_audit_log", "audit_log"]) {
    if (await exists(log)) kept[log] = await val(`select count(*)::int from public.${log} where actor_id in (${ours}) or target_id in (${ours}) or target_id in (${targets})`);
  }
  for (const id of ids) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) console.log(`  ! ${id}: ${error.message}`);
  }
  await new Promise((r) => setTimeout(r, 2000));
  const after = await counts();
  const expected = { ...state.baseline };
  for (const [log, n] of Object.entries(kept)) expected[log] = (state.baseline[log] ?? 0) + n;
  // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves.
  const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
  const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== expected[t]).map(([t, n]) => `${t}: ${expected[t]} → ${n}`);
  console.log(`Deleted ${ids.length} staging test accounts and what they made; ${Object.values(kept).reduce((a, b) => a + b, 0)} audit log rows of theirs stay (append-only).`);
  console.log(drift.length ? `✗ row counts differ from the start: ${drift.join(", ")}` : "✓ every table's row count is as at the start");
  if (!drift.length) fs.unlinkSync(STATE_FILE);
  else console.log("  the state file is kept: look at the tables above, then run `delete` again");
  process.exit(drift.length ? 1 : 0);
}

// --- create ----------------------------------------------------------------------------------------------------------------------
if (state) throw new Error("There are accounts already (the state file): run `delete` first to start again.");
const { organizationSignUpMetadata, organizationSignUpSchema } = await import(new URL("../../../packages/shared/src/schemas/events.ts", import.meta.url));
const { acceptBuzzGate } = await import(new URL("../../../packages/shared/src/buzz/queries.ts", import.meta.url));
const run = Date.now().toString(36);
const fresh = { run, url: URL_, anon: ANON, baseline: await counts(), accounts: {}, ids: {} };
saveState(fresh);
async function account(key, name, { email, meta } = {}) {
  // No "+" in these addresses: the app's development sign-in link (dev-login) reads one as a space.
  const address = email ?? `unibuzz-e2e-org-${run}-${key}@txstate.edu`;
  const password = `Oe2e-${randomBytes(15).toString("base64url")}!9`;
  const { data, error } = await admin.auth.admin.createUser({ email: address, password, email_confirm: true, user_metadata: meta ?? { full_name: name } });
  if (error) throw new Error(`${key}: ${error.message}`);
  fresh.accounts[key] = { id: data.user.id, email: address, password, name };
  saveState(fresh);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email: address, password });
  if (s.error) throw new Error(`${key}: ${s.error.message}`);
  return c;
}
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const clients = {};
for (const [key, name] of [["ann", "Ann Owner"], ["bob", "Bob Next"], ["cara", "Cara Reader"], ["staff", "Staging Staff (organizations)"]]) clients[key] = await account(key, name);
const people = Object.values(fresh.accounts).map((a) => lit(a.id)).join(", ");
// A verified student's standing: the campus, and an account older than the rules for new accounts ask.
await sql(`update public.profiles set university_id = ${lit(TX)}, created_at = now() - interval '3 days' where id in (${people})`);
await sql(`insert into public.staff (user_id, role) values (${lit(fresh.accounts.staff.id)}, 'admin')`);
fresh.accounts.staff.totp = await enrolAuthenticator(clients.staff, "Browser check");
for (const key of ["ann", "bob", "cara", "staff"]) fresh.accounts[key].username = await val(`select username from public.profiles where id = ${lit(fresh.accounts[key].id)}`);
saveState(fresh);

// The organization, as its sign-up form sends it: an outside address, the campus, and the owner by username.
const orgName = `Rehearsal Robotics ${run}`;
const orgEmail = `unibuzz-e2e-org-${run}@example.com`;
const input = organizationSignUpSchema.parse({ name: orgName, kind: "club", universityId: TX, email: orgEmail, password: "not-used-here", owner: `@${fresh.accounts.ann.username}`, website: "https://robotics.example.org", phone: "512 555 0100", address: "LBJ Student Center 3-1", description: "We build robots.", services: "Workshops\nTutoring" });
await account("org", orgName, { email: orgEmail, meta: organizationSignUpMetadata(input) });
fresh.ids.organization = await val(`select id from public.organizations where account_id = ${lit(fresh.accounts.org.id)}`);
fresh.ids.university = TX;

// Something of a student's for the organization to meet: a post on Orbit, and a buzz past Buzz's publishing delay.
fresh.ids.post = await val(`insert into public.feed_posts (author_id, kind, body) values (${lit(fresh.accounts.bob.id)}, 'post', ${lit(`Looking for a study group this week. (e2e ${run})`)}) returning id`);
await acceptBuzzGate(clients.bob, await val("select public.buzz_guidelines_version()"));
const buzz = await admin.rpc("buzz_v2_create", { p_author: fresh.accounts.bob.id, p_input: { text: `Where does robotics meet? (e2e ${run})` }, p_status: "active", p_support_link: false, p_moderation: null });
if (buzz.error) throw new Error(`a student's buzz: ${buzz.error.message}`);
fresh.ids.buzz = buzz.data.id;
await sql(`update public.buzz_posts set visible_at = now() - interval '1 minute' where id = ${lit(fresh.ids.buzz)}`);
saveState(fresh);

console.log(`Staging project ${project.name}: organization test accounts ready (state in supabase/tests/staging/.organization-e2e.json, mode 0600)`);
for (const [key, a] of Object.entries(fresh.accounts)) console.log(`  ${key.padEnd(5)} ${a.email}${a.username ? `  @${a.username}` : ""}${key === "staff" ? "  staff admin, authenticator enrolled" : key === "org" ? `  organization "${orgName}", closed, owner named: @${fresh.accounts.ann.username}` : ""}`);
