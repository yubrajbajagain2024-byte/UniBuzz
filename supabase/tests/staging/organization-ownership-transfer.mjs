// A change of an organization's owner (migration 89) on the staging project, through the real Supabase stack the apps
// use: Auth's own sessions and its reauthentication email, the REST API, and the apps' own queries.
// Never runs against production: it refuses production's ref and any project not named as staging.
//
//   SUPABASE_ACCESS_TOKEN=… STAGING_SUPABASE_REF=<ref> node supabase/tests/staging/organization-ownership-transfer.mjs [--restore]
//
// What only a real project can show, and the offline suite stands in: that a session's own record of a password
// given just now is what the database reads (a session started by a one-time link approves nothing; typing the
// password again, as the apps do, approves), and that the code Auth emails to the organization's registered address
// is the one the database checks (the code is read from the caught email, compared with Auth's stored form of it, and
// taken once). Around those, as the apps would ask: the three confirmations in their order, a second request and a
// second request within the hour refused, the address held meanwhile, the owner changing at once with the previous
// owner's rights gone and the organization's event, follower and editor kept; the organization's account closed by
// the change, through Auth itself (the password it had and its session's renewal refused, the token it still holds
// reading and changing nothing, a new password set by a recovery link opening nothing until the new owner approves it
// with the code the account shows and their own password, a later reset closing it again); a request started by the
// owner from their own account; cancelled by each of its three parties; run out, on a step and by the sweep; a new owner who is
// no longer verified when they accept; an owner whose account was deleted, approved by staff with a written reason
// and for no owner who can approve; every step in the audit log, read through the Master Admin Portal's feed; then
// the rollback (the public schema as it was, object by object) and 89 again. Everything made is deleted at the end
// and every table's row count compared with the start. With --restore, 89 is rolled back once more afterwards.
//
// It needs migration 82 on staging first (production has 83, 82 and 84 to 88: apply those to rehearse its order).
// mail: one email, the code of the first change of owner, sent only while staging's mail is caught by the sandbox
// (scripts/mail-sandbox.mjs) and read back from it (MAILTRAP_API_TOKEN and MAILTRAP_SANDBOX_ID; without them the code
// is found from Auth's stored form of it, by trying every code). The later requests count a code the same way and
// are given Auth's record by hand, in the form the first one proved, so they send nothing. The account's new passwords
// are set in sessions from recovery links made with the admin API (no email); where the project emails a notice of
// every changed password, those steps take the sandbox's turn first or are reported as skipped. That the address is held
// while a request waits is asked of Auth's table itself; the same asked through Auth sends the change's emails before
// the database is asked (two at once where both addresses confirm), so that step runs only where the sandbox's plan
// takes them and is reported as skipped otherwise.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { catalog, diffCatalogs } from "../catalog.mjs";
import { enrolAuthenticator } from "./mfa.mjs";
import { caughtMail, mailSandbox, mailTurn } from "../../../scripts/mail-sandbox.mjs";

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
const MIGRATION = "20261223000000_organization_ownership_transfer.sql";
const ROLLBACK = "supabase/rollbacks/20261223000000_organization_ownership_transfer.down.sql";
const NEEDS = "20261216000000_organization_accounts.sql";
const S = (rel) => import(new URL(`packages/shared/src/${rel}`, ROOT));
const {
  acceptOwnershipTransfer, approveOrganizationAccountPassword, approveOwnershipTransfer, cancelOwnershipTransfer, confirmOwnershipTransferCode, createEvent, getEvent,
  getOrganizationAccount, getOrganizationWithOwner, listHandoverInvitations, listOrganizationAccountsToOpen, listOrganizationMembers, requestOrganizationAccountCode,
  requestOwnershipTransferCode, respondToOrganizationOwnership, setOrganizationAccountOwner, startOwnershipTransfer, toggleOrganizationFollow, withdrawOrganizationHandover,
} = await S("queries/events.ts");
const { confirmPasswordAgain } = await S("queries/auth.ts");
const { PASSWORD_AGAIN_REFUSED } = await S("auth.ts");
const { eventHost } = await S("events.ts");
const { eventFormSchema, organizationSignUpMetadata, organizationSignUpSchema } = await S("schemas/events.ts");
const { isPasswordNeededAgain, ownershipCardForNewOwner, ownershipCardForOwner, ownershipStaffLine } = await S("organization-transfer.ts");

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

let failures = 0, passes = 0, skips = 0;
const ok = (n) => { passes++; console.log(`  ✓ ${n}`); };
/** A step that was not run: said so, and counted apart from what passed. */
const skip = (n, why) => { skips++; console.log(`  – SKIPPED, not run: ${n} (${why})`); };
const fail = (n, e) => { failures++; console.log(`  ✗ ${n}: ${String(e?.message ?? e).split("\n")[0].slice(0, 500)}`); };
async function check(name, fn) { try { await fn(); ok(name); } catch (e) { fail(name, e); } }
const expect = (cond, message) => { if (!cond) throw new Error(message); };
/** The error a call was refused with; fails when it was allowed. */
const refusal = async (p) => { try { await p; } catch (e) { return e; } throw new Error("it was allowed"); };
const rejects = async (p, pattern) => { const e = await refusal(p); expect(new RegExp(pattern, "i").test(String(e?.message ?? e)), `other error: ${e?.message ?? e}`); };
const rpc = async (c, fn, args) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(error.message); return data; };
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

const run = Date.now().toString(36);
/** Every account of this run, for the audit rows that stay; `accounts` holds those still to delete. */
const everyone = [];
const accounts = [];
console.log(`Staging project ${project.name}: a change of an organization's owner, migration 89 (run ${run})${RESTORE ? ", restoring afterwards" : ""}`);
const mail = await mailSandbox({ ref: REF, token: TOKEN });
console.log(`  mail: ${mail.ok ? mail.why : `the step that sends an email is skipped: ${mail.why}`}`);

if (!(await applied(NEEDS))) throw new Error("Staging lacks migration 82: apply 83, then 82 (and 84 to 88 for production's order) first, and roll them back afterwards.");
if (await applied(MIGRATION)) {
  console.log(`  ${MIGRATION} is already on staging: rolling it back first, to start from production's state`);
  await rollBack();
}
const original = await catalog(sql);
const baseline = await counts();
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const ORG_NAME = `Transfer Rehearsal ${run}`;
// An address outside every university: what a club with only a mailbox of its own signs up with. The code goes there.
const ORG_EMAIL = `st-own-${run}@example.com`;

/** A signed-in account made with the admin API (no email sent). Its session is a password's, given just now. */
async function account(key, { email, meta } = {}) {
  const address = email ?? `st-own-${run}-${key}@txstate.edu`;
  const password = `Ow-${run}-${Math.random().toString(36).slice(2, 10)}!`;
  const { data, error } = await admin.auth.admin.createUser({ email: address, password, email_confirm: true, user_metadata: meta ?? { full_name: `${key[0].toUpperCase()}${key.slice(1)} Rehearsal` } });
  if (error) throw new Error(`${key}: ${error.message}`);
  accounts.push(data.user.id);
  everyone.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email: address, password });
  if (s.error) throw new Error(`${key}: ${s.error.message}`);
  return { id: data.user.id, c, email: address, password };
}
const username = (who) => val(`select username from public.profiles where id = ${lit(who.id)}`);
const hourPassed = () => sql(`update public.organization_handover_asks set asked_at = now() - interval '2 hours' where organization_id = ${lit(orgId)}`);
const ownerSeen = async () => (await getOrganizationWithOwner(cara.c, { id: orgId }))?.owner?.id ?? null;
const waiting = () => val(`select count(*)::int from public.organization_handovers where organization_id = ${lit(orgId)}`);
const told = (who, event) => val(`select count(*)::int from public.notifications where user_id = ${lit(who.id)} and data ->> 'event' = ${lit(`organization_transfer_${event}`)} and data ->> 'organizationId' = ${lit(orgId)}`);
const audited = (action) => val(`select count(*)::int from public.audit_log where target_type = 'organization' and target_id = ${lit(orgId)} and action = ${lit(`organization.transfer_${action}`)}`);
/** Auth's stored form of a reauthentication code, as its source computes it: SHA-224 of the address and the code. */
const stored = (email, code) => createHash("sha224").update(email + code).digest("hex");
const authRecord = async () => (await sql(`select coalesce(reauthentication_token, '') as token, reauthentication_sent_at as sent, email::text as email from auth.users where id = ${lit(org.id)}`))[0];
/**
 * A code for a later request, without an email: the request is counted by the database as the apps' call counts it,
 * and Auth's record is written in the form the first, emailed code proved.
 */
async function codeByHand(code = "31415926") {
  const asked = await rpc(org.c, "organization_transfer_code_request");
  expect(asked.status === "send", `the code request answered ${JSON.stringify(asked)}`);
  await sql(`update auth.users set reauthentication_token = ${lit(stored(ORG_EMAIL, code))}, reauthentication_sent_at = now() where id = ${lit(org.id)}`);
  return code;
}
/** A client that carries one access token and nothing else: what a browser left signed in still holds. */
const holding = (token) => createClient(URL_, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } });
/** A session of the organization's account from a recovery link (made with the admin API: no email), as its mailbox gives one. */
async function byRecoveryLink() {
  const link = await admin.auth.admin.generateLink({ type: "recovery", email: ORG_EMAIL });
  if (link.error) throw new Error(`the recovery link: ${link.error.message}`);
  const c = createClient(URL_, ANON, opts);
  const signedIn = await c.auth.verifyOtp({ type: "recovery", token_hash: link.data.properties.hashed_token });
  if (signedIn.error) throw new Error(`the recovery sign-in: ${signedIn.error.message}`);
  return c;
}
const newPassword = () => `Re-${run}-${Math.random().toString(36).slice(2, 10)}!`;
/** Where the organization's account stands, as its own session reads it. */
const standing = async (c) => { const a = await getOrganizationAccount(c); return { open: a?.open, shut: a?.access?.shut, why: a?.access?.why, has_password: a?.access?.has_password }; };
const accountAudited = (action) => val(`select count(*)::int from public.audit_log where target_type = 'organization' and target_id = ${lit(orgId)} and action = ${lit(`organization.account_${action}`)}`);
/**
 * The account's owner opens it after a change of owner, as the apps do: a new password in a recovery session, typed
 * again for the code (a second after it was set: a session's record of a password is in whole seconds), the owner's
 * approval with their own password, and the password once more. `org.c` is the account's open session afterwards.
 */
async function reopenAccount(owner) {
  const c = await byRecoveryLink();
  const password = newPassword();
  const set = await c.auth.updateUser({ password });
  if (set.error) throw new Error(`setting the account's password: ${set.error.message}`);
  await sleep(2100);
  let shown = await requestOrganizationAccountCode(c, password);
  if (shown.status === "wait") { await sleep((shown.seconds + 1) * 1000); shown = await requestOrganizationAccountCode(c, password); }
  expect(shown.status === "code", `the account's code: ${shown.status}`);
  const approved = await approveOrganizationAccountPassword(owner.c, orgId, shown.code, owner.password);
  expect(approved.status === "approved", `the owner's approval: ${JSON.stringify(approved)}`);
  await sleep(1100);
  await confirmPasswordAgain(c, password);
  expect((await getOrganizationAccount(c)).open === true, "the account did not open");
  org.c = c;
  org.password = password;
}
/** The owner types their password again, as the apps do before the approval, and approves. */
async function approveAs(owner) {
  await confirmPasswordAgain(owner.c, owner.password);
  return approveOwnershipTransfer(owner.c, orgId);
}

let ann, bob, cara, staff, org, orgId, annName, bobName, caraName, eventId, proven = false, stale = null, notices = false;
try {
  // --- The state production has, and 89 on top of it ----------------------------------------------------------------------------
  await check("three students of one campus, a staff admin past the second factor, and an organization account that is open: Ann its owner, an event, a follower and an editor", async () => {
    [ann, bob, cara, staff] = [await account("ann"), await account("bob"), await account("cara"), await account("staff")];
    await sql(`update public.profiles set university_id = ${lit(TX)}, created_at = now() - interval '3 days' where id in (${accounts.map(lit).join(", ")})`);
    await sql(`insert into public.staff (user_id, role) values (${lit(staff.id)}, 'admin')`);
    await enrolAuthenticator(staff.c);
    [annName, bobName, caraName] = [await username(ann), await username(bob), await username(cara)];
    const input = organizationSignUpSchema.parse({ name: ORG_NAME, kind: "club", universityId: TX, email: ORG_EMAIL, password: "not-used-here", owner: `@${annName}`, description: "A rehearsal." });
    org = await account("org", { email: ORG_EMAIL, meta: organizationSignUpMetadata(input) });
    orgId = (await getOrganizationAccount(org.c)).organization.id;
    expect((await respondToOrganizationOwnership(ann.c, orgId, true)) === "accepted", "the owner could not accept");
    await rpc(staff.c, "events_console_set_organization", { p_org: orgId, p_verified: true, p_note: `Rehearsal ${run}` });
    expect((await getOrganizationAccount(org.c)).open === true, "the account is not open");
    eventId = (await createEvent(org.c, eventFormSchema.parse({ title: `Transfer rehearsal ${run}`, startsAt: new Date(Date.now() + 864e5).toISOString(), category: "tech", allDay: "" }))).id;
    await toggleOrganizationFollow(cara.c, cara.id, orgId);
    await sql(`insert into public.organization_members (organization_id, user_id, role) values (${lit(orgId)}, ${lit(cara.id)}, 'editor') on conflict do nothing`);
    // A phone the account is signed in on, for what a change of owner takes away with its sessions.
    const phone = await org.c.from("device_push_tokens").insert({ user_id: org.id, token: `st-own-${run}`, platform: "ios" });
    if (phone.error) throw new Error(`the account's push token: ${phone.error.message}`);
    expect((await ownerSeen()) === ann.id, "Ann is not shown as its owner");
  });

  await check("89 applies on its own and is recorded; signed out there is nothing to call, and its helpers are closed to the API", async () => {
    const started = Date.now();
    await apply();
    console.log(`    applied in ${Date.now() - started - 3000} ms`);
    expect(await applied(MIGRATION), "not recorded");
    const api = ["organization_transfer_start(uuid, text)", "organization_transfer_approve(uuid)", "organization_transfer_code_request()", "organization_transfer_code_confirm(text)", "organization_transfer_accept(uuid)", "organization_transfer_cancel(uuid)",
      "organization_account_code()", "organization_account_approve(uuid, text)", "organization_accounts_to_open()"];
    const inner = ["organization_recent_password()", "organization_owner_cannot_approve(uuid)", "organization_transfer_may_own(uuid)", "organization_transfer_check(uuid)", "organization_transfers_sweep()",
      "organization_account_shut(uuid, uuid)", "organization_password_print(uuid)", "organization_account_unapproved(uuid)", "organization_password_typed_since(timestamp with time zone)"];
    const g = (await sql(`select ${api.map((f, i) => `has_function_privilege('anon', 'public.${f}', 'execute') as a${i}, has_function_privilege('authenticated', 'public.${f}', 'execute') as s${i}`).join(", ")}, ${inner.map((f, i) => `has_function_privilege('authenticated', 'public.${f}', 'execute') as h${i}`).join(", ")}`))[0];
    expect(api.every((_, i) => g[`a${i}`] === false && g[`s${i}`] === true) && inner.every((_, i) => g[`h${i}`] === false), JSON.stringify(g));
    const out = await createClient(URL_, ANON, opts).rpc("organization_transfer_accept", { p_org: orgId });
    expect(out.error, "signed out, the call was answered");
    expect((await bob.c.from("organization_account_access").select("account_id")).error, "the account's record answers the API");
    const onAuth = await val("select count(*)::int from pg_trigger where not tgisinternal and tgrelid = 'auth.users'::regclass and tgname in ('organization_password_changed', 'organization_account_keep')");
    const onStorage = await val("select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'objects_organization_shut_delete'");
    expect(onAuth === 2 && onStorage === 1, `on Auth's table: ${onAuth} of 2 triggers; on Storage's: ${onStorage} of 1 policy`);
    // An organization that never changed its owner is as it was: no record, and its account open.
    expect((await val("select count(*)::int from public.organization_account_access")) === 0 && (await getOrganizationAccount(org.c)).open === true && (await getOrganizationAccount(org.c)).access == null, "89 closed an account whose owner never changed");
    if (await val("select to_regclass('cron.job') is not null")) {
      const job = (await sql("select schedule, active from cron.job where jobname = 'organization-transfers-sweep'"))[0];
      expect(job?.schedule === "*/10 * * * *" && job.active === true, `the sweep's job: ${JSON.stringify(job)}`);
    }
  });

  // --- The three confirmations, in order ------------------------------------------------------------------------------------------
  await check("the organization account asks Bob: the request waits for the owner, its two people read their parts, nobody else does, and a second request is refused", async () => {
    await setOrganizationAccountOwner(org.c, bobName);
    const next = (await getOrganizationAccount(org.c)).next_owner;
    const hours = (Date.parse(next?.expires_at ?? "") - Date.now()) / 36e5;
    expect(next?.id === bob.id && next.step === "owner" && next.started_as === "account" && next.owner_unable == null && hours > 47 && hours <= 48, JSON.stringify(next));
    const forAnn = (await listHandoverInvitations(ann.c)).find((h) => h.id === orgId);
    const forBob = (await listHandoverInvitations(bob.c)).find((h) => h.id === orgId);
    expect(forAnn?.side === "current" && forAnn.can_act === true && forAnn.next_owner?.id === bob.id && forBob?.side === "incoming" && (await listHandoverInvitations(cara.c)).length === 0, "who reads the request");
    expect(ownershipCardForOwner(ORG_NAME, forAnn, `@${bobName}`).action === "approve" && ownershipCardForNewOwner(ORG_NAME, forBob).action === null, "the cards offer the wrong step");
    expect((await bob.c.from("organization_handovers").select("organization_id")).error, "the table answers the API");
    await rejects(setOrganizationAccountOwner(org.c, caraName), "already waiting");
    expect((await told(ann, "requested")) === 1 && (await told(bob, "requested")) === 1, "its two people were not told once each");
  });
  await check("the order holds: no code before the owner approved, no acceptance before the code, and nobody approves or accepts for someone else", async () => {
    const early = await requestOwnershipTransferCode(org.c);
    expect(early.status === "not_ready" && early.step === "owner", `a code before the approval: ${JSON.stringify(early)}`);
    const accept = await acceptOwnershipTransfer(bob.c, orgId);
    expect(accept.status === "not_ready" && accept.step === "owner", `an acceptance before the approval: ${JSON.stringify(accept)}`);
    for (const other of [bob, cara, org]) await rejects(approveOwnershipTransfer(other.c, orgId), "not available");
    for (const other of [ann, cara, org]) await rejects(acceptOwnershipTransfer(other.c, orgId), "not available");
    await rejects(rpc(staff.c, "events_console_handover", { p_org: orgId, p_approve: true, p_note: `Rehearsal ${run}: the owner is here` }), "can approve it themselves");
    expect((await ownerSeen()) === ann.id, "the owner changed");
  });
  await check("the owner's approval needs their password given just now: a session started by a one-time link approves nothing, a wrong password changes nothing, and typing the right one approves", async () => {
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: ann.email });
    if (link.error) throw new Error(`the one-time link: ${link.error.message}`);
    const byLink = createClient(URL_, ANON, opts);
    const signedIn = await byLink.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
    if (signedIn.error) throw new Error(`the one-time sign-in: ${signedIn.error.message}`);
    const amr = JSON.parse(Buffer.from(signedIn.data.session.access_token.split(".")[1], "base64url").toString()).amr;
    expect(Array.isArray(amr) && amr.length > 0 && amr.every((m) => m.method !== "password"), `the one-time session's record: ${JSON.stringify(amr)}`);
    const refused = await refusal(approveOwnershipTransfer(byLink, orgId));
    expect(isPasswordNeededAgain(refused), `refused otherwise: ${refused?.message ?? refused}`);
    const wrong = await refusal(confirmPasswordAgain(byLink, `not-${ann.password}`));
    expect(wrong.message === PASSWORD_AGAIN_REFUSED, `a wrong password said: ${wrong.message}`);
    expect(isPasswordNeededAgain(await refusal(approveOwnershipTransfer(byLink, orgId))), "approved after a wrong password");
    await confirmPasswordAgain(byLink, ann.password);
    const approved = await approveOwnershipTransfer(byLink, orgId);
    expect(approved.status === "approved" && approved.step === "code", JSON.stringify(approved));
    expect((await ownerSeen()) === ann.id && (await audited("owner_approve")) === 1, "the owner changed on the approval, or it was not audited");
    const still = await acceptOwnershipTransfer(bob.c, orgId);
    expect(still.status === "not_ready" && still.step === "code", `an acceptance before the code: ${JSON.stringify(still)}`);
  });
  const CODE = "the code Auth emails to the organization's registered address is the one the database checks: a wrong one is counted, a second within a minute waits, the right one confirms once and Auth's record of it is cleared";
  const turn = mail.ok ? await mailTurn(1) : mail;
  if (!turn.ok) {
    skip(CODE, turn.why);
    await check("…so this request's code is given by hand, in the form Auth's source computes (not proven here)", async () => {
      const result = await confirmOwnershipTransferCode(org.c, await codeByHand());
      expect(result.status === "confirmed", JSON.stringify(result));
    });
  } else await check(CODE, async () => {
    const sentAt = Date.now();
    const asked = await requestOwnershipTransferCode(org.c);
    expect(asked.status === "send" && asked.left === 3, JSON.stringify(asked));
    const again = await requestOwnershipTransferCode(org.c);
    expect(again.status === "wait" && again.seconds > 0 && again.seconds <= 60, `a second code at once: ${JSON.stringify(again)}`);
    const record = await authRecord();
    expect(record.token.length === 56 && record.email === ORG_EMAIL && Math.abs(Date.parse(record.sent) - Date.now()) < 120000, "Auth kept no record of a code for the organization's address");
    let code = null;
    if (process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_SANDBOX_ID) {
      const caught = await caughtMail({ to: ORG_EMAIL, since: sentAt });
      expect(caught, "no email was caught for the organization's address in 45 seconds");
      code = caught.code ?? caught.text.match(/\b\d{6,10}\b/)?.[0] ?? null;
      expect(code, `the caught email ("${caught.subject}") prints no code`);
      console.log(`    the email was caught: "${caught.subject.replace(/\d{6,10}/g, "<code>")}", a code of ${code.length} digits`);
    } else {
      // Nothing reads the sandbox here: every code of the length the project sends is tried against Auth's record.
      const digits = Number((await mgmt("GET", `/v1/projects/${REF}/config/auth`)).mailer_otp_length ?? 6);
      for (let n = 0; n < 10 ** digits && code === null; n++) { const tried = String(n).padStart(digits, "0"); if (stored(ORG_EMAIL, tried) === record.token) code = tried; }
      console.log(`    the sandbox is not read here: the code was found from Auth's record (${digits} digits)`);
    }
    expect(code && stored(ORG_EMAIL, code) === record.token, "Auth's stored form of the code is not SHA-224 of the address and the code: the database would never match it");
    proven = true;
    const wrongCode = String((Number(code) + 1) % 10 ** code.length).padStart(code.length, "0");
    const wrong = await confirmOwnershipTransferCode(org.c, wrongCode);
    expect(wrong.status === "wrong" && wrong.left === 4, JSON.stringify(wrong));
    const right = await confirmOwnershipTransferCode(org.c, code);
    expect(right.status === "confirmed" && right.step === "new_owner", JSON.stringify(right));
    expect((await authRecord()).token === "", "Auth's record of the code was not cleared");
    const next = (await getOrganizationAccount(org.c)).next_owner;
    expect(next?.step === "new_owner" && (await audited("code_request")) === 1 && (await audited("code_wrong")) === 1 && (await audited("code_confirm")) === 1, `the account reads ${JSON.stringify(next)}`);
    expect((await ownerSeen()) === ann.id, "the owner changed on the code");
  });
  await check("the organization's address is held while the request waits: the database refuses a new address and a pending one on Auth's own table", async () => {
    // Asked of the table itself, in a transaction that is rolled back: Auth sends a change's emails before it writes
    // the row, so its answer to the apps' call cannot tell this rule from a mailer's refusal.
    for (const column of ["email_change", "email"]) {
      await rejects(sql(`begin; update auth.users set ${column} = ${lit(`st-own-${run}-moved@example.com`)} where id = ${lit(org.id)}; rollback;`), "change of owner is waiting");
    }
    const row = (await sql(`select email::text as email, coalesce(email_change, '') as pending from auth.users where id = ${lit(org.id)}`))[0];
    expect(row.email === ORG_EMAIL && row.pending === "", JSON.stringify(row));
  });
  // Through Auth, as the apps ask: it emails the new address, and the current one too where the project has both
  // confirm, before the database is asked. Run only where the sandbox's plan takes those emails at once.
  const HELD = "…and Auth's own answer to the account asking for a new address meanwhile";
  const bothConfirm = (await mgmt("GET", `/v1/projects/${REF}/config/auth`)).mailer_secure_email_change_enabled === true;
  const heldTurn = mail.ok ? await mailTurn(bothConfirm ? 2 : 1) : mail;
  if (!heldTurn.ok) skip(HELD, heldTurn.why);
  else await check(HELD, async () => {
    const asked = await org.c.auth.updateUser({ email: `st-own-${run}-moved@example.com` });
    expect(asked.error, "Auth took the change of address");
    console.log(`    Auth answered: ${String(asked.error.message).slice(0, 120)}`);
    const row = (await sql(`select email::text as email, coalesce(email_change, '') as pending from auth.users where id = ${lit(org.id)}`))[0];
    expect(row.email === ORG_EMAIL && row.pending === "", JSON.stringify(row));
  });
  await check("Bob accepts: he is the owner at once, on its page and its event; Ann is no longer among its people and changes nothing of it; its event, follower and editor stay", async () => {
    const before = (await sql(`select follower_count from public.organizations where id = ${lit(orgId)}`))[0].follower_count;
    const forBob = (await listHandoverInvitations(bob.c)).find((h) => h.id === orgId);
    expect(forBob?.step === "new_owner" && ownershipCardForNewOwner(ORG_NAME, forBob).action === "accept", JSON.stringify(forBob));
    const done = await acceptOwnershipTransfer(bob.c, orgId);
    expect(done.status === "completed" && done.owner_id === bob.id, JSON.stringify(done));
    const o = await getOrganizationWithOwner(cara.c, { id: orgId });
    expect(o.owner?.id === bob.id && o.verified === true && o.owner_status === "accepted" && o.follower_count === before && before >= 1, JSON.stringify({ owner: o.owner?.id, verified: o.verified, followers: o.follower_count }));
    expect(eventHost(await getEvent(cara.c, eventId)).runBy?.id === bob.id, "its event does not name the new owner");
    const members = await listOrganizationMembers(cara.c, orgId);
    expect(members.some((m) => m.user_id === bob.id && m.role === "owner") && members.some((m) => m.user_id === cara.id && m.role === "editor") && !members.some((m) => m.user_id === ann.id), JSON.stringify(members.map((m) => m.role)));
    const edit = await ann.c.from("organizations").update({ description: "Ann was here" }).eq("id", orgId).select("id");
    expect((edit.error || edit.data.length === 0) && (await val(`select description from public.organizations where id = ${lit(orgId)}`)) === "A rehearsal.", "the previous owner still edits it");
    await rejects(respondToOrganizationOwnership(ann.c, orgId, false), ".");
    expect((await waiting()) === 0, "a request still waits");
    expect((await told(ann, "completed")) === 1 && (await told(bob, "completed")) === 1 && (await audited("complete")) === 1, "its two people were not told, or it was not audited");
  });

  // --- The organization's account after the change ------------------------------------------------------------------------------------
  await check("the change closed the organization's account in the same moment: Auth refuses the password it had and its session's renewal, its sessions and its phone's token are gone, and the token a browser still holds reads and changes nothing of it", async () => {
    const row = (await sql(`select (select encrypted_password is null from auth.users where id = ${lit(org.id)}) as no_password, (select count(*)::int from auth.sessions where user_id = ${lit(org.id)}) as sessions,
      (select count(*)::int from public.device_push_tokens where user_id = ${lit(org.id)}) as phones, (select count(*)::int from public.notifications where user_id = ${lit(org.id)}) as notices,
      (select metadata ->> 'account_closed' from public.audit_log where target_id = ${lit(orgId)} and action = 'organization.transfer_complete' limit 1) as audited`))[0];
    expect(row.no_password === true && row.sessions === 0 && row.phones === 0 && row.audited === "true" && row.notices >= 1, JSON.stringify(row));
    const again = await createClient(URL_, ANON, opts).auth.signInWithPassword({ email: ORG_EMAIL, password: org.password });
    expect(again.error && !again.data?.session, "Auth took the password the account had");
    const token = (await org.c.auth.getSession()).data.session?.access_token;
    expect(token, "the account's session was not kept by this script");
    expect((await org.c.auth.refreshSession()).error, "the session it held was renewed");
    stale = holding(token);
    const state = await getOrganizationAccount(stale);
    expect(state.open === false && state.access?.shut === true && state.access.why === "owner_changed" && state.access.has_password === false && state.next_owner === null, JSON.stringify(await standing(stale)));
    // What it read a moment ago: its notices, another person's profile, the feed. Now nothing.
    for (const [table, filter] of [["notifications", (q) => q.eq("user_id", org.id)], ["profiles", (q) => q.eq("id", cara.id)], ["feed_posts", (q) => q], ["conversations", (q) => q], ["device_push_tokens", (q) => q]]) {
      const read = await filter(stale.from(table).select("id")).limit(3);
      expect(read.error || read.data.length === 0, `it still reads ${table}: ${read.data?.length} rows`);
    }
    // And changes nothing: its details, a new event, a new change of owner, its own deletion.
    const edit = await stale.from("organizations").update({ description: "The previous owner was here" }).eq("id", orgId).select("id");
    expect((edit.error || edit.data.length === 0) && (await val(`select description from public.organizations where id = ${lit(orgId)}`)) === "A rehearsal.", "the session it held still edits the organization");
    await rejects(createEvent(stale, eventFormSchema.parse({ title: `After the change ${run}`, startsAt: new Date(Date.now() + 2 * 864e5).toISOString(), category: "tech", allDay: "" })), ".");
    await rejects(setOrganizationAccountOwner(stale, annName), "closed until its owner approves");
    await rejects(rpc(stale, "delete_my_account"), ".");
    expect((await val(`select count(*)::int from auth.users where id = ${lit(org.id)}`)) === 1 && (await val(`select count(*)::int from public.events where organization_id = ${lit(orgId)}`)) === 1, "the account or an event changed");
    // Only the new owner is told the account waits; the previous owner approves nothing.
    const mine = await listOrganizationAccountsToOpen(bob.c);
    expect(mine.length === 1 && mine[0].id === orgId && mine[0].why === "owner_changed" && mine[0].has_password === false && mine[0].code_waiting === false, JSON.stringify(mine));
    expect((await listOrganizationAccountsToOpen(ann.c)).length === 0 && (await listOrganizationAccountsToOpen(cara.c)).length === 0, "someone else is told the account waits for them");
    await rejects(rpc(ann.c, "organization_account_approve", { p_org: orgId, p_code: "12345678" }), "not yours");
  });
  // Where the project emails a notice of every changed password, setting one sends an email: the sandbox's turn first.
  notices = (await mgmt("GET", `/v1/projects/${REF}/config/auth`)).mailer_notifications_password_changed_enabled === true;
  const passwordTurn = async (n) => (!notices ? { ok: true } : mail.ok ? mailTurn(n) : mail);
  const OPENS = "a new password alone opens nothing: set in a session from the mailbox's recovery link, Auth's change is recorded, that session and a password's are still closed, the code is given only for the password typed, and only the new owner's approval (the code, with their own password) opens the account, to a session that types it afterwards";
  const opensTurn = await passwordTurn(1);
  if (!opensTurn.ok) skip(OPENS, opensTurn.why);
  else await check(OPENS, async () => {
    const c = await byRecoveryLink();
    expect(JSON.stringify(await standing(c)) === JSON.stringify({ open: false, shut: true, why: "owner_changed", has_password: false }), `the link's session: ${JSON.stringify(await standing(c))}`);
    const password = newPassword();
    const set = await c.auth.updateUser({ password });
    if (set.error) throw new Error(`setting the password: ${set.error.message}`);
    const kept = (await sql(`select password_seen is not null and password_changed_at > now() - interval '1 minute' as seen, approved_password is null as unapproved from public.organization_account_access where account_id = ${lit(org.id)}`))[0];
    expect(kept?.seen === true && kept.unapproved === true, `Auth's change of the password was not recorded: ${JSON.stringify(kept)}`);
    expect(JSON.stringify(await standing(c)) === JSON.stringify({ open: false, shut: true, why: "owner_changed", has_password: true }), `after the password was set: ${JSON.stringify(await standing(c))}`);
    // The link's session never typed the password: no code for it.
    const untyped = await c.rpc("organization_account_code");
    expect(isPasswordNeededAgain(untyped.error), `the link's session was answered: ${JSON.stringify(untyped.data ? { status: untyped.data.status } : untyped.error?.message)}`);
    await sleep(2100);
    expect((await refusal(requestOrganizationAccountCode(c, `not-${password}`))).message === PASSWORD_AGAIN_REFUSED, "a wrong password was not refused by Auth");
    const shown = await requestOrganizationAccountCode(c, password);
    expect(shown.status === "code" && /^\d{8}$/.test(shown.code ?? "") && shown.minutes === 10, `the code: ${shown.status}`);
    expect((await requestOrganizationAccountCode(c, password)).status === "wait", "a second code at once");
    expect((await standing(c)).open === false, "a password's session opened the account before the owner approved");
    const waits = (await listOrganizationAccountsToOpen(bob.c))[0];
    expect(waits?.has_password === true && waits.code_waiting === true, JSON.stringify(waits));
    // Nobody but the owner approves, and not with a session that did not type their own password.
    for (const other of [ann, cara]) await rejects(rpc(other.c, "organization_account_approve", { p_org: orgId, p_code: shown.code }), "not yours");
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: bob.email });
    const bobByLink = createClient(URL_, ANON, opts);
    const linked = await bobByLink.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
    if (linked.error) throw new Error(`the owner's one-time sign-in: ${linked.error.message}`);
    expect(isPasswordNeededAgain((await bobByLink.rpc("organization_account_approve", { p_org: orgId, p_code: shown.code })).error), "the owner's one-time-link session approved");
    const miss = await approveOrganizationAccountPassword(bob.c, orgId, String((Number(shown.code) + 1) % 1e8).padStart(8, "0"), bob.password);
    expect(miss.status === "wrong" && miss.left === 4, JSON.stringify(miss));
    const approved = await approveOrganizationAccountPassword(bob.c, orgId, shown.code, bob.password);
    expect(approved.status === "approved", JSON.stringify(approved));
    // The session that showed the code is from before the approval: the password once more.
    expect(JSON.stringify(await standing(c)) === JSON.stringify({ open: false, shut: true, why: "sign_in", has_password: true }), `after the approval: ${JSON.stringify(await standing(c))}`);
    await sleep(1100);
    await confirmPasswordAgain(c, password);
    expect(JSON.stringify(await standing(c)) === JSON.stringify({ open: true, shut: false, why: "sign_in", has_password: true }), `after typing the approved password: ${JSON.stringify(await standing(c))}`);
    expect((await listOrganizationAccountsToOpen(bob.c)).length === 0 && (await standing(stale)).open === false, "the account still waits for its owner, or the session from before the change opened");
    org.c = c;
    org.password = password;
    const mine = await org.c.from("notifications").select("id").eq("user_id", org.id).limit(3);
    expect(!mine.error && mine.data.length >= 1 && (await getEvent(org.c, eventId))?.id === eventId, "the opened account does not read its own notices or event");
    expect((await accountAudited("code")) >= 1 && (await accountAudited("code_wrong")) === 1 && (await accountAudited("open")) === 1, "the code, the wrong code or the approval is not in the audit log");
  });
  const AGAIN = "the mailbox alone never opens it again: a recovery link's session is closed, a password it sets closes the account for every session until the owner approves one, the organization stays as it was for everyone else meanwhile, and the owner opens it with a password of his own";
  const againTurn = org.c && stale && (await standing(org.c).catch(() => ({}))).open === true ? await passwordTurn(2) : { ok: false, why: "the account was not opened before it" };
  if (!againTurn.ok) {
    skip(AGAIN, againTurn.why);
    // What follows needs the account open: opened here when the step above could not run for the mail's sake alone.
    if (notices && (await passwordTurn(1)).ok) await reopenAccount(bob);
  } else await check(AGAIN, async () => {
    const good = org.c;
    const c = await byRecoveryLink();
    expect(JSON.stringify(await standing(c)) === JSON.stringify({ open: false, shut: true, why: "sign_in", has_password: true }), `the link's session: ${JSON.stringify(await standing(c))}`);
    await rejects(setOrganizationAccountOwner(c, annName), "closed until its owner approves");
    const set = await c.auth.updateUser({ password: newPassword() });
    if (set.error) throw new Error(`setting a password from the link: ${set.error.message}`);
    expect(JSON.stringify(await standing(good)) === JSON.stringify({ open: false, shut: true, why: "password_changed", has_password: true }), `the account's own session after the reset: ${JSON.stringify(await standing(good))}`);
    expect((await listOrganizationAccountsToOpen(bob.c))[0]?.why === "password_changed", "the owner is not told the password changed");
    await rejects(setOrganizationAccountOwner(good, annName), "closed until its owner approves");
    const o = await getOrganizationWithOwner(cara.c, { id: orgId });
    expect(o?.owner?.id === bob.id && o.verified === true && (await getEvent(cara.c, eventId))?.id === eventId, "the organization changed for a student while its account was closed");
    await reopenAccount(bob);
    expect((await standing(good)).open === false && (await standing(c)).open === false && (await standing(stale)).open === false, "a session from before the owner's approval opened");
  });

  // --- The limits around it ----------------------------------------------------------------------------------------------------------
  await check("one request an hour: a second is refused until the hour has passed", async () => {
    await rejects(setOrganizationAccountOwner(org.c, annName), "less than an hour ago");
    expect((await waiting()) === 0, "a refused request waits");
  });
  await check("the owner asks from his own account: it takes his password and is his approval, and the person asked cancels it", async () => {
    await hourPassed();
    await confirmPasswordAgain(bob.c, bob.password);
    const started = await startOwnershipTransfer(bob.c, orgId, annName);
    expect(started.status === "started" && started.step === "code", JSON.stringify(started));
    const next = (await getOrganizationAccount(org.c)).next_owner;
    expect(next?.id === ann.id && next.step === "code" && next.started_as === "owner" && next.approved_as === "owner", JSON.stringify(next));
    await rejects(startOwnershipTransfer(cara.c, orgId, annName), "not yours");
    const cancelled = await cancelOwnershipTransfer(ann.c, orgId);
    expect(cancelled.status === "cancelled" && cancelled.by === "new_owner" && (await waiting()) === 0 && (await ownerSeen()) === bob.id, JSON.stringify(cancelled));
    expect((await told(bob, "cancelled")) === 1, "the owner was not told");
  });
  await check("the owner in place cancels a request, and so does the organization account; nobody else does", async () => {
    await hourPassed();
    await setOrganizationAccountOwner(org.c, annName);
    await rejects(cancelOwnershipTransfer(cara.c, orgId), "not available");
    const byOwner = await cancelOwnershipTransfer(bob.c, orgId);
    expect(byOwner.status === "cancelled" && byOwner.by === "owner" && (await waiting()) === 0, JSON.stringify(byOwner));
    await hourPassed();
    await setOrganizationAccountOwner(org.c, annName);
    await withdrawOrganizationHandover(org.c);
    expect((await waiting()) === 0 && (await listHandoverInvitations(ann.c)).length === 0 && (await ownerSeen()) === bob.id, "still asked after the account cancelled");
    expect((await audited("cancel")) === 3, `cancellations audited: ${await audited("cancel")}`);
  });
  await check("a request runs out after 48 hours: the next step finds it gone, the sweep ends one nobody touches, and both people are told", async () => {
    await hourPassed();
    await setOrganizationAccountOwner(org.c, annName);
    await sql(`update public.organization_handovers set expires_at = now() - interval '1 minute' where organization_id = ${lit(orgId)}`);
    const late = await approveAs(bob);
    expect(late.status === "expired" && (await waiting()) === 0 && (await ownerSeen()) === bob.id, JSON.stringify(late));
    await hourPassed();
    await setOrganizationAccountOwner(org.c, annName);
    await sql(`update public.organization_handovers set expires_at = now() - interval '1 minute' where organization_id = ${lit(orgId)}`);
    expect((await listHandoverInvitations(ann.c)).length === 0, "a request that ran out is still shown");
    const swept = await val("select public.organization_transfers_sweep()");
    expect(swept >= 1 && (await waiting()) === 0, `the sweep ended ${swept}`);
    // A notice about this organization replaces the one before it, so each person holds the latest alone.
    expect((await audited("expire")) === 2 && (await told(ann, "expired")) === 1 && (await told(bob, "expired")) === 1, "not audited twice, or its people were not told");
  });
  await check("a new owner who is no longer verified when they accept: refused, the request ends, and the owner stays", async () => {
    await hourPassed();
    await setOrganizationAccountOwner(org.c, annName);
    expect((await approveAs(bob)).status === "approved", "the owner could not approve");
    const confirmed = await confirmOwnershipTransferCode(org.c, await codeByHand());
    expect(confirmed.status === "confirmed", JSON.stringify(confirmed));
    const confirmedAt = await val(`select email_confirmed_at from auth.users where id = ${lit(ann.id)}`);
    await sql(`update auth.users set email_confirmed_at = null where id = ${lit(ann.id)}`);
    let answer;
    try { answer = await acceptOwnershipTransfer(ann.c, orgId); } finally { await sql(`update auth.users set email_confirmed_at = ${lit(confirmedAt)} where id = ${lit(ann.id)}`); }
    expect(answer.status === "not_eligible" && (await waiting()) === 0 && (await ownerSeen()) === bob.id, JSON.stringify(answer));
    expect((await audited("accept_refused")) === 1 && (await audited("void")) === 1 && (await told(bob, "voided")) === 1, "not audited, or the owner was not told");
  });

  // --- An owner who cannot approve ---------------------------------------------------------------------------------------------------
  await check("the owner's account is deleted: the organization stays open and asks; staff approve in the owner's place only with a written reason, the code and the acceptance still follow, and the reason is in the audit log", async () => {
    const gone = await admin.auth.admin.deleteUser(bob.id);
    if (gone.error) throw new Error(`deleting the owner: ${gone.error.message}`);
    accounts.splice(accounts.indexOf(bob.id), 1);
    await sleep(1500);
    const state = await getOrganizationAccount(org.c);
    expect(state.open === true && state.owner === null, JSON.stringify({ open: state.open, owner: state.owner?.id ?? null }));
    await hourPassed();
    await setOrganizationAccountOwner(org.c, annName);
    const next = (await getOrganizationAccount(org.c)).next_owner;
    expect(next?.id === ann.id && next.step === "owner" && next.owner_unable === "deleted", JSON.stringify(next));
    const listed = (await rpc(staff.c, "events_console_organizations", { p_filter: { handover: true } })).find((x) => x.id === orgId);
    expect(listed?.handover_step === "owner" && listed.handover_owner_unable === "deleted" && ownershipStaffLine(listed)?.mayApprove === true, JSON.stringify(listed && { step: listed.handover_step, unable: listed.handover_owner_unable }));
    await rejects(rpc(staff.c, "events_console_handover", { p_org: orgId, p_approve: true }), "reason");
    await rejects(rpc(staff.c, "events_console_handover", { p_org: orgId, p_approve: true, p_note: "too short" }), "reason");
    await rejects(rpc(ann.c, "events_console_handover", { p_org: orgId, p_approve: true, p_note: `Rehearsal ${run}: not staff` }), ".");
    const reason = `Rehearsal ${run}: the owner's account is deleted and the club's adviser confirmed Ann runs it.`;
    const approved = await rpc(staff.c, "events_console_handover", { p_org: orgId, p_approve: true, p_note: reason });
    expect(approved.status === "approved" && approved.cause === "deleted", JSON.stringify(approved));
    const early = await acceptOwnershipTransfer(ann.c, orgId);
    expect(early.status === "not_ready" && early.step === "code", `staff's approval skipped the code: ${JSON.stringify(early)}`);
    const confirmed = await confirmOwnershipTransferCode(org.c, await codeByHand());
    expect(confirmed.status === "confirmed", JSON.stringify(confirmed));
    const done = await acceptOwnershipTransfer(ann.c, orgId);
    expect(done.status === "completed" && (await ownerSeen()) === ann.id, JSON.stringify(done));
    // Closed again by this change, for the session that confirmed the code a moment ago too.
    expect(JSON.stringify(await standing(holding((await org.c.auth.getSession()).data.session.access_token))) === JSON.stringify({ open: false, shut: true, why: "owner_changed", has_password: false }), "the account stayed open after staff's approval led to a change of owner");
    const log = (await sql(`select actor_id, actor_role, reason, metadata ->> 'cause' as cause from public.audit_log where target_id = ${lit(orgId)} and action = 'organization.transfer_staff_approve'`))[0];
    expect(log?.actor_id === staff.id && log.reason === reason && log.cause === "deleted", JSON.stringify(log));
    expect(eventHost(await getEvent(cara.c, eventId)).runBy?.id === ann.id, "its event does not name the new owner");
  });
  await check("every step is in the audit log, and the Master Admin Portal's feed shows them to a staff admin", async () => {
    const actions = (await sql(`select distinct action from public.audit_log where target_id = ${lit(orgId)} and action like 'organization.transfer_%'`)).map((r) => r.action.replace("organization.transfer_", ""));
    const owed = ["request", "owner_approve", "staff_approve", "code_request", "code_confirm", "accept_refused", "complete", "cancel", "expire", "void", ...(proven ? ["code_wrong"] : [])];
    expect(owed.every((a) => actions.includes(a)), `missing: ${owed.filter((a) => !actions.includes(a)).join(", ")}`);
    const feed = await rpc(staff.c, "console_audit_feed", { p_filters: { action: "organization.", targetType: "organization", targetId: orgId }, p_limit: 100 });
    const shown = (feed.items ?? []).filter((i) => String(i.action).startsWith("organization.transfer_"));
    expect(shown.length >= owed.length && shown.some((i) => i.action === "organization.transfer_staff_approve"), `the feed shows ${shown.length} of this organization's steps`);
    await rejects(rpc(ann.c, "console_audit_feed", { p_filters: {}, p_limit: 5 }), ".");
  });

  // --- The rollback ------------------------------------------------------------------------------------------------------------------
  await check("the rollback leaves the public schema as it was, object by object, with a request waiting when it runs, and takes its triggers off Auth's table and its policy off Storage's; the organization and its owner stay", async () => {
    // The last change of owner closed the account: its owner opens it first (where a changed password is emailed, in the sandbox's turn).
    const turn = !notices ? { ok: true } : mail.ok ? await mailTurn(1) : mail;
    if (!turn.ok) throw new Error(`the account could not be opened before the rollback: ${turn.why}`);
    await reopenAccount(ann);
    await hourPassed();
    await setOrganizationAccountOwner(org.c, caraName);
    await rollBack();
    const changed = diffCatalogs(original, await catalog(sql));
    expect(changed.length === 0, changed.slice(0, 8).join("; "));
    const left = await val("select (select count(*) from pg_trigger where not tgisinternal and tgrelid = 'auth.users'::regclass and tgname in ('organization_password_changed', 'organization_account_keep'))::int + (select count(*) from pg_policies where schemaname = 'storage' and policyname = 'objects_organization_shut_delete')::int");
    expect(left === 0, `${left} of its triggers and policies outside public are left`);
    expect(!(await applied(MIGRATION)) && (await waiting()) === 0, "still recorded, or a request of the new kind was left");
    if (await val("select to_regclass('cron.job') is not null")) expect((await val("select count(*)::int from cron.job where jobname = 'organization-transfers-sweep'")) === 0, "the sweep's job is still scheduled");
    expect((await ownerSeen()) === ann.id && (await getOrganizationAccount(org.c)).open === true, "the organization lost its owner or closed");
  });
  await check("89 applies again", async () => {
    await apply();
    expect((await applied(MIGRATION)) && (await val("select to_regprocedure('public.organization_transfer_accept(uuid)') is not null")) === true, "not applied");
    const next = (await getOrganizationAccount(org.c)).next_owner;
    expect(next === null, `a request waits after applying again: ${JSON.stringify(next)}`);
  });
} finally {
  // --- Cleanup -----------------------------------------------------------------------------------------------------------------
  await check("everything made is deleted, and every table's row count is as at the start", async () => {
    const ours = accounts.map(lit).join(", ") || "null";
    const all = everyone.map(lit).join(", ") || "null";
    if (eventId) await sql(`delete from public.events where id = ${lit(eventId)}`);
    if (orgId) await sql(`delete from public.organizations where id = ${lit(orgId)}`);
    await sql(`delete from public.staff where user_id in (${ours})`);
    if (await val("select to_regclass('public.audit_request_context') is not null")) await sql(`delete from public.audit_request_context where actor_id in (${all})`);
    // The audit logs are append-only: this run's rows stay, and are counted so the comparison allows for them.
    const kept = {};
    for (const log of ["staff_audit_log", "audit_log"]) {
      if (await val(`select to_regclass('public.${log}') is not null`)) kept[log] = await val(`select count(*)::int from public.${log} where actor_id in (${all}) or target_id in (${all}) or target_id in (${[orgId, eventId].filter(Boolean).map(lit).join(", ") || "null"})`);
    }
    for (const id of accounts) await admin.auth.admin.deleteUser(id);
    await sleep(2000);
    const after = await counts();
    const expected = { ...baseline };
    for (const [log, n] of Object.entries(kept)) expected[log] = baseline[log] + n;
    // Staging's own: the media queue and the day's activity counts pg_cron adds grow by themselves; _migrations holds
    // 89's row while it is applied.
    const growsAlone = ["media_jobs", "platform_activity_daily", "_migrations"];
    // A table 89 made (the accounts' record) is not in the start's counts: it must be empty once the accounts are gone.
    const drift = Object.entries(after).filter(([t, n]) => !growsAlone.includes(t) && n !== (expected[t] ?? 0)).map(([t, n]) => `${t}: ${expected[t] ?? 0} → ${n}`);
    console.log(`    ${Object.values(kept).reduce((a, b) => a + b, 0)} log rows of this run stay (append-only)`);
    expect(drift.length === 0, drift.join(", "));
  });
}
if (RESTORE) {
  await check("89 rolled back: staging's schema is as it started", async () => {
    await rollBack();
    const changed = diffCatalogs(original, await catalog(sql));
    expect(changed.length === 0, changed.slice(0, 8).join("; "));
  });
}
console.log(`  89 is ${(await applied(MIGRATION)) ? "applied on" : "not on"} staging now`);
console.log(`${failures ? "✗" : "✓"} a change of an organization's owner on staging: ${passes} passed, ${failures} failed${skips ? `, ${skips} skipped and not run` : ""}`);
process.exit(failures ? 1 : 0);
