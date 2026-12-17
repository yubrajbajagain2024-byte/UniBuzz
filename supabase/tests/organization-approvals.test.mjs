// How the Master Admin Portal finds and words an organization's registration, against PGlite in production's order
// (no migration of its own: it reads what migration 82 and CampConnect Admin's functions answer). An organization that
// signs up is an account among the people (admin_users_list) and a row of events_console_organizations; the portal's
// Users pages tie the two by the row's account_id, and find one account's organization by its profile's name
// (apps/admin/src/lib/console/server.ts). What a row waits for is worded by organizationReviewStep()
// (packages/shared/src/account-access.ts): this walks one organization from an unconfirmed sign-up to an open account,
// through a decline and a hide, and at every stage holds the words to the database: staff are told "decide" exactly
// when events_console_set_organization would take Verify, and never before.
import { register } from "node:module";
import { boot, ok, fail, expectOk, done } from "./harness.mjs";

// The shared sources import their siblings without an extension, as the bundlers resolve them (the unit tests in
// packages/shared/tests add the same hook).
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
const { organizationReviewStep } = await import("../../packages/shared/src/account-access.ts");

const MFA = { aal: "aal2" };
const check = (cond, message) => { if (!cond) throw new Error(message); };

const { db, mk, as } = await boot({ live: true });
const one = async (p) => (await p).rows[0];
const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
const asVal = (uid, q, params = [], claims = {}) => as(uid, () => val(q, params), claims);

const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const ANN = await mk("ann@txstate.edu", "Ann Owner");
const BOB = await mk("bob@txstate.edu", "Bob Student");
const CAT = await mk("cat@txstate.edu", "Cat Student");
const ADMIN = await mk("ada@txstate.edu", "Ada Admin");
const OWNER = await mk("root@txstate.edu", "Rory Root");
await db.query("select public.admin_bootstrap_owner('root@txstate.edu')");
await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'admin', $2)", [ADMIN, OWNER]);
const annName = await val("select username from public.profiles where id = $1", [ANN]);
const bobName = await val("select username from public.profiles where id = $1", [BOB]);

/** A sign-up as Supabase Auth makes it: the form's values are the user's metadata. */
const signup = async (email, meta, confirmed) =>
  (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3) returning id", [email, JSON.stringify(meta), confirmed ? new Date() : null])).rows[0].id;
const META = {
  full_name: "Geology Circle", account_type: "organization", organization_name: "Geology Circle", organization_kind: "club",
  organization_about: "Rocks, mostly.", organization_owner: "@" + annName, organization_university_id: TX,
};

// --- What the portal reads ------------------------------------------------------------------------------------------
/** The staff list as a page asks for it. */
const list = (filter = {}) => asVal(ADMIN, "select public.events_console_organizations($1::jsonb)", [JSON.stringify(filter)], MFA);
/** The Users list's marks: every organization that has an account, by that account. */
const byAccount = async () => new Map((await list()).filter((o) => o.account_id).map((o) => [o.account_id, o]));
/** One account's page: its organization, found by the account's own name as the people's functions give it. */
const ofAccount = async (accountId) => {
  const name = (await asVal(ADMIN, "select public.admin_user_get($1)", [accountId], MFA)).full_name;
  return (await list({ q: name })).find((o) => o.account_id === accountId) ?? null;
};
/** Support's list and the Organization approvals tab: not verified, not hidden. */
const awaiting = async () => (await list({ verified: false, status: "active" })).map((o) => o.id);
/** Whether the database would take Verify now, without leaving it verified. */
const verifyTaken = (orgId) =>
  as(ADMIN, async () => {
    await db.exec("begin");
    try {
      await db.query("select public.events_console_set_organization($1, true)", [orgId]);
      return true;
    } catch (e) {
      if (/ts:validation_failed:/.test(e.message)) return false;
      throw e;
    } finally {
      await db.exec("rollback");
    }
  }, MFA);
/** Whether the account is open on the student side, and whether another student reads its profile. */
const open = async (accountId) => ({
  account: await asVal(accountId, "select public.student_side_ok()"),
  profile: (await asVal(CAT, "select count(*)::int from public.profiles where id = $1", [accountId])) === 1,
});

/**
 * One stage of the walk: the account's organization as each Users page finds it, the words for it, and the database's
 * answer to Verify, which must be yes exactly when staff are told to decide.
 */
async function stage(name, accountId, expected) {
  try {
    const marked = (await byAccount()).get(accountId);
    const row = await ofAccount(accountId);
    check(marked && row && marked.id === row.id, "the list of people and the account's page do not find the same organization");
    const step = organizationReviewStep(row);
    check(step.state === expected.state, `the step is "${step.state}" (${step.title}), expected "${expected.state}"`);
    if (expected.short) check(step.short === expected.short, `the badge says "${step.short}", expected "${expected.short}"`);
    if (expected.title) check(step.title === expected.title, `the title is "${step.title}"`);
    const taken = !row.verified && row.status === "active" ? await verifyTaken(row.id) : null;
    if (taken !== null) check(taken === (step.state === "decide"), `staff are told "${step.state}" while the database ${taken ? "takes" : "refuses"} Verify`);
    check((await awaiting()).includes(row.id) === (!row.verified && row.status === "active"), "the approvals list and the row disagree");
    ok(name);
    return row;
  } catch (e) {
    fail(name, e);
    return null;
  }
}

// --- The walk ---------------------------------------------------------------------------------------------------------
const ORG = await signup("geology.circle@gmail.com", META, false);
await expectOk("a sign-up is an account among the people, like any other, and nothing there says what it is", async () => {
  const people = await as(ADMIN, async () => (await db.query("select user_id, full_name from public.admin_users_list('all', 200, null)")).rows, MFA);
  const me = people.find((p) => p.user_id === ORG);
  check(me && me.full_name === "Geology Circle", "the account is not listed among the people");
  check(!("role" in me) && !("organization_id" in me), "the list of people names the organization now: the portal can read it there");
});
const first = await stage("unconfirmed: found from the account, waiting for the address to be confirmed, Verify refused", ORG, { state: "waiting", short: "email not confirmed" });
const ORG_ID = first?.id;

await db.query("update auth.users set email_confirmed_at = now() where id = $1", [ORG]);
await stage("confirmed: waiting for the owner it named", ORG, { state: "waiting", short: "waiting for its owner", title: `Waiting for @${annName} to accept` });

await expectOk("the owner is asked when the account first logs in, as the row says", async () => {
  const invites = () => val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_owner_invite'", [ANN]);
  check((await invites()) === 0, "asked before the account logged in");
  await asVal(ORG, "select public.organization_account_open()");
  check((await invites()) === 1, "not asked");
});
await stage("asked: still waiting for the owner, Verify refused", ORG, { state: "waiting", short: "waiting for its owner" });

await asVal(ANN, "select public.organization_owner_respond($1, false)", [ORG_ID]);
await stage("the owner declines: the row says so, Verify refused", ORG, { state: "waiting", short: "owner declined", title: `@${annName} declined to be its owner` });

await asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]);
await stage("it names another: waiting for that person", ORG, { state: "waiting", title: `Waiting for @${bobName} to accept` });

await asVal(BOB, "select public.organization_owner_respond($1, true)", [ORG_ID]);
await stage("the owner accepts: ready for staff, and the database takes Verify", ORG, { state: "decide", short: "awaiting approval", title: "Ready for your decision" });
await expectOk("…the account is still closed, and no other student reads its profile", async () => {
  const o = await open(ORG);
  check(o.account === false && o.profile === false, JSON.stringify(o));
});

// --- Approve, decline, restore ------------------------------------------------------------------------------------------
await expectOk("staff verify it: the account is told and open, students read its profile, and the audit log has the note", async () => {
  await asVal(ADMIN, "select public.events_console_set_organization($1, true, null, 'Checked with the department')", [ORG_ID], MFA);
  const o = await open(ORG);
  check(o.account === true && o.profile === true, JSON.stringify(o));
  check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_review' and title = 'Your organization is approved'", [ORG])) === 1, "the account was not told");
  const audit = await one(db.query("select actor_id, reason from public.audit_log where action = 'organization.verify' and target_id = $1", [ORG_ID]));
  check(audit && audit.actor_id === ADMIN && audit.reason === "Checked with the department", `the audit row: ${JSON.stringify(audit)}`);
});
await stage("verified: approved, and off the approvals list", ORG, { state: "approved", short: "approved" });

await expectOk("staff hide it: the account is closed again and its profile gone for students", async () => {
  await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'hidden')", [ORG_ID], MFA);
  const o = await open(ORG);
  check(o.account === false && o.profile === false, JSON.stringify(o));
});
await stage("hidden: the row says hidden, and it is not on the approvals list", ORG, { state: "hidden", short: "hidden" });

await expectOk("staff restore it: open again, as it was", async () => {
  await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'active')", [ORG_ID], MFA);
  const o = await open(ORG);
  check(o.account === true && o.profile === true, JSON.stringify(o));
});
await stage("restored: approved", ORG, { state: "approved" });

// --- A registration staff decline before it was ever approved -------------------------------------------------------------
const LOST = await signup("lost.society@gmail.com", { ...META, full_name: "Lost Society", organization_name: "Lost Society", organization_owner: "nobody_at_all" }, true);
const lost = await stage("an owner nobody has: the row says none is named, Verify refused", LOST, { state: "waiting", short: "no owner named" });
await expectOk("staff decline it by hiding: it leaves the approvals list, and comes back to it when restored", async () => {
  await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'hidden', 'Not a campus organization')", [lost.id], MFA);
  check(!(await awaiting()).includes(lost.id), "hidden, it is still on the approvals list");
  check(organizationReviewStep(await ofAccount(LOST)).state === "hidden", "the row does not say hidden");
  await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'active')", [lost.id], MFA);
  check((await awaiting()).includes(lost.id), "restored, it is not back on the approvals list");
});

// --- An organization a student made has no owner to wait for --------------------------------------------------------------
await expectOk("a student's organization: no account to mark among the people, ready for staff at once, and Verify is taken", async () => {
  const id = (await as(CAT, () => one(db.query("insert into public.organizations (name, kind) values ('Kayak Crew', 'club') returning id")))).id;
  const row = (await list()).find((o) => o.id === id);
  check(row && !row.account_id, "it has an account");
  check(![...(await byAccount()).values()].some((o) => o.id === id), "it is marked among the people");
  check(organizationReviewStep(row).state === "decide", `the step is "${organizationReviewStep(row).state}"`);
  check((await verifyTaken(id)) === true, "the database refuses Verify");
});

done("ORGANIZATION APPROVALS");
