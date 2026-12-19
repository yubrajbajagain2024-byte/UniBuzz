// Migration 89 (a secure transfer of an organization's ownership) against PGlite, twice: in this repo's order and in
// production's. A verified organization changes its owner only after three confirmations, in order: the owner in
// place approves from their own account with their password typed again; the organization account confirms a code
// sent to the address it is registered with; the person asked accepts, being a verified student or staff member at
// that moment. It starts from the organization account or from its owner's own account, one request at a time and
// one an hour, ends by itself after 48 hours, and any of its three people cancels it. Staff approve the first step
// only for an owner who cannot (the account deleted, deactivated or no longer verified), with a reason. The change is
// one transaction: the owner before loses the organization at once and nothing else of it moves. Every step is in
// the audit log the Master Admin Portal reads. A hand-over waiting under migration 82's rules ends when 89 runs. The
// rollback restores 88 exactly, and the migration applies again.
//
// The organization's account changes hands with it: in the same transaction its password is removed, its sessions,
// second factors and push registrations end, and it stays closed until the new owner approves a newly set password
// from their own account. The owner before gets in with neither the password they knew, a session left signed in,
// nor a reset through the organization's mailbox; a closed session reads and changes nothing of the organization.
//
// What this cannot show: Supabase Auth itself. The password typed again is stood in by the session claim Auth writes
// (`amr`), and the emailed code by Auth's own record of it on auth.users, written here the way Auth's source computes
// it (authSends() below). Auth's password hash, its sessions and its write of a new password are stood in the same way
// (authSetsPassword(), auth.sessions). All of it needs a rehearsal against a real project before this goes live.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boot, read, ok, fail, expectOk, expectError, done } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const NAME = "20261223000000_organization_ownership_transfer.sql";
const MIGRATION = `migrations/${NAME}`;
const ROLLBACK = "rollbacks/20261223000000_organization_ownership_transfer.down.sql";
const BEFORE = fs.readdirSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations")).filter((f) => f.endsWith(".sql") && f < NAME).sort().at(-1);
const check = (cond, message) => { if (!cond) throw new Error(message); };
const MFA = { aal: "aal2" };
const seconds = () => Math.floor(Date.now() / 1000);
/** A session that signed in with its password just now, as Supabase Auth says it in the token. */
const PASSWORD = () => ({ amr: [{ method: "password", timestamp: seconds() }] });
const CODE = "20261223";

for (const live of [false, true]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const t = (name) => tag + name;
  const { db, mk, as, asAnon } = await boot({ upTo: BEFORE, live });
  const one = async (p) => (await p).rows[0];
  const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
  const asVal = (uid, q, params = [], claims = {}) => as(uid, () => val(q, params), claims);
  const refusal = async (fn) => { try { await fn(); return ""; } catch (e) { return e.message; } };
  const expectTs = async (name, fn, code) => {
    try { await fn(); fail(name, "no error"); } catch (e) { if (e.message.includes(`ts:${code}:`)) ok(name); else fail(name, e.message); }
  };
  // Supabase Auth's own columns, which the harness's auth.users lacks: the address asked for until it is confirmed,
  // and the hash and time of the last reauthentication code it sent.
  await db.exec(`alter table auth.users add column if not exists email_change text default '', add column if not exists email_change_sent_at timestamptz,
    add column if not exists reauthentication_token text default '', add column if not exists reauthentication_sent_at timestamptz,
    add column if not exists encrypted_password text`);
  // Auth's sessions: a row a device signed in (their refresh tokens hang on them in a real project).
  await db.exec("create table if not exists auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz not null default now())");

  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  const signup = async (email, meta, confirmed = true) =>
    (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3) returning id", [email, JSON.stringify(meta), confirmed ? new Date() : null])).rows[0].id;
  const ANN = await mk("ann@txstate.edu", "Ann Owner");
  const BOB = await mk("bob@txstate.edu", "Bob Student");
  const CAT = await mk("cat@txstate.edu", "Cat Student");
  const DAN = await mk("dan@txstate.edu", "Dan Student");
  const EVE = await mk("eve@txstate.edu", "Eve Student");
  const FAY = await mk("fay@txstate.edu", "Fay Leaving");
  const ADMIN = await mk("ada@txstate.edu", "Ada Admin");
  const CAM = await mk("cam@txstate.edu", "Cam Campus");
  const FAR = await mk("far@txstate.edu", "Far Campus");
  const ELSEWHERE = await val("select id from public.universities where id <> $1 order by name limit 1", [TX]);
  if (live) {
    const ROOT = await mk("root@txstate.edu", "Rory Root");
    await db.query("select public.admin_bootstrap_owner('root@txstate.edu')");
    await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'admin', $2), ($3, 'campus_admin', $2), ($4, 'campus_admin', $2)", [ADMIN, ROOT, CAM, FAR]);
  } else {
    await db.query("insert into public.staff_members (user_id, role) values ($1, 'admin'), ($2, 'campus_admin'), ($3, 'campus_admin')", [ADMIN, CAM, FAR]);
  }
  await db.query("insert into public.staff_campuses (user_id, university_id) values ($1, $2), ($3, $4)", [CAM, TX, FAR, ELSEWHERE]);
  for (const u of [ADMIN, CAM, FAR]) await as(u, () => val("select 1"), MFA);
  const names = {};
  for (const [k, id] of Object.entries({ ANN, BOB, CAT, DAN, EVE, FAY, ADMIN })) names[k] = await val("select username from public.profiles where id = $1", [id]);

  const orgMeta = (orgName, ownerName) => ({ full_name: orgName, account_type: "organization", organization_name: orgName, organization_kind: "club", organization_owner: "@" + ownerName, organization_university_id: TX });
  /** An organization from its sign-up to an open account: the owner it named accepted and staff verified it. */
  const openOrg = async (email, orgName, ownerId, ownerName) => {
    const account = await signup(email, orgMeta(orgName, ownerName));
    const id = await val("select id from public.organizations where account_id = $1", [account]);
    await asVal(account, "select public.organization_account_open()");
    await asVal(ownerId, "select public.organization_owner_respond($1, true)", [id]);
    await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [id], MFA);
    check((await val("select public.organization_account_closed($1)", [account])) === false, `${orgName} did not open`);
    return { account, id, name: orgName };
  };

  const row = (o) => one(db.query("select * from public.organization_handovers where organization_id = $1", [o.id]));
  const ownerOf = (o) => val("select owner_id from public.organizations where id = $1", [o.id]);
  const standing = (o) => one(db.query("select owner_id, owner_status, verified, status from public.organizations where id = $1", [o.id]));
  const told = (who, event, o) => val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = $2 and data ->> 'organizationId' = $3", [who, "organization_transfer_" + event, o.id]);
  const audited = (o, action) => val("select count(*)::int from public.audit_log where target_type = 'organization' and target_id = $1 and action = $2", [o.id, "organization.transfer_" + action]);
  const lastAudit = (o, action) => one(db.query("select actor_id, actor_role, reason, metadata from public.audit_log where target_id = $1 and action = $2 order by seq desc limit 1", [o.id, "organization.transfer_" + action]));
  const hourPassed = (o) => db.query("update public.organization_handover_asks set asked_at = now() - interval '2 hours' where organization_id = $1", [o.id]);
  const ask = (o, whom) => asVal(o.account, "select public.organization_account_set_owner($1)", [whom], PASSWORD());
  const start = (who, o, whom, claims = {}) => asVal(who, "select public.organization_transfer_start($1, $2)", [o.id, whom], claims);
  const approve = (who, o, claims = {}) => asVal(who, "select public.organization_transfer_approve($1)", [o.id], claims);
  const codeRequest = (o) => asVal(o.account, "select public.organization_transfer_code_request()", [], PASSWORD());
  const codeConfirm = (o, code) => asVal(o.account, "select public.organization_transfer_code_confirm($1)", [code], PASSWORD());
  const accept = (who, o) => asVal(who, "select public.organization_transfer_accept($1)", [o.id]);
  const cancel = (who, o) => asVal(who, "select public.organization_transfer_cancel($1)", [o.id], PASSWORD());
  const staff = (who, o, yes, note = null, claims = MFA) => asVal(who, "select public.events_console_handover($1, $2, $3)", [o.id, yes, note], claims);
  const mine = (who) => asVal(who, "select public.organization_handovers_mine()");
  const account = (o, claims = PASSWORD()) => asVal(o.account, "select public.organization_account_open()", [], claims);
  /** What Supabase Auth does when someone sets the account's password: it keeps a new hash. */
  const authSetsPassword = (o, hash) => db.query("update auth.users set encrypted_password = $2 where id = $1", [o.account, hash]);
  /** A moment passes after the password was set (Auth's clock counts sign-ins in whole seconds). */
  const aMomentLater = (o) => db.query("update public.organization_account_access set password_changed_at = password_changed_at - interval '2 seconds', pending_asked_at = pending_asked_at - interval '21 seconds' where account_id = $1", [o.account]);
  const access = (o) => one(db.query("select * from public.organization_account_access where account_id = $1", [o.account]));
  const accountCode = (o, claims = PASSWORD()) => asVal(o.account, "select public.organization_account_code()", [], claims);
  const approvePassword = (who, o, code, claims = PASSWORD()) => asVal(who, "select public.organization_account_approve($1, $2)", [o.id, code], claims);
  const toOpen = (who) => asVal(who, "select public.organization_accounts_to_open()");
  let passwords = 0;
  /** The new owner opens the account a change of owner closed: a new password, its code, their approval. */
  const reopen = async (o, owner) => {
    await authSetsPassword(o, `hash-of-a-new-password-${++passwords}`);
    await aMomentLater(o);
    const shown = await accountCode(o);
    check(shown.status === "code", "no code to reopen with: " + JSON.stringify(shown));
    const r = await approvePassword(owner, o, shown.code);
    check(r.status === "approved" && (await asVal(o.account, "select public.student_side_ok()", [], PASSWORD())) === true, "not reopened: " + JSON.stringify(r));
  };
  const staffRow = async (o, filter = {}) => (await asVal(ADMIN, "select public.events_console_organizations($1::jsonb)", [JSON.stringify(filter)], MFA)).find((x) => x.id === o.id);
  /** What Supabase Auth does when the account asks it for a reauthentication code: it keeps the code's hash and when it sent it. */
  const authSends = (o, code, ago = "0 seconds") =>
    db.query(`update auth.users set reauthentication_token = encode(sha224(convert_to(email || $2::text, 'UTF8')), 'hex'), reauthentication_sent_at = now() - interval '${ago}' where id = $1`, [o.account, code]);
  /** A request taken to its last step: asked by the account, approved by its owner, the code confirmed. */
  const toLastStep = async (o, ownerId, whom) => {
    await hourPassed(o);
    await ask(o, whom);
    await approve(ownerId, o, PASSWORD());
    await codeRequest(o);
    await authSends(o, CODE);
    const r = await codeConfirm(o, CODE);
    check(r.status === "confirmed" && r.step === "new_owner", "not at the last step: " + JSON.stringify(r));
  };
  const sanction = (who) => val("insert into public.user_sanctions (user_id, kind, scope) values ($1, 'suspension', 'all') returning id", [who]);
  const lift = (id) => db.query("update public.user_sanctions set lifted_at = now() where id = $1", [id]);
  const confirmed = (who, yes) => db.query("update auth.users set email_confirmed_at = $2 where id = $1", [who, yes ? new Date() : null]);

  // --- The migration --------------------------------------------------------------------------------------------------
  // An organization whose hand-over waits under migration 82's rules when 89 runs: the person asked has accepted.
  const OLD = await openOrg("old.club@gmail.com", "Old Club", ANN, names.ANN);
  await ask(OLD, names.BOB);
  await asVal(BOB, "select public.organization_handover_respond($1, true)", [OLD.id]);
  await expectOk(t(`the migration applies after ${BEFORE} and re-runs cleanly; a hand-over waiting under the old rules ends, told and recorded`), async () => {
    check((await val("select accepted_at is not null from public.organization_handovers where organization_id = $1", [OLD.id])) === true, "nothing was waiting");
    await db.exec(read(MIGRATION));
    await db.exec(read(MIGRATION));
    check((await val("select count(*)::int from public.organization_handovers")) === 0, "it still waits");
    check((await ownerOf(OLD)) === ANN, "the owner changed");
    for (const who of [ANN, BOB, OLD.account]) check((await told(who, "voided", OLD)) === 1, "someone was not told");
    const a = await lastAudit(OLD, "void");
    check(a && a.actor_role === "system" && a.actor_id === null && a.metadata.by === "rules_changed" && a.metadata.asked === BOB && a.metadata.owner === ANN, JSON.stringify(a));
    check((await val("select count(*)::int from pg_proc where proname = 'organization_handover_settle'")) === 0, "82's settle is still there");
  });

  const ROBO = await openOrg("robotics@txstate.edu", "Robotics Club", ANN, names.ANN);
  // What the organization has, and must keep: a post, an event, a follower, another of its people.
  const POST = (await as(ROBO.account, () => one(db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Robot night is on Thursday') returning id", [ROBO.account])))).id;
  const EVENT = (await as(ROBO.account, () => one(db.query("insert into public.events (title, starts_at, source, organization_id, university_id) values ('Robot night', now() + interval '3 days', 'organization', $1, $2) returning id", [ROBO.id, TX])))).id;
  await as(EVE, () => db.query("insert into public.organization_follows (organization_id, user_id) values ($1, $2)", [ROBO.id, EVE]));
  await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'editor')", [ROBO.id, DAN]);
  const kept = () => one(db.query(`select (select count(*)::int from public.feed_posts where author_id = $2) as posts, (select count(*)::int from public.events where organization_id = $1 and status = 'scheduled') as events,
    (select count(*)::int from public.organization_follows where organization_id = $1) as follows, (select follower_count from public.organizations where id = $1) as followers,
    (select count(*)::int from public.organization_members where organization_id = $1 and role = 'editor') as editors, (select name from public.organizations where id = $1) as name`, [ROBO.id, ROBO.account]));
  const before = await kept();
  const editsEvent = async (who) => (await as(who, () => db.query("update public.events set description = 'Bring a laptop.' where id = $1 returning id", [EVENT]))).rows.length === 1;

  await expectOk(t("nothing of it is reachable signed out, and its helpers and its record are closed to the apps"), async () => {
    for (const q of ["select public.organization_transfer_start(gen_random_uuid(), 'x')", "select public.organization_transfer_approve(gen_random_uuid())", "select public.organization_transfer_code_request()",
      "select public.organization_transfer_code_confirm('1')", "select public.organization_transfer_accept(gen_random_uuid())", "select public.organization_transfer_cancel(gen_random_uuid())",
      "select public.organization_handovers_mine()", "select public.events_console_handover(gen_random_uuid(), true, 'x')",
      "select public.organization_account_code()", "select public.organization_account_approve(gen_random_uuid(), '1')", "select public.organization_accounts_to_open()",
      "select public.organization_session_shut()"]) {
      const said = await refusal(() => asAnon(() => db.query(q)));
      check(/permission denied/.test(said), `signed out: ${q}: ${said || "answered"}`);
    }
    for (const who of [BOB, ROBO.account, ADMIN]) {
      for (const q of [`select public.organization_transfer_begin('${ROBO.id}', '${names.BOB}', 'owner')`, `select public.organization_transfer_end('${ROBO.id}', 'cancelled')`, `select public.organization_transfer_check('${ROBO.id}')`,
        "select public.organization_transfers_sweep()", "select public.organization_recent_password()", `select public.organization_owner_cannot_approve('${ROBO.id}')`, `select public.organization_person_deactivated('${ANN}')`,
        `select public.organization_transfer_may_own('${BOB}')`, `select public.organization_transfer_audit('${ROBO.id}', 'complete', null, 'system')`, `select public.organization_transfer_tell('${ROBO.id}', 'completed')`,
        "select public.organization_transfer_step(h) from public.organization_handovers h", "select count(*) from public.organization_handovers", "select count(*) from public.organization_handover_asks",
        `select public.organization_account_shut('${ROBO.account}', '${ROBO.id}')`, `select public.organization_password_print('${ROBO.account}')`, `select public.organization_account_unapproved('${ROBO.account}')`,
        "select public.organization_password_typed_since(now())", "select count(*) from public.organization_account_access"]) {
        const said = await refusal(() => as(who, () => db.query(q)));
        check(/permission denied/.test(said), `${q}: ${said || "answered"}`);
      }
    }
  });

  // --- The three confirmations, in order ------------------------------------------------------------------------------
  await expectOk(t("the organization account asks: nothing changes, both owners are told, and the request ends in 48 hours"), async () => {
    const r = await ask(ROBO, "@" + names.BOB);
    check(r.owner_id === ANN && r.next_owner_id === BOB && r.step === "owner", JSON.stringify(r));
    const h = await row(ROBO);
    check(h.user_id === BOB && h.started_as === "account" && h.started_by === ROBO.account && h.owner_was === ANN && h.released_at === null && h.code_verified_at === null, JSON.stringify(h));
    const hours = await val("select extract(epoch from (expires_at - invited_at)) / 3600 from public.organization_handovers where organization_id = $1", [ROBO.id]);
    check(Number(hours) === 48, `it ends after ${hours} hours`);
    check((await ownerOf(ROBO)) === ANN && (await asVal(ROBO.account, "select public.student_side_ok()")) === true, "the owner changed, or the account closed");
    check((await told(ANN, "requested", ROBO)) === 1 && (await told(BOB, "requested", ROBO)) === 1, "one of the two owners was not told");
    const a = await lastAudit(ROBO, "request");
    check(a && a.actor_id === ROBO.account && a.actor_role === "organization_account" && a.metadata.asked === BOB && a.metadata.owner === ANN && a.metadata.started_as === "account", JSON.stringify(a));
    const state = (await account(ROBO)).next_owner;
    check(state.id === BOB && state.step === "owner" && state.released === false && state.accepted === false && state.owner_unable === null && state.codes_left === 4 && state.tries_left === 5, JSON.stringify(state));
    const [forAnn] = await mine(ANN);
    const [forBob] = await mine(BOB);
    check(forAnn.side === "current" && forAnn.step === "owner" && forAnn.can_act === true && forBob.side === "incoming" && forBob.step === "owner" && forBob.can_act === true, JSON.stringify({ forAnn, forBob }));
    check((await mine(CAT)).length === 0, "a stranger sees it");
    const s = await staffRow(ROBO, { handover: true });
    check(s && s.next_owner_username === names.BOB && s.handover_step === "owner" && s.handover_started_as === "account" && s.handover_owner_unable === null, JSON.stringify(s));
  });
  await expectOk(t("the order holds: the new owner cannot accept, and no code is taken, before the owner approved"), async () => {
    const early = await accept(BOB, ROBO);
    check(early.status === "not_ready" && early.step === "owner", JSON.stringify(early));
    const asked = await codeRequest(ROBO);
    check(asked.status === "not_ready" && asked.step === "owner", JSON.stringify(asked));
    await authSends(ROBO, CODE);
    const typed = await codeConfirm(ROBO, CODE);
    check(typed.status === "not_ready" && (await row(ROBO)).code_verified_at === null && (await row(ROBO)).code_attempts === 0, JSON.stringify(typed));
    check((await ownerOf(ROBO)) === ANN, "the owner changed");
  });
  await expectOk(t("the owner's approval needs their password typed again: an old sign-in, a code sign-in and no record of one are all refused"), async () => {
    const old = { amr: [{ method: "password", timestamp: seconds() - 11 * 60 }] };
    const byCode = { amr: [{ method: "otp", timestamp: seconds() }] };
    const tomorrow = { amr: [{ method: "password", timestamp: seconds() + 86400 }] };
    for (const claims of [{}, old, byCode, tomorrow, { amr: "password" }, { amr: [{ method: "password", timestamp: "soon" }] }]) {
      const said = await refusal(() => approve(ANN, ROBO, claims));
      check(said.includes("Enter your password again") && (await row(ROBO)).released_at === null, `${JSON.stringify(claims)}: ${said || "approved"}`);
    }
    for (const who of [BOB, CAT, ROBO.account, ADMIN]) {
      const said = await refusal(() => approve(who, ROBO, PASSWORD()));
      check(said.includes("not available") && (await row(ROBO)).released_at === null, `someone else approved: ${said}`);
    }
    check((await audited(ROBO, "owner_approve")) === 0, "an approval was recorded");
  });
  await expectOk(t("…with it, the approval is recorded and the organization is told to confirm its code"), async () => {
    const r = await approve(ANN, ROBO, PASSWORD());
    check(r.status === "approved" && r.step === "code", JSON.stringify(r));
    const h = await row(ROBO);
    check(h.released_at !== null && h.released_by === ANN && h.released_as === "owner" && h.release_reason === null, JSON.stringify(h));
    const a = await lastAudit(ROBO, "owner_approve");
    check(a && a.actor_id === ANN && a.actor_role === "organization_owner", JSON.stringify(a));
    check((await told(ROBO.account, "approved", ROBO)) === 1 && (await told(BOB, "approved", ROBO)) === 1, "the account or the person asked was not told");
    check((await ownerOf(ROBO)) === ANN, "the owner changed");
    const again = await approve(ANN, ROBO);
    check(again.status === "approved" && again.step === "code" && (await audited(ROBO, "owner_approve")) === 1, "approving twice: " + JSON.stringify(again));
  });
  await expectOk(t("running the migration again leaves a waiting request as it stands"), async () => {
    const was = JSON.stringify(await row(ROBO));
    await db.exec(read(MIGRATION));
    check(JSON.stringify(await row(ROBO)) === was, "the request changed");
  });
  await expectOk(t("the new owner still cannot accept before the code; staff approve nothing for an owner who can"), async () => {
    const early = await accept(BOB, ROBO);
    check(early.status === "not_ready" && early.step === "code" && (await ownerOf(ROBO)) === ANN, JSON.stringify(early));
  });
  await expectOk(t("the code: none is taken before the account asked for one; a wrong one is counted; the right one is used up"), async () => {
    // Auth sent the account a code for something else, minutes ago: it is not this request's.
    await authSends(ROBO, CODE);
    const stray = await codeConfirm(ROBO, CODE);
    check(stray.status === "no_code" && (await row(ROBO)).code_attempts === 0, JSON.stringify(stray));
    const asked = await codeRequest(ROBO);
    check(asked.status === "send" && asked.left === 3, JSON.stringify(asked));
    await authSends(ROBO, CODE);
    for (const outsider of [ANN, BOB, CAT]) {
      const said = await refusal(() => asVal(outsider, "select public.organization_transfer_code_confirm($1)", [CODE]));
      check(said.includes("Only an organization account"), `a person typed the organization's code: ${said}`);
    }
    const wrong = await codeConfirm(ROBO, "11111111");
    check(wrong.status === "wrong" && wrong.left === 4 && (await row(ROBO)).code_attempts === 1 && (await row(ROBO)).code_verified_at === null, JSON.stringify(wrong));
    const right = await codeConfirm(ROBO, " 2026 1223 ");
    check(right.status === "confirmed" && right.step === "new_owner" && (await row(ROBO)).code_verified_at !== null, JSON.stringify(right));
    check((await val("select reauthentication_token from auth.users where id = $1", [ROBO.account])) === "", "Auth's record of the code was kept: it could be used again");
    check((await audited(ROBO, "code_request")) === 1 && (await audited(ROBO, "code_wrong")) === 1 && (await audited(ROBO, "code_confirm")) === 1, "a step is missing from the audit log");
    check((await told(BOB, "confirmed", ROBO)) === 1 && (await told(ANN, "confirmed", ROBO)) === 1, "the two owners were not told");
    const again = await codeConfirm(ROBO, "00000000");
    check(again.status === "confirmed" && (await row(ROBO)).code_attempts === 1, "a second answer changed something: " + JSON.stringify(again));
    check((await ownerOf(ROBO)) === ANN && (await editsEvent(ANN)), "the owner changed before the new owner accepted");
  });
  await expectOk(t("only the person asked accepts"), async () => {
    for (const who of [ANN, CAT, ROBO.account, ADMIN]) {
      const said = await refusal(() => accept(who, ROBO));
      check(said.includes("not available") && (await ownerOf(ROBO)) === ANN, `someone else accepted: ${said}`);
    }
  });
  // What the owner before holds of the account itself: its password, two devices signed in, a second factor, a phone
  // registered for its notifications, and a photo it uploaded.
  const OLD_SESSION = { amr: [{ method: "password", timestamp: seconds() - 3600 }] };
  await authSetsPassword(ROBO, "hash-of-the-password-ann-knows");
  await db.query("insert into auth.sessions (user_id) values ($1), ($1), ($2)", [ROBO.account, ANN]);
  await db.query("insert into auth.mfa_factors (user_id, status, friendly_name) values ($1, 'verified', 'Ann''s phone')", [ROBO.account]);
  await as(ROBO.account, () => db.query("insert into public.device_push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[ann-phone]', 'ios')", [ROBO.account]));
  await as(ROBO.account, () => db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [`posts/${ROBO.account}/robot-night.jpg`, ROBO.account, ROBO.account]));
  await expectOk(t("the new owner accepts: the organization changes hands at once, the owner before keeps nothing, and everything else stays"), async () => {
    check((await editsEvent(BOB)) === false, "the person asked already edits its events");
    check((await asVal(ROBO.account, "select public.student_side_ok()", [], OLD_SESSION)) === true && (await toOpen(BOB)).length === 0, "the account was closed before the change");
    const r = await accept(BOB, ROBO);
    check(r.status === "completed" && r.owner_id === BOB && r.account === "closed", JSON.stringify(r));
    const o = await standing(ROBO);
    check(o.owner_id === BOB && o.owner_status === "accepted" && o.verified === true && o.status === "active", JSON.stringify(o));
    check((await row(ROBO)) === undefined, "the request is still there");
    const people = (await db.query("select user_id, role from public.organization_members where organization_id = $1 order by role", [ROBO.id])).rows;
    check(people.length === 2 && people.some((m) => m.user_id === BOB && m.role === "owner") && people.some((m) => m.user_id === DAN && m.role === "editor"), JSON.stringify(people));
    check((await asVal(ANN, "select public.organization_role($1)", [ROBO.id])) === null && (await editsEvent(ANN)) === false, "the owner before still has a say");
    check((await asVal(BOB, "select public.organization_role($1)", [ROBO.id])) === "owner" && (await editsEvent(BOB)), "the new owner has no say");
    check(JSON.stringify(await kept()) === JSON.stringify(before), `something of the organization changed: ${JSON.stringify(await kept())}`);
    check((await val("select public.organization_account_closed($1)", [ROBO.account])) === false && (await asVal(EVE, "select count(*)::int from public.feed_posts where id = $1", [POST])) === 1, "the account closed, or its post is hidden");
    for (const who of [ANN, BOB, ROBO.account]) check((await told(who, "completed", ROBO)) === 1, "one of the three was not told");
    const a = await lastAudit(ROBO, "complete");
    check(a && a.actor_id === BOB && a.actor_role === "new_owner" && a.metadata.new_owner === BOB && a.metadata.owner === ANN && a.metadata.approved_as === "owner" && a.metadata.approved_by === ANN && a.metadata.account_closed === true, JSON.stringify(a));
    const state = await account(ROBO);
    check(state.next_owner === null && state.owner.id === BOB && state.open === false, JSON.stringify({ next: state.next_owner, owner: state.owner, open: state.open }));
  });

  // --- The organization's account changes hands with it ---------------------------------------------------------------
  const CLOSED = "closed until its owner approves its password";
  /** Every way the owner before may still hold a session of the account: left signed in, or signed in this second. */
  const heldSessions = () => [["a session left signed in", OLD_SESSION], ["a sign-in with a password typed just now", PASSWORD()], ["a session from an emailed link", { amr: [{ method: "otp", timestamp: seconds() }] }], ["a session that says nothing", {}]];
  await expectOk(t("the change of owner closes the account in the same transaction: no password, no session, no second factor, no phone"), async () => {
    check((await val("select encrypted_password from auth.users where id = $1", [ROBO.account])) === null, "the password the owner before knows is still there");
    check((await val("select count(*)::int from auth.sessions where user_id = $1", [ROBO.account])) === 0 && (await val("select count(*)::int from auth.sessions where user_id = $1", [ANN])) === 1, "its sessions were kept, or someone else's were ended");
    check((await val("select count(*)::int from auth.mfa_factors where user_id = $1", [ROBO.account])) === 0, "the owner before keeps a second factor on it");
    check((await val("select count(*)::int from public.device_push_tokens where user_id = $1", [ROBO.account])) === 0, "a phone still receives its notifications");
    const a = await access(ROBO);
    check(a && a.organization_id === ROBO.id && a.approved_password === null && a.pending_code === null, JSON.stringify(a));
    const state = await account(ROBO, OLD_SESSION);
    check(state.open === false && state.access.shut === true && state.access.why === "owner_changed" && state.access.has_password === false, JSON.stringify(state.access));
    const [waits] = await toOpen(BOB);
    check(waits && waits.id === ROBO.id && waits.why === "owner_changed" && waits.has_password === false && waits.code_waiting === false, JSON.stringify(waits));
    check((await toOpen(ANN)).length === 0 && (await toOpen(ROBO.account)).length === 0, "someone else is asked to open it");
    // Students still see everything of the organization.
    check((await asVal(EVE, "select count(*)::int from public.feed_posts where id = $1", [POST])) === 1 && (await asVal(EVE, "select count(*)::int from public.events where id = $1", [EVENT])) === 1, "its post or its event is hidden");
    check(JSON.stringify(await kept()) === JSON.stringify(before), "something of the organization changed");
  });
  await expectOk(t("a session of the account from before, from a link, or with any password reads nothing of the organization's"), async () => {
    await db.query("select public.notify($1, null, 'system', 'Someone followed you', 'Eve follows Robotics Club.', '/organization', '{}'::jsonb, null)", [ROBO.account]);
    const tables = (await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and has_any_column_privilege('authenticated', c.oid, 'select') order by 1`)).rows.map((x) => x.relname);
    check(tables.length > 40 && tables.includes("notifications") && tables.includes("feed_posts"), "the list of tables is not what it should be");
    // What a closed session may still read: what every signed-in account reads, a made-up one included (the campuses,
    // the calendar's public events, who runs an organization), and its own name. Nothing that is the account's own.
    const MAY = new Set(["universities", "profiles", "organizations", "events", "organization_members"]);
    for (const [label, claims] of heldSessions()) {
      const seen = [];
      for (const table of tables) {
        const n = await as(ROBO.account, async () => { try { return (await db.query(`select count(*)::int as n from public."${table}"`)).rows[0].n; } catch { return 0; } }, claims);
        if (n > 0 && !MAY.has(table)) seen.push(`${table}: ${n}`);
      }
      check(seen.length === 0, `${label} reads ${seen.join(", ")}`);
      check((await asVal(ROBO.account, "select count(*)::int from public.profiles", [], claims)) <= 1, `${label} reads other people`);
      check((await asVal(ROBO.account, "select public.student_side_ok()", [], claims)) === false && (await asVal(ROBO.account, "select public.organization_role($1)", [ROBO.id], claims)) === null, `${label} is let in`);
    }
  });
  await expectOk(t("…and changes nothing: not the organization, its events, its people, its files, its phones, its owner, nor the account itself"), async () => {
    for (const [label, claims] of heldSessions()) {
      const tries = {
        "the details": () => asVal(ROBO.account, "select public.organization_account_save($1::jsonb)", [JSON.stringify({ description: "Under new management." })], claims),
        "the row": () => as(ROBO.account, async () => { const r = await db.query("update public.organizations set description = 'Mine again' where id = $1 returning id", [ROBO.id]); if (r.rows.length) return; throw new Error("nothing changed"); }, claims),
        "an event": () => as(ROBO.account, async () => { const r = await db.query("update public.events set title = 'Cancelled' where id = $1 returning id", [EVENT]); if (r.rows.length) return; throw new Error("nothing changed"); }, claims),
        "a new event": () => as(ROBO.account, () => db.query("insert into public.events (title, starts_at, source, organization_id, university_id) values ('Mine', now() + interval '3 days', 'organization', $1, $2)", [ROBO.id, TX]), claims),
        "an editor": () => as(ROBO.account, () => db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'editor')", [ROBO.id, ANN]), claims),
        "a post": () => as(ROBO.account, () => db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Still here')", [ROBO.account]), claims),
        "a phone": () => as(ROBO.account, () => db.query("insert into public.device_push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[again]', 'ios')", [ROBO.account]), claims),
        "an upload": () => as(ROBO.account, () => db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [`organizations/${ROBO.account}/new.jpg`, ROBO.account, ROBO.account]), claims),
        "a deleted file": () => as(ROBO.account, async () => { const r = await db.query("delete from storage.objects where name = $1 returning name", [`posts/${ROBO.account}/robot-night.jpg`]); if (r.rows.length) return; throw new Error("nothing changed"); }, claims),
        "a new owner": () => asVal(ROBO.account, "select public.organization_account_set_owner($1)", [names.ANN], claims),
        "a code": () => asVal(ROBO.account, "select public.organization_transfer_code_request()", [], claims),
        "a typed code": () => asVal(ROBO.account, "select public.organization_transfer_code_confirm('12345678')", [], claims),
        "the account's end": () => asVal(ROBO.account, "select public.delete_my_account()", [], claims),
      };
      for (const [what, fn] of Object.entries(tries)) {
        const said = await refusal(fn);
        check(said !== "", `${label} changed ${what}`);
      }
      for (const what of ["the details", "a post", "a new owner", "a code", "the account's end"]) check((await refusal(tries[what])).includes(CLOSED), `${label}, ${what}: ${await refusal(tries[what])}`);
    }
    check(JSON.stringify(await kept()) === JSON.stringify(before) && (await val("select count(*)::int from auth.users where id = $1", [ROBO.account])) === 1 && (await row(ROBO)) === undefined, "something of the organization changed");
    check((await val("select count(*)::int from storage.objects where name = $1", [`posts/${ROBO.account}/robot-night.jpg`])) === 1 && (await val("select count(*)::int from public.device_push_tokens where user_id = $1", [ROBO.account])) === 0, "a file went, or a phone was registered");
    // Nor does its new owner start the next change before opening it: the code of step 2 is typed in the account.
    const early = await refusal(() => start(BOB, ROBO, names.CAT, PASSWORD()));
    check(early.includes(CLOSED) && (await row(ROBO)) === undefined, early || "a change of owner started while the account is closed");
  });
  await expectOk(t("it opens only with a new password the new owner approves: no code without a password, for a link's session, or for a session that typed an earlier one"), async () => {
    check((await accountCode(ROBO)).status === "no_password", "a code without a password");
    // Someone resets the password through the organization's mailbox: Auth writes a new hash.
    await authSetsPassword(ROBO, "hash-of-the-password-bob-set");
    const a = await access(ROBO);
    check(a.password_seen !== null && a.password_changed_at !== null && a.approved_password === null, JSON.stringify(a));
    check((await account(ROBO)).access.has_password === true && (await account(ROBO)).open === false && (await toOpen(BOB))[0].has_password === true, "the new password opened it, or is not seen");
    for (const claims of [{ amr: [{ method: "otp", timestamp: seconds() }] }, { amr: [{ method: "recovery", timestamp: seconds() }] }, {}, OLD_SESSION, PASSWORD()]) {
      // The last one typed its password in the very second it was set: Auth counts in whole seconds, so not yet.
      const said = await refusal(() => accountCode(ROBO, claims));
      check(said.includes("Enter this account's password again") && (await access(ROBO)).pending_code === null, `${JSON.stringify(claims)}: ${said || "a code was shown"}`);
    }
    for (const who of [ANN, BOB, CAT]) check((await refusal(() => asVal(who, "select public.organization_account_code()", [], PASSWORD()))).includes("Only an organization account"), "a person asked for the account's code");
    await aMomentLater(ROBO);
    const shown = await accountCode(ROBO);
    check(shown.status === "code" && /^[0-9]{8}$/.test(shown.code) && shown.minutes === 10, JSON.stringify(shown));
    const kept2 = await access(ROBO);
    check(kept2.pending_code !== null && !JSON.stringify(kept2).includes(shown.code) && kept2.pending_password === kept2.password_seen, "the code is kept as typed, or not with the password it is for");
    check((await accountCode(ROBO)).status === "wait" && (await toOpen(BOB))[0].code_waiting === true, "a second code at once, or the owner is not shown one waits");
    check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_account_code'", [BOB])) === 1, "the owner was not told a code waits");
    ROBO.code = shown.code;
  });
  await expectOk(t("only the new owner approves it, from their own account, with their own password typed again and the code"), async () => {
    for (const who of [ANN, CAT, DAN, ROBO.account, ADMIN]) {
      const said = await refusal(() => approvePassword(who, ROBO, ROBO.code));
      check(said.includes("not yours to open") && (await access(ROBO)).approved_password === null, `${who}: ${said || "approved it"}`);
    }
    for (const claims of [{}, OLD_SESSION, { amr: [{ method: "otp", timestamp: seconds() }] }]) {
      const said = await refusal(() => approvePassword(BOB, ROBO, ROBO.code, claims));
      check(said.includes("Enter your password again") && (await access(ROBO)).approved_password === null, said || "approved without the owner's password");
    }
    const wrong = await approvePassword(BOB, ROBO, "00000000");
    check(wrong.status === "wrong" && wrong.left === 4 && (await access(ROBO)).approved_password === null, JSON.stringify(wrong));
    const r = await approvePassword(BOB, ROBO, ` ${ROBO.code.slice(0, 4)} ${ROBO.code.slice(4)} `);
    const a = await access(ROBO);
    check(r.status === "approved" && a.approved_password === a.password_seen && a.approved_by === BOB && a.pending_code === null, JSON.stringify({ r, a }));
    check((await toOpen(BOB)).length === 0 && (await approvePassword(BOB, ROBO, ROBO.code)).status === "open", "it still waits, or the code works twice");
    const log = (await db.query("select action, actor_id, actor_role from public.audit_log where target_id = $1 and action like 'organization.account_%' order by seq", [ROBO.id])).rows;
    check(JSON.stringify(log.map((x) => x.action)) === JSON.stringify(["organization.account_code", "organization.account_code_wrong", "organization.account_open"])
      && log[0].actor_id === ROBO.account && log[2].actor_id === BOB && log[2].actor_role === "organization_owner", JSON.stringify(log));
    check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_account_open'", [ROBO.account])) === 1, "the account was not told");
  });
  await expectOk(t("then a session that types that password is the account again; one from before the approval, or from the mailbox, is not"), async () => {
    const before2 = { amr: [{ method: "password", timestamp: seconds() - 120 }] };
    for (const [label, claims] of [["the session Ann left signed in", OLD_SESSION], ["a session that signed in before the approval", before2], ["an emailed link", { amr: [{ method: "otp", timestamp: seconds() }] }], ["a recovery link", { amr: [{ method: "recovery", timestamp: seconds() }] }]]) {
      const state = await account(ROBO, claims);
      check(state.open === false && state.access.shut === true && state.access.why === "sign_in" && (await asVal(ROBO.account, "select public.student_side_ok()", [], claims)) === false, `${label} is let in: ${JSON.stringify(state.access)}`);
      check((await accountCode(ROBO, claims)).status === "sign_in", `${label} is shown a code`);
    }
    const state = await account(ROBO);
    check(state.open === true && state.access.shut === false && (await asVal(ROBO.account, "select public.student_side_ok()", [], PASSWORD())) === true
      && (await asVal(ROBO.account, "select public.organization_role($1)", [ROBO.id], PASSWORD())) === "owner" && (await accountCode(ROBO)).status === "open", JSON.stringify(state.access));
    await as(ROBO.account, () => db.query("insert into public.device_push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[bob-phone]', 'ios')", [ROBO.account]), PASSWORD());
    check((await asVal(ROBO.account, "select count(*)::int from public.notifications", [], PASSWORD())) > 0, "the open account reads no notification");
  });
  await expectOk(t("a password reset afterwards (whoever reads the mailbox) closes it for everyone until the owner approves that one too"), async () => {
    await authSetsPassword(ROBO, "hash-of-a-password-someone-else-set");
    for (const [label, claims] of heldSessions()) {
      const state = await account(ROBO, claims);
      check(state.open === false && state.access.shut === true && state.access.why === "password_changed", `${label}: ${JSON.stringify(state.access)}`);
      check((await asVal(ROBO.account, "select count(*)::int from public.notifications", [], claims)) === 0, `${label} reads its notifications`);
    }
    const [waits] = await toOpen(BOB);
    check(waits && waits.why === "password_changed" && waits.code_waiting === false, JSON.stringify(waits));
    check((await refusal(() => ask(ROBO, names.CAT))).includes(CLOSED) && (await refusal(() => start(BOB, ROBO, names.CAT, PASSWORD()))).includes(CLOSED), "a change of owner started");
    // The owner's own session of the account, signed in before the password changed under it, is shown no code:
    // what it would have its owner approve is a password it never typed.
    await aMomentLater(ROBO);
    const stale = { amr: [{ method: "password", timestamp: seconds() - 60 }] };
    check((await refusal(() => accountCode(ROBO, stale))).includes("Enter this account's password again"), "a session from before the reset is shown a code");
    // A code is for the password it was asked with: the password changes again before the owner types it.
    const shown = await accountCode(ROBO);
    await authSetsPassword(ROBO, "hash-of-yet-another-password");
    const late = await approvePassword(BOB, ROBO, shown.code);
    check(late.status === "no_code" && (await access(ROBO)).approved_password !== (await access(ROBO)).password_seen && (await account(ROBO)).open === false, "a code approved a password it was not made for: " + JSON.stringify(late));
    // Five wrong codes void the one that waits.
    await aMomentLater(ROBO);
    const again = await accountCode(ROBO);
    const lefts = [];
    for (const guess of ["11111111", "22222222", "x", ""]) lefts.push((await approvePassword(BOB, ROBO, guess)).left);
    const fifth = await approvePassword(BOB, ROBO, "33333333");
    check(JSON.stringify(lefts) === "[4,3,2,1]" && fifth.status === "no_code" && (await approvePassword(BOB, ROBO, again.code)).status === "no_code", JSON.stringify({ lefts, fifth }));
    // A code that ran out.
    await aMomentLater(ROBO);
    const old = await accountCode(ROBO);
    await db.query("update public.organization_account_access set pending_until = now() - interval '1 second' where account_id = $1", [ROBO.account]);
    check((await approvePassword(BOB, ROBO, old.code)).status === "no_code", "a code older than ten minutes was taken");
    // An owner whose own account is suspended opens nothing.
    const s = await sanction(BOB);
    await aMomentLater(ROBO);
    const forSuspended = await accountCode(ROBO);
    check((await refusal(() => approvePassword(BOB, ROBO, forSuspended.code))).includes("cannot open"), "a suspended owner opened the account");
    await lift(s);
    // Auth's writes for everyone else go on as before.
    await db.query("update auth.users set encrypted_password = 'hash-of-ann-s-own' where id = $1", [ANN]);
    check((await val("select count(*)::int from public.organization_account_access")) === 1, "a person's password made a record");
    await reopen(ROBO, BOB);
    check((await account(ROBO)).open === true && JSON.stringify(await kept()) === JSON.stringify(before), "not open again, or something of the organization changed");
  });
  await expectOk(t("the owner before has no part left: they approve, cancel and start nothing"), async () => {
    for (const fn of [() => approve(ANN, ROBO, PASSWORD()), () => cancel(ANN, ROBO), () => start(ANN, ROBO, names.CAT, PASSWORD()), () => accept(ANN, ROBO)]) {
      const said = await refusal(fn);
      check(/not available|not yours/.test(said), said || "the owner before was answered");
    }
    check((await ownerOf(ROBO)) === BOB && (await row(ROBO)) === undefined, "something changed");
  });

  // --- Started by the owner, one an hour, one at a time ---------------------------------------------------------------
  await expectOk(t("one request an hour for an organization, whoever asks"), async () => {
    let said = await refusal(() => ask(ROBO, names.CAT));
    check(said.includes("less than an hour ago"), said || "the account asked again within the hour");
    said = await refusal(() => start(BOB, ROBO, names.CAT, PASSWORD()));
    check(said.includes("less than an hour ago") && (await row(ROBO)) === undefined, said || "the owner asked again within the hour");
  });
  await expectOk(t("the owner starts it from their own account, only with their password typed again: that is their approval too"), async () => {
    await hourPassed(ROBO);
    let said = await refusal(() => start(BOB, ROBO, names.CAT));
    check(said.includes("Enter your password again") && (await row(ROBO)) === undefined, said || "started without the password");
    for (const who of [ANN, CAT, DAN, ADMIN, ROBO.account]) {
      said = await refusal(() => start(who, ROBO, names.CAT, PASSWORD()));
      check(said.includes("not yours") && (await row(ROBO)) === undefined, `${who}: ${said || "started it"}`);
    }
    said = await refusal(() => start(BOB, ROBO, names.BOB, PASSWORD()));
    check(said.includes("already runs"), said || "handed it to themselves");
    said = await refusal(() => start(BOB, ROBO, "nobody_at_all", PASSWORD()));
    check(said.includes("No verified student or staff"), said || "asked nobody");
    const r = await start(BOB, ROBO, names.CAT, PASSWORD());
    check(r.status === "started" && r.step === "code" && r.next_owner_id === CAT, JSON.stringify(r));
    const h = await row(ROBO);
    check(h.started_as === "owner" && h.started_by === BOB && h.owner_was === BOB && h.released_by === BOB && h.released_as === "owner" && h.code_verified_at === null, JSON.stringify(h));
    check((await audited(ROBO, "request")) === 2 && (await lastAudit(ROBO, "request")).actor_role === "organization_owner" && (await lastAudit(ROBO, "owner_approve")).metadata.with === "request", "not recorded as the owner's request and approval");
    check((await told(CAT, "requested", ROBO)) === 1 && (await told(BOB, "requested", ROBO)) === 1 && (await told(ROBO.account, "requested", ROBO)) === 1, "one of the three was not told");
    check((await ownerOf(ROBO)) === BOB, "the owner changed");
  });
  await expectOk(t("concurrent attempts: while one request waits, a second is refused from either side and replaces nothing"), async () => {
    await hourPassed(ROBO);
    for (const fn of [() => ask(ROBO, names.DAN), () => ask(ROBO, names.CAT), () => start(BOB, ROBO, names.DAN, PASSWORD()), () => start(BOB, ROBO, names.CAT, PASSWORD())]) {
      const said = await refusal(fn);
      check(said.includes("already waiting"), said || "a second request was taken");
    }
    const h = await row(ROBO);
    check(h.user_id === CAT && h.started_by === BOB && (await val("select count(*)::int from public.organization_handovers where organization_id = $1", [ROBO.id])) === 1, JSON.stringify(h));
    check((await mine(DAN)).length === 0 && (await told(DAN, "requested", ROBO)) === 0, "the second person was asked");
    // The record itself holds one request an organization, whatever a function does.
    const said = await refusal(() => db.query("insert into public.organization_handovers (organization_id, user_id, started_as, expires_at) values ($1, $2, 'account', now() + interval '1 hour')", [ROBO.id, DAN]));
    check(/duplicate key/.test(said), said || "a second row was stored");
  });

  // --- Cancelling -----------------------------------------------------------------------------------------------------
  await expectOk(t("the person asked cancels: nothing changes, everyone is told, and it is recorded"), async () => {
    const stranger = await refusal(() => cancel(EVE, ROBO));
    check(stranger.includes("not available") && (await row(ROBO)) !== undefined, stranger || "a stranger cancelled it");
    const r = await cancel(CAT, ROBO);
    check(r.status === "cancelled" && r.by === "new_owner" && (await row(ROBO)) === undefined && (await ownerOf(ROBO)) === BOB, JSON.stringify(r));
    for (const who of [BOB, CAT, ROBO.account]) check((await told(who, "cancelled", ROBO)) === 1, "someone was not told");
    const a = await lastAudit(ROBO, "cancel");
    check(a.actor_id === CAT && a.actor_role === "new_owner" && a.metadata.by === "new_owner" && a.metadata.step === "code", JSON.stringify(a));
    const late = await refusal(() => accept(CAT, ROBO));
    check(late.includes("not available") && (await ownerOf(ROBO)) === BOB, late || "accepted after cancelling");
  });
  await expectOk(t("the organization account cancels, by either call; the owner cancels, at any step before the last answer"), async () => {
    await hourPassed(ROBO);
    await ask(ROBO, names.CAT);
    const withdrawn = await ask(ROBO, "");
    check(withdrawn.next_owner_id === null && (await row(ROBO)) === undefined && (await lastAudit(ROBO, "cancel")).metadata.by === "account", JSON.stringify(withdrawn));
    check((await told(BOB, "cancelled", ROBO)) === 1 && (await told(CAT, "cancelled", ROBO)) === 1, "the two owners were not told");
    await hourPassed(ROBO);
    await ask(ROBO, names.CAT);
    const byAccount = await cancel(ROBO.account, ROBO);
    check(byAccount.status === "cancelled" && byAccount.by === "account" && (await row(ROBO)) === undefined, JSON.stringify(byAccount));
    await toLastStep(ROBO, BOB, names.CAT);
    const byOwner = await cancel(BOB, ROBO);
    check(byOwner.status === "cancelled" && byOwner.by === "owner" && (await row(ROBO)) === undefined && (await ownerOf(ROBO)) === BOB, JSON.stringify(byOwner));
    const a = await lastAudit(ROBO, "cancel");
    check(a.actor_id === BOB && a.actor_role === "organization_owner" && a.metadata.step === "new_owner", JSON.stringify(a));
    const nothing = await ask(ROBO, "");
    check(nothing.next_owner_id === null, "cancelling nothing failed");
  });

  // --- Expiry ---------------------------------------------------------------------------------------------------------
  await expectOk(t("a request past its 48 hours is dead: listed to nobody, and accepting it ends it and changes nothing"), async () => {
    await toLastStep(ROBO, BOB, names.CAT);
    await db.query("update public.organization_handovers set expires_at = now() - interval '1 second' where organization_id = $1", [ROBO.id]);
    check((await mine(CAT)).length === 0 && (await mine(BOB)).length === 0, "still listed to its people");
    check((await staffRow(ROBO, { handover: true })) === undefined && (await staffRow(ROBO)).handover_step === null, "still listed to staff");
    const r = await accept(CAT, ROBO);
    check(r.status === "expired" && (await ownerOf(ROBO)) === BOB && (await row(ROBO)) === undefined, JSON.stringify(r));
    for (const who of [BOB, CAT, ROBO.account]) check((await told(who, "expired", ROBO)) === 1, "someone was not told");
    const a = await lastAudit(ROBO, "expire");
    check(a && a.actor_role === "system" && a.metadata.asked === CAT && a.metadata.step === "new_owner", JSON.stringify(a));
    check((await asVal(CAT, "select public.organization_role($1)", [ROBO.id])) === null, "the person asked got in");
  });
  await expectOk(t("…and one nobody opens again is ended by the sweep, with the same notices"), async () => {
    await hourPassed(ROBO);
    await ask(ROBO, names.DAN);
    check((await val("select public.organization_transfers_sweep()")) === 0 && (await row(ROBO)) !== undefined, "a live request was swept");
    await db.query("update public.organization_handovers set expires_at = now() - interval '1 minute' where organization_id = $1", [ROBO.id]);
    check((await val("select public.organization_transfers_sweep()")) === 1 && (await row(ROBO)) === undefined, "not swept");
    check((await told(BOB, "expired", ROBO)) === 1 && (await told(DAN, "expired", ROBO)) === 1 && (await audited(ROBO, "expire")) === 2, "not told, or not recorded");
    // Each step ends an expired request the same way, without doing what was asked.
    for (const step of ["approve", "code", "cancel", "account"]) {
      await hourPassed(ROBO);
      await ask(ROBO, names.DAN);
      await db.query("update public.organization_handovers set expires_at = now() - interval '1 minute' where organization_id = $1", [ROBO.id]);
      const r = step === "approve" ? await approve(BOB, ROBO, PASSWORD()) : step === "code" ? await codeRequest(ROBO) : step === "cancel" ? await cancel(DAN, ROBO) : { status: (await account(ROBO)).next_owner === null ? "expired" : "kept" };
      check(r.status === "expired" && (await row(ROBO)) === undefined && (await ownerOf(ROBO)) === BOB, `${step}: ${JSON.stringify(r)}`);
    }
  });

  // --- The code's limits ----------------------------------------------------------------------------------------------
  await expectOk(t("codes: a minute apart, four a request, and only one Auth sent for this request in the last ten minutes"), async () => {
    await hourPassed(ROBO);
    await ask(ROBO, names.CAT);
    await approve(BOB, ROBO, PASSWORD());
    const minutePassed = () => db.query("update public.organization_handovers set code_requested_at = code_requested_at - interval '61 seconds' where organization_id = $1", [ROBO.id]);
    const first = await codeRequest(ROBO);
    const soon = await codeRequest(ROBO);
    check(first.status === "send" && first.left === 3 && soon.status === "wait" && soon.seconds > 0 && soon.seconds <= 60 && (await row(ROBO)).code_requests === 1, JSON.stringify({ first, soon }));
    // A code Auth sent before the request for one, and one older than ten minutes.
    await authSends(ROBO, CODE, "5 minutes");
    check((await codeConfirm(ROBO, CODE)).status === "no_code", "a code sent before it was asked for was taken");
    await db.query("update public.organization_handovers set code_requested_at = now() - interval '11 minutes' where organization_id = $1", [ROBO.id]);
    await authSends(ROBO, CODE, "11 minutes");
    check((await codeConfirm(ROBO, CODE)).status === "no_code" && (await row(ROBO)).code_attempts === 0, "a code older than ten minutes was taken, or counted");
    const left = [];
    for (let i = 0; i < 3; i++) { await minutePassed(); left.push((await codeRequest(ROBO)).left); }
    await minutePassed();
    const fifth = await codeRequest(ROBO);
    check(JSON.stringify(left) === "[2,1,0]" && fifth.status === "no_more" && (await row(ROBO)).code_requests === 4, JSON.stringify({ left, fifth }));
    check((await account(ROBO)).next_owner.codes_left === 0 && (await audited(ROBO, "code_request")) >= 4, "the account is not told none is left");
  });
  await expectOk(t("five wrong codes end the request: the right code then opens nothing"), async () => {
    await authSends(ROBO, CODE);
    const lefts = [];
    for (const guess of ["00000000", "12345678", "not a code", ""]) lefts.push((await codeConfirm(ROBO, guess)).left);
    check(JSON.stringify(lefts) === "[4,3,2,1]" && (await account(ROBO)).next_owner.tries_left === 1, JSON.stringify(lefts));
    const last = await codeConfirm(ROBO, "99999999");
    check(last.status === "voided" && (await row(ROBO)) === undefined && (await ownerOf(ROBO)) === BOB, JSON.stringify(last));
    const a = await lastAudit(ROBO, "void");
    check(a.metadata.by === "wrong_codes" && a.actor_id === ROBO.account, JSON.stringify(a));
    for (const who of [BOB, CAT, ROBO.account]) check((await told(who, "voided", ROBO)) === 1, "someone was not told");
    const after = await codeConfirm(ROBO, CODE);
    check(after.status === "none" && (await refusal(() => accept(CAT, ROBO))).includes("not available"), JSON.stringify(after));
  });

  // --- The new owner, at the moment of acceptance ---------------------------------------------------------------------
  await expectOk(t("a new owner who is no longer verified when they accept is refused: the request ends and nothing changes"), async () => {
    await toLastStep(ROBO, BOB, names.DAN);
    await confirmed(DAN, false);
    check((await mine(DAN))[0].can_act === false, "their screen offers Accept");
    const r = await accept(DAN, ROBO);
    check(r.status === "not_eligible" && (await ownerOf(ROBO)) === BOB && (await row(ROBO)) === undefined, JSON.stringify(r));
    check((await db.query("select 1 from public.organization_members where organization_id = $1 and user_id = $2 and role = 'owner'", [ROBO.id, DAN])).rows.length === 0, "they are an owner among its people");
    check((await audited(ROBO, "accept_refused")) === 1 && (await lastAudit(ROBO, "void")).metadata.by === "new_owner_not_eligible", "not recorded");
    check((await told(BOB, "voided", ROBO)) === 1 && (await told(ROBO.account, "voided", ROBO)) === 1, "the owner or the account was not told");
    await confirmed(DAN, true);
  });
  await expectOk(t("…nor one whose account was deactivated meanwhile; and nobody unverified or deactivated is named at all"), async () => {
    await toLastStep(ROBO, BOB, names.CAT);
    await db.query("update auth.users set banned_until = now() + interval '7 days' where id = $1", [CAT]);
    const r = await accept(CAT, ROBO);
    check(r.status === "not_eligible" && (await ownerOf(ROBO)) === BOB && (await row(ROBO)) === undefined, JSON.stringify(r));
    await hourPassed(ROBO);
    let said = await refusal(() => ask(ROBO, names.CAT));
    check(said.includes("No verified student or staff"), said || "a banned account was named");
    await db.query("update auth.users set banned_until = null where id = $1", [CAT]);
    await confirmed(EVE, false);
    said = await refusal(() => ask(ROBO, names.EVE));
    check(said.includes("No verified student or staff") && (await row(ROBO)) === undefined, said || "an unconfirmed account was named");
    await confirmed(EVE, true);
    const off = (who) => val("select public.organization_person_deactivated($1)", [who]);
    const s = await sanction(EVE);
    check((await off(EVE)) === true, "a Trust & Safety suspension is not seen");
    await lift(s);
    check((await off(EVE)) === false, "a lifted suspension still counts");
    if (live) {
      const r2 = await one(db.query("insert into public.account_restrictions (user_id, reason) values ($1, 'Checking a transfer') returning id", [EVE]));
      check((await off(EVE)) === true, "the staff app's suspension is not seen");
      await db.query("update public.account_restrictions set lifted_at = now() where id = $1", [r2.id]);
      check((await off(EVE)) === false, "a lifted restriction still counts");
    }
  });

  // --- The address the code goes to ------------------------------------------------------------------------------------
  await expectOk(t("the organization's email does not change while a request waits, and no request starts while it is changing"), async () => {
    const BLOCKED = "cannot change while a change of owner is waiting";
    await hourPassed(ROBO);
    await ask(ROBO, names.CAT);
    let said = await refusal(() => db.query("update auth.users set email = 'robots@txstate.edu' where id = $1", [ROBO.account]));
    check(said.includes(BLOCKED), said || "the address changed");
    said = await refusal(() => db.query("update auth.users set email_change = 'robots@txstate.edu', email_change_sent_at = now() where id = $1", [ROBO.account]));
    check(said.includes(BLOCKED) && (await val("select email_change from auth.users where id = $1", [ROBO.account])) === "", said || "another address was asked for");
    // Anything else of the account, and other accounts' addresses, are not held.
    await db.query("update auth.users set last_sign_in_at = now() where id = $1", [ROBO.account]);
    await db.query("update auth.users set email_change = 'cat2@txstate.edu' where id = $1", [CAT]);
    await db.query("update auth.users set email_change = '' where id = $1", [CAT]);
    await cancel(ROBO.account, ROBO);
    // The other way round: a change of address that waits holds a request back; one whose code has long run out does not.
    await hourPassed(ROBO);
    await db.query("update auth.users set email_change = 'robots@txstate.edu', email_change_sent_at = now() where id = $1", [ROBO.account]);
    for (const fn of [() => ask(ROBO, names.CAT), () => start(BOB, ROBO, names.CAT, PASSWORD())]) {
      said = await refusal(fn);
      check(said.includes("email address is being changed") && (await row(ROBO)) === undefined, said || "a request started while the address was changing");
    }
    await db.query("update auth.users set email_change_sent_at = now() - interval '25 hours' where id = $1", [ROBO.account]);
    const r = await ask(ROBO, names.CAT);
    check(r.next_owner_id === CAT, JSON.stringify(r));
    // The stale change cannot be finished into a new address while the request waits either.
    said = await refusal(() => db.query("update auth.users set email = email_change, email_change = '' where id = $1", [ROBO.account]));
    check(said.includes(BLOCKED), said || "the address changed under a waiting request");
    await cancel(CAT, ROBO);
    await db.query("update auth.users set email = email_change, email_change = '' where id = $1", [ROBO.account]);
    check((await val("select email from auth.users where id = $1", [ROBO.account])) === "robots@txstate.edu", "the address is still held after the request ended");
    // An expired request that nobody swept holds nothing.
    await hourPassed(ROBO);
    await ask(ROBO, names.CAT);
    await db.query("update public.organization_handovers set expires_at = now() - interval '1 minute' where organization_id = $1", [ROBO.id]);
    await db.query("update auth.users set email = 'robotics@txstate.edu' where id = $1", [ROBO.account]);
    check((await val("select public.organization_transfers_sweep()")) === 1, "not swept");
  });

  // --- An owner who cannot approve: staff, with a reason, and only then ------------------------------------------------
  const REASON = "The owner graduated in May and their account is suspended.";
  await expectOk(t("staff approve nothing for an owner who can approve: not without a reason, not with one"), async () => {
    await hourPassed(ROBO);
    await ask(ROBO, names.CAT);
    for (const who of [ADMIN, CAM]) {
      const said = await refusal(() => staff(who, ROBO, true, REASON));
      check(said.includes("ts:validation_failed:") && said.includes("can approve it themselves") && (await row(ROBO)).released_at === null, said || "staff approved for an owner who can");
    }
    check((await audited(ROBO, "staff_approve")) === 0 && (await staffRow(ROBO)).handover_owner_unable === null, "an approval was recorded");
  });
  let suspension;
  await expectOk(t("a deactivated owner neither approves, cancels nor starts; the account, its people and staff see why"), async () => {
    suspension = await sanction(BOB);
    check((await val("select public.organization_owner_cannot_approve($1)", [ROBO.id])) === "deactivated", "not seen as deactivated");
    let said = await refusal(() => approve(BOB, ROBO, PASSWORD()));
    check(said.includes("cannot approve this right now") && (await row(ROBO)).released_at === null, said || "a suspended owner approved");
    said = await refusal(() => cancel(BOB, ROBO));
    check(said.includes("cannot answer this right now") && (await row(ROBO)) !== undefined, said || "a suspended owner cancelled");
    check((await account(ROBO)).next_owner.owner_unable === "deactivated" && (await mine(BOB))[0].can_act === false && (await staffRow(ROBO)).handover_owner_unable === "deactivated", "not told why");
  });
  await expectOk(t("staff approve in their place only with a written reason, with their second factor, and for their own campus"), async () => {
    for (const note of [null, "", "   ", "too short"]) {
      const said = await refusal(() => staff(ADMIN, ROBO, true, note));
      check(said.includes("ts:validation_failed:") && said.includes("Write the reason") && (await row(ROBO)).released_at === null, `${JSON.stringify(note)}: ${said || "approved without a reason"}`);
    }
    for (const [who, claims] of [[CAT, {}], [DAN, MFA], [ROBO.account, {}], [BOB, PASSWORD()], [ADMIN, { aal: "aal1" }]]) {
      const said = await refusal(() => staff(who, ROBO, true, REASON, claims));
      check(said.includes("ts:") && (await row(ROBO)).released_at === null, said || "someone who is not staff approved");
    }
    const far = await refusal(() => staff(FAR, ROBO, true, REASON));
    check(far.includes("ts:not_found:") && (await row(ROBO)).released_at === null, far || "another campus's admin approved");
    const r = await staff(CAM, ROBO, true, `  ${REASON}  `);
    check(r.status === "approved" && r.step === "code" && r.cause === "deactivated" && r.id === ROBO.id, JSON.stringify(r));
    const h = await row(ROBO);
    check(h.released_by === CAM && h.released_as === "staff" && h.release_cause === "deactivated" && h.release_reason === REASON && h.code_verified_at === null, JSON.stringify(h));
    const a = await lastAudit(ROBO, "staff_approve");
    check(a.actor_id === CAM && a.actor_role === "campus_admin" && a.reason === REASON && a.metadata.cause === "deactivated" && a.metadata.owner === BOB && a.metadata.asked === CAT, JSON.stringify(a));
    check((await told(BOB, "approved", ROBO)) === 1 && (await told(ROBO.account, "approved", ROBO)) === 1, "the owner was not told staff approved in their place");
    check((await ownerOf(ROBO)) === BOB, "the owner changed on staff's approval alone");
    const twice = await refusal(() => staff(ADMIN, ROBO, true, REASON));
    check(twice.includes("already approved"), twice || "approved twice");
  });
  await expectOk(t("…the code and the new owner's acceptance are still needed, and the record says who approved and why"), async () => {
    const early = await accept(CAT, ROBO);
    check(early.status === "not_ready" && early.step === "code" && (await ownerOf(ROBO)) === BOB, JSON.stringify(early));
    await codeRequest(ROBO);
    await authSends(ROBO, CODE);
    await codeConfirm(ROBO, CODE);
    const r = await accept(CAT, ROBO);
    check(r.status === "completed" && (await ownerOf(ROBO)) === CAT && (await asVal(BOB, "select public.organization_role($1)", [ROBO.id])) === null && (await editsEvent(BOB)) === false, JSON.stringify(r));
    const a = await lastAudit(ROBO, "complete");
    check(a.metadata.approved_as === "staff" && a.metadata.approved_by === CAM && a.metadata.cause === "deactivated" && a.reason === REASON && a.metadata.owner === BOB, JSON.stringify(a));
    check(JSON.stringify(await kept()) === JSON.stringify(before), `something of the organization changed: ${JSON.stringify(await kept())}`);
    await lift(suspension);
    check((await account(ROBO)).open === false && (await toOpen(CAT))[0].id === ROBO.id && (await toOpen(BOB)).length === 0, "the account stayed open, or the owner before is asked to open it");
    await reopen(ROBO, CAT);
  });
  await expectOk(t("staff never approve a request that names themselves; a colleague does"), async () => {
    // Cat owns it now; her address is no longer confirmed, so she cannot approve.
    await confirmed(CAT, false);
    check((await val("select public.organization_owner_cannot_approve($1)", [ROBO.id])) === "unverified", "not seen as unverified");
    await hourPassed(ROBO);
    await ask(ROBO, names.ADMIN);
    const own = await refusal(() => staff(ADMIN, ROBO, true, REASON));
    check(own.includes("names you") && (await row(ROBO)).released_at === null, own || "approved a request naming themselves");
    const r = await staff(CAM, ROBO, true, "Her university address lapsed; the club's adviser confirmed the change.");
    check(r.status === "approved" && r.cause === "unverified", JSON.stringify(r));
    // Staff may also end a request: recorded as theirs.
    const ended = await staff(ADMIN, ROBO, false, "Not the adviser's choice after all.");
    check(ended.status === "declined" && (await row(ROBO)) === undefined && (await ownerOf(ROBO)) === CAT, JSON.stringify(ended));
    const a = await lastAudit(ROBO, "cancel");
    check(a.actor_id === ADMIN && a.actor_role === "admin" && a.metadata.by === "staff" && a.reason === "Not the adviser's choice after all.", JSON.stringify(a));
    await confirmed(CAT, true);
    await expectTs(t("…and have nothing to decide when no request waits"), () => staff(ADMIN, ROBO, true, REASON), "validation_failed");
  });
  const LAB = await openOrg("rocket.lab@gmail.com", "Rocket Lab", FAY, names.FAY);
  await expectOk(t("the deleted-owner path: an organization whose owner's account is gone stays open and asks; only staff can approve"), async () => {
    await asVal(FAY, "select public.delete_my_account()");
    const o = await standing(LAB);
    check(o.owner_id === null && o.owner_status === "accepted" && o.verified === true && (await val("select count(*)::int from auth.users where id = $1", [FAY])) === 0, JSON.stringify(o));
    check((await val("select public.organization_owner_cannot_approve($1)", [LAB.id])) === "deleted", "not seen as deleted");
    const r = await ask(LAB, names.DAN);
    check(r.owner_id === null && r.next_owner_id === DAN && r.step === "owner", JSON.stringify(r));
    const h = await row(LAB);
    check(h.owner_was === null && h.started_as === "account", JSON.stringify(h));
    check((await account(LAB)).next_owner.owner_unable === "deleted" && (await staffRow(LAB, { handover: true })).handover_owner_unable === "deleted" && (await told(DAN, "requested", LAB)) === 1, "not told why, or the person asked was not told");
    const early = await accept(DAN, LAB);
    check(early.status === "not_ready" && early.step === "owner" && (await ownerOf(LAB)) === null, JSON.stringify(early));
    const noReason = await refusal(() => staff(ADMIN, LAB, true));
    check(noReason.includes("Write the reason"), noReason || "approved without a reason");
  });
  await expectOk(t("…staff approve with the reason recorded, the organization confirms its code, the new owner accepts"), async () => {
    const why = "Owner's account was deleted on request; the department named Dan.";
    const r = await staff(ADMIN, LAB, true, why);
    check(r.status === "approved" && r.cause === "deleted", JSON.stringify(r));
    const a = await lastAudit(LAB, "staff_approve");
    check(a.actor_id === ADMIN && a.actor_role === "admin" && a.reason === why && a.metadata.cause === "deleted" && a.metadata.owner === null && a.metadata.asked === DAN, JSON.stringify(a));
    await codeRequest(LAB);
    await authSends(LAB, CODE);
    const typed = await codeConfirm(LAB, CODE);
    check(typed.status === "confirmed", JSON.stringify(typed));
    const done2 = await accept(DAN, LAB);
    const o = await standing(LAB);
    check(done2.status === "completed" && o.owner_id === DAN && o.owner_status === "accepted" && o.verified === true, JSON.stringify({ done2, o }));
    check((await val("select role from public.organization_members where organization_id = $1 and user_id = $2", [LAB.id, DAN])) === "owner", "not among its people");
    const c = await lastAudit(LAB, "complete");
    check(c.metadata.approved_as === "staff" && c.metadata.approved_by === ADMIN && c.metadata.cause === "deleted" && c.reason === why, JSON.stringify(c));
    check((await account(LAB)).owner.id === DAN && (await account(LAB)).open === false, "the account does not show its new owner, or stayed open");
    await reopen(LAB, DAN);
  });

  // --- Not while staff still review the organization -------------------------------------------------------------------
  await expectOk(t("an organization awaiting staff approval transfers nothing, and its account no longer replaces an owner who accepted"), async () => {
    const acct = await signup("chess.club@gmail.com", orgMeta("Chess Club", names.EVE));
    const NEW = { account: acct, id: await val("select id from public.organizations where account_id = $1", [acct]) };
    await account(NEW);
    let said = await refusal(() => start(EVE, NEW, names.CAT, PASSWORD()));
    check(said.includes("not yours"), said || "an invited owner started a transfer");
    // Nobody accepted yet: the account still names someone else, as before.
    const renamed = await ask(NEW, names.BOB);
    check(renamed.owner_id === BOB && renamed.owner_status === "invited" && (await row(NEW)) === undefined, JSON.stringify(renamed));
    await asVal(BOB, "select public.organization_owner_respond($1, true)", [NEW.id]);
    said = await refusal(() => start(BOB, NEW, names.CAT, PASSWORD()));
    check(said.includes("once UniBuzz staff have approved"), said || "a transfer started before staff approved the organization");
    said = await refusal(() => ask(NEW, names.CAT));
    check(said.includes("Your owner accepted") && (await ownerOf(NEW)) === BOB, said || "an owner who accepted was replaced during the review");
    check((await row(NEW)) === undefined && (await val("select count(*)::int from public.organization_members where organization_id = $1 and user_id = $2", [NEW.id, BOB])) === 1, "a request was stored, or the owner lost their place");
    // They step down themselves; then the account names another.
    await asVal(BOB, "select public.organization_owner_respond($1, false)", [NEW.id]);
    const next = await ask(NEW, names.CAT);
    check(next.owner_id === CAT && next.owner_status === "invited", JSON.stringify(next));
  });
  await expectOk(t("a request ends when the organization stops being open: hidden or unverified by staff, or its owner stepping down"), async () => {
    await toLastStep(ROBO, CAT, names.BOB);
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'hidden')", [ROBO.id], MFA);
    check((await mine(BOB)).length === 0, "a hidden organization's request is still listed");
    const hidden = await accept(BOB, ROBO);
    check(hidden.status === "voided" && (await ownerOf(ROBO)) === CAT && (await row(ROBO)) === undefined && (await lastAudit(ROBO, "void")).metadata.by === "organization_closed", JSON.stringify(hidden));
    await hourPassed(ROBO);
    for (const fn of [() => ask(ROBO, names.BOB), () => start(CAT, ROBO, names.BOB, PASSWORD())]) {
      const said = await refusal(fn);
      check(said.includes("once UniBuzz staff have approved") && (await row(ROBO)) === undefined, said || "a hidden organization started a transfer");
    }
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'active')", [ROBO.id], MFA);
    await toLastStep(ROBO, CAT, names.BOB);
    await asVal(ADMIN, "select public.events_console_set_organization($1, false)", [ROBO.id], MFA);
    check((await val("select public.organization_transfers_sweep()")) === 1 && (await row(ROBO)) === undefined && (await ownerOf(ROBO)) === CAT, "an unverified organization's request was kept");
    await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [ROBO.id], MFA);
    await toLastStep(ROBO, CAT, names.BOB);
    const voidsBefore = await audited(ROBO, "void");
    await asVal(CAT, "select public.organization_owner_respond($1, false)", [ROBO.id]);
    check((await row(ROBO)) === undefined && (await audited(ROBO, "void")) === voidsBefore + 1 && (await lastAudit(ROBO, "void")).metadata.by === "owner_stepped_down", "stepping down did not end it, or it is not recorded");
    const late = await refusal(() => accept(BOB, ROBO));
    const o = await standing(ROBO);
    check(late.includes("not available") && o.owner_status === "declined" && o.verified === false, late || JSON.stringify(o));
  });

  // --- App builds that still call migration 82's answer ----------------------------------------------------------------
  await expectOk(t("82's answer goes through the new steps: no accepting out of order, no approval without the password, declining cancels"), async () => {
    const respond = (who, yes, claims = {}) => asVal(who, "select public.organization_handover_respond($1, $2)", [LAB.id, yes], claims);
    await hourPassed(LAB);
    await ask(LAB, names.EVE);
    const early = await respond(EVE, true);
    check(early.status === "waiting_current" && (await ownerOf(LAB)) === DAN, JSON.stringify(early));
    const bare = await refusal(() => respond(DAN, true));
    check(bare.includes("Enter your password again") && (await row(LAB)).released_at === null, bare || "approved without the password");
    const approved = await respond(DAN, true, PASSWORD());
    check(approved.status === "waiting_incoming" && (await row(LAB)).released_as === "owner", JSON.stringify(approved));
    const still = await respond(EVE, true);
    check(still.status === "waiting_current" && still.transfer.step === "code" && (await ownerOf(LAB)) === DAN, JSON.stringify(still));
    await codeRequest(LAB);
    await authSends(LAB, CODE);
    await codeConfirm(LAB, CODE);
    const declined = await respond(EVE, false);
    check(declined.status === "declined" && (await row(LAB)) === undefined && (await ownerOf(LAB)) === DAN, JSON.stringify(declined));
    await toLastStep(LAB, DAN, names.EVE);
    const last = await respond(EVE, true);
    check(last.status === "handed_over" && (await ownerOf(LAB)) === EVE && (await asVal(DAN, "select public.organization_role($1)", [LAB.id])) === null, JSON.stringify(last));
  });

  // --- The Master Admin audit log --------------------------------------------------------------------------------------
  await expectOk(t("every step is in the audit feed the Master Admin Portal reads, newest first, with who did it"), async () => {
    const feed = await asVal(ADMIN, "select public.console_audit_feed($1::jsonb, 100)", [JSON.stringify({ action: "organization.", targetType: "organization", targetId: ROBO.id })], MFA);
    const actions = new Set(feed.items.map((i) => i.action));
    for (const step of ["request", "owner_approve", "staff_approve", "code_request", "code_wrong", "code_confirm", "accept_refused", "complete", "cancel", "expire", "void"]) {
      check(actions.has("organization.transfer_" + step), `the feed lacks organization.transfer_${step}`);
    }
    const complete = feed.items.find((i) => i.action === "organization.transfer_complete");
    check(complete.source === "trust_safety" && complete.targetId === ROBO.id && complete.actor && complete.actor.id, JSON.stringify(complete));
    const all = (await db.query("select action, actor_role from public.audit_log where target_id = $1 and action like 'organization.transfer_%'", [ROBO.id])).rows;
    check(all.every((x) => ["organization_account", "organization_owner", "new_owner", "system", "admin", "campus_admin"].includes(x.actor_role)), "an unknown role in the log");
    // The log cannot be rewritten.
    const said = await refusal(() => db.query("delete from public.audit_log where target_id = $1", [ROBO.id]));
    check(said.includes("append-only"), said || "the log was emptied");
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 88's schema exactly and ends what was waiting; the migration applies again"), async () => {
    await reopen(LAB, EVE);
    await hourPassed(LAB);
    await ask(LAB, names.BOB);
    await db.exec(read(ROLLBACK));
    check((await val("select count(*)::int from pg_trigger where tgname in ('organization_password_changed', 'organization_account_keep')")) === 0
      && (await val("select count(*)::int from pg_policies where policyname = 'objects_organization_shut_delete'")) === 0, "the rollback left its trigger on Auth's table, or its storage policy");
    await db.query("update auth.users set encrypted_password = 'hash-after-the-rollback' where id = $1", [LAB.account]);
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check((await val("select count(*)::int from public.organization_handovers")) === 0 && (await ownerOf(LAB)) === EVE, "a request outlived the rollback, or the owner changed");
    check((await val("select count(*)::int from public.audit_log where action like 'organization.transfer_%'")) > 0, "the audit log lost its rows");
    await db.exec(read(MIGRATION));
    await hourPassed(LAB);
    const r = await ask(LAB, names.BOB);
    check(r.next_owner_id === BOB && r.step === "owner" && (await row(LAB)).started_as === "account", JSON.stringify(r));
  });
  await db.close();
}

done("MIGRATION-89 ORGANIZATION OWNERSHIP TRANSFER");
