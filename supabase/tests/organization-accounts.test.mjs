// Migration 82 (organization accounts, and events from students) against PGlite, twice: in this repo's order and in
// production's. An organization signs up with any address, names its campus and becomes an organization account with
// its details kept (a student still needs a university address); the owner it names is told only once the account signs in, and accepts or declines; staff verify only
// after that. Until then the account is closed on the student side and its profile is hidden; an account closed again
// (hidden by staff, or its owner stepped down) takes its posts, comments, Stories and likes with it. Open, it is refused the
// listings, classes and course chats, opens no conversation and joins no group, and its profile says what its
// organization says. Students post events on their verified campus (five a day, not across a block), organizations'
// events stay official, and nobody changes an event's kind. Events are reported and hidden through Trust & Safety.
// A university address is kept (never back to another kind), and a hand-over takes two people: the person asked and
// the owner in place, or staff for an owner who cannot be reached. The rollback restores 81 exactly, and the
// migration applies again.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boot, read, ok, fail, expectOk, expectError, done } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const NAME = "20261216000000_organization_accounts.sql";
const MIGRATION = `migrations/${NAME}`;
const ROLLBACK = "rollbacks/20261216000000_organization_accounts.down.sql";
const BEFORE = fs.readdirSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations")).filter((f) => f.endsWith(".sql") && f < NAME).sort().at(-1);
const check = (cond, message) => { if (!cond) throw new Error(message); };
/** A Reel's one video, as the upload flow stores it. */
const REEL_VIDEO = JSON.stringify([{ media_id: "11111111-1111-1111-1111-111111111111", playback_id: "pb1abcdef", poster_url: null, width: 720, height: 1280, duration_seconds: 12 }]);
const MFA = { aal: "aal2" };

for (const live of [false, true]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const t = (name) => tag + name;
  const { db, mk, as, asAnon } = await boot({ upTo: BEFORE, live });
  const one = async (p) => (await p).rows[0];
  const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
  const asVal = (uid, q, params = [], claims = {}) => as(uid, () => val(q, params), claims);
  const expectTs = async (name, fn, code) => {
    try { await fn(); fail(name, "no error"); } catch (e) { if (e.message.includes(`ts:${code}:`)) ok(name); else fail(name, e.message); }
  };
  // Supabase Auth keeps an address that was asked for in auth.users.email_change until its codes are entered. The
  // harness's auth.users has no such column: production's order gets one, so the migration is run both with it and
  // without (it guards the column only where it exists).
  if (live) await db.exec("alter table auth.users add column if not exists email_change text default ''");
  await expectOk(t(`the migration applies after ${BEFORE} and re-runs cleanly`), async () => { await db.exec(read(MIGRATION)); await db.exec(read(MIGRATION)); });

  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  /** A sign-up as Supabase Auth makes it: the form's values are the user's metadata. */
  const signup = async (email, meta, confirmed = true) =>
    (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3) returning id", [email, JSON.stringify(meta), confirmed ? new Date() : null])).rows[0].id;
  const ANN = await mk("ann@txstate.edu", "Ann Owner");
  const BOB = await mk("bob@txstate.edu", "Bob Student");
  const CAT = await mk("cat@txstate.edu", "Cat Student");
  const ADMIN = await mk("ada@txstate.edu", "Ada Admin");
  const OWNER = await mk("root@txstate.edu", "Rory Root");
  const BIZ = await signup("shop@gmail.com", { full_name: "Sam Shop", account_type: "business", business_name: "Sam's Shop" });
  if (live) {
    await db.query("select public.admin_bootstrap_owner('root@txstate.edu')");
    await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'admin', $2)", [ADMIN, OWNER]);
  } else {
    await db.query("insert into public.staff_members (user_id, role) values ($1, 'admin')", [ADMIN]);
  }
  // Two campus admins (migration 72): one for the organization's campus, one for another.
  const CAM = await mk("cam@txstate.edu", "Cam Campus");
  const FAR = await mk("far@txstate.edu", "Far Campus");
  const ELSEWHERE = await val("select id from public.universities where id <> $1 order by name limit 1", [TX]);
  if (live) await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'campus_admin', $3), ($2, 'campus_admin', $3)", [CAM, FAR, OWNER]);
  else await db.query("insert into public.staff_members (user_id, role) values ($1, 'campus_admin'), ($2, 'campus_admin')", [CAM, FAR]);
  await db.query("insert into public.staff_campuses (user_id, university_id) values ($1, $2), ($3, $4)", [CAM, TX, FAR, ELSEWHERE]);
  for (const u of [...(live ? [OWNER] : []), ADMIN, CAM, FAR]) await as(u, () => val("select 1"), MFA);
  const annName = await val("select username from public.profiles where id = $1", [ANN]);
  const bobName = await val("select username from public.profiles where id = $1", [BOB]);
  const BASE = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/uploads/";
  const upload = async (owner, pathname) => { await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2, $3)", [pathname, owner, owner]); return BASE + pathname; };
  const ORG_META = {
    full_name: "Robotics Club", account_type: "organization", organization_name: "Robotics Club", organization_kind: "club",
    organization_about: "We build robots.", organization_website: "https://robots.example.edu", organization_phone: "512 555 0100",
    organization_address: "LBJ Student Center 4-1", organization_services: ["Workshops", "  Outreach  ", ""], organization_owner: "@" + annName,
    organization_university_id: TX,
  };

  // --- Sign-up ----------------------------------------------------------------------------------------------------
  await expectError(t("a student still signs up with a university address only"), () => mk("someone@gmail.com", "Some One"), "university email");
  const ORG = await expectOk(t("any address signs up as an organization: its own role, the campus it names, no listing alerts"), async () => {
    const id = await signup("txst.robotics@gmail.com", ORG_META);
    const p = await one(db.query("select role, university_id, full_name, notify_nearby_listings from public.profiles where id = $1", [id]));
    check(p.role === "organization" && p.university_id === TX && p.full_name === "Robotics Club" && p.notify_nearby_listings === false, JSON.stringify(p));
    return id;
  });
  const org = await expectOk(t("its details are kept on its organization: contact, place, services, the owner it named, unverified"), async () => {
    const o = await one(db.query("select * from public.organizations where account_id = $1", [ORG]));
    check(o && o.name === "Robotics Club" && o.kind === "club" && o.university_id === TX && o.verified === false, "row");
    check(o.contact_email === "txst.robotics@gmail.com" && o.phone === "512 555 0100" && o.address === "LBJ Student Center 4-1" && o.website === "https://robots.example.edu", "contact");
    check(JSON.stringify(o.services) === JSON.stringify(["Workshops", "Outreach"]), "services " + JSON.stringify(o.services));
    check(o.owner_id === ANN && o.owner_status === "invited" && o.owner_invited_at === null && o.created_by === null, "owner");
    check((await val("select count(*)::int from public.organization_members where organization_id = $1", [o.id])) === 0, "a member before anyone accepted");
    return o;
  });
  await expectOk(t("a sign-up that names nobody eligible (a business, an unknown name) still makes the account, with no owner"), async () => {
    const bizName = await val("select username from public.profiles where id = $1", [BIZ]);
    const a = await signup("chess@txstate.edu", { ...ORG_META, organization_name: "Chess Club", organization_owner: bizName });
    const b = await signup("drama@txstate.edu", { ...ORG_META, organization_name: "Drama Society", organization_owner: "nobody_at_all" });
    for (const id of [a, b]) check((await val("select owner_status from public.organizations where account_id = $1", [id])) === "none", "an owner was set");
  });
  const DUP = await expectOk(t("a name already taken on the campus leaves the account to finish its details, and tells it so there"), async () => {
    const id = await signup("robots2@txstate.edu", { ...ORG_META, organization_name: "robotics club", organization_university_id: undefined });
    check((await val("select count(*)::int from public.organizations where account_id = $1", [id])) === 0, "a second Robotics Club");
    const open = await asVal(id, "select public.organization_account_open()");
    check(open.organization === null && open.open === false && open.signup.name === "robotics club" && open.signup.owner === "@" + annName, JSON.stringify(open));
    return id;
  });
  await expectError(t("…the taken name is refused in words"), () => asVal(DUP, "select public.organization_account_save($1)", [JSON.stringify({ name: "Robotics Club" })]), "already has that name");
  await expectError(t("…a website must be https"), () => asVal(DUP, "select public.organization_account_save($1)", [JSON.stringify({ name: "Rocket Lab", website: "http://x.example" })]), "Check the details");
  await expectOk(t("…another name makes its organization, on the campus its address proves"), async () => {
    const id = await asVal(DUP, "select public.organization_account_save($1)", [JSON.stringify({ name: "Rocket Lab", kind: "department", description: "Rockets.", services: ["Tours"], phone: " 512 " })]);
    const o = await one(db.query("select * from public.organizations where id = $1", [id]));
    check(o.account_id === DUP && o.university_id === TX && o.kind === "department" && o.owner_status === "none" && o.verified === false && o.phone === "512", JSON.stringify(o));
    check((await val("select bio from public.profiles where id = $1", [DUP])) === "Rockets.", "the profile did not follow");
  });
  await expectOk(t("an address that proves no campus, naming none (or one closed to sign-ups), chooses its campus before its details are kept"), async () => {
    const closed = await val("select id from public.universities where email_domain is null limit 1");
    const id = await signup("kayak@outlook.com", { ...ORG_META, organization_name: "Kayak Club", organization_university_id: closed });
    check((await val("select university_id from public.profiles where id = $1", [id])) === null && (await val("select count(*)::int from public.organizations where account_id = $1", [id])) === 0, "kept without a campus");
    let refused = "";
    try { await asVal(id, "select public.organization_account_save($1)", [JSON.stringify({ name: "Kayak Club", university_id: closed })]); } catch (e) { refused = e.message; }
    check(refused.includes("Choose your campus"), "no campus was accepted: " + refused);
    const made = await asVal(id, "select public.organization_account_save($1)", [JSON.stringify({ name: "Kayak Club", university_id: TX })]);
    check((await val("select university_id from public.organizations where id = $1", [made])) === TX, "not on the chosen campus");
    await asVal(id, "select public.organization_account_save($1)", [JSON.stringify({ description: "Paddling.", university_id: closed })]);
    await as(id, () => db.query("update public.profiles set university_id = null where id = $1", [id]));
    check((await val("select university_id from public.profiles where id = $1", [id])) === TX, "the campus changed after the organization was made");
  });
  await expectError(t("a student cannot use the organization account's functions"), () => asVal(BOB, "select public.organization_account_save($1)", [JSON.stringify({ name: "Bob's Club" })]), "Only an organization account");
  await expectOk(t("a student's sign-up and a business's are what they were"), async () => {
    check((await val("select role from public.profiles where id = $1", [BOB])) === "student", "student");
    check((await val("select role from public.profiles where id = $1", [BIZ])) === "business_owner", "business");
    check((await asVal(BOB, "select public.organization_account_open()")) === null, "a student got an organization's answer");
  });

  // --- Closed until approved ----------------------------------------------------------------------------------------
  await db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [BOB, CAT]);
  await expectOk(t("a closed organization account reads nothing of the student side and writes nothing there"), async () => {
    check((await asVal(ORG, "select public.student_side_ok()")) === false, "student_side_ok");
    check((await asVal(ORG, "select count(*)::int from public.follows")) === 0, "it read follows");
    check((await asVal(BOB, "select count(*)::int from public.follows")) === 1, "a student lost follows");
  });
  await expectError(t("…it cannot follow anyone"), () => as(ORG, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [ORG, BOB])));
  await expectOk(t("its profile shows to itself, the owner it named and staff, and to no other student"), async () => {
    const sees = (uid, claims) => asVal(uid, "select count(*)::int from public.profiles where id = $1", [ORG], claims);
    check((await sees(ORG)) === 1, "itself");
    check((await sees(ANN)) === 1, "its owner");
    check((await sees(ADMIN, MFA)) === 1, "staff");
    check((await sees(BOB)) === 0, "another student saw it");
    const reads = (uid, claims) => asVal(uid, "select count(*)::int from public.organizations where account_id = $1", [ORG], claims);
    check((await reads(ORG)) === 1 && (await reads(ANN)) === 1 && (await reads(ADMIN, MFA)) === 1, "its organization is hidden from its own people");
    check((await reads(BOB)) === 0, "another student read its organization");
  });

  // --- The owner ----------------------------------------------------------------------------------------------------
  const invites = () => val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_owner_invite'", [ANN]);
  await expectOk(t("the owner is told when the account first signs in, once"), async () => {
    check((await invites()) === 0, "told at sign-up, before anyone confirmed the address");
    const open = await asVal(ORG, "select public.organization_account_open()");
    check(open.organization.id === org.id && open.owner.id === ANN && open.open === false, JSON.stringify(open));
    check((await invites()) === 1, "not told");
    await asVal(ORG, "select public.organization_account_open()");
    check((await invites()) === 1, "told twice");
  });
  await expectOk(t("a sign-up nobody confirmed tells no one"), async () => {
    const id = await signup("ghost@txstate.edu", { ...ORG_META, organization_name: "Ghost Club", organization_owner: bobName }, false);
    await asVal(id, "select public.organization_account_open()");
    check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_owner_invite'", [BOB])) === 0, "Bob was told");
  });
  await expectTs(t("staff cannot verify it before the owner accepted"), () => asVal(ADMIN, "select public.events_console_set_organization($1, true)", [org.id], MFA), "validation_failed");
  await expectError(t("nobody else answers the invitation"), () => asVal(BOB, "select public.organization_owner_respond($1, true)", [org.id]), "not available");
  await expectError(t("naming an owner needs a verified student or staff account"), () => asVal(ORG, "select public.organization_account_set_owner('nobody_at_all')"), "No verified student or staff");
  await expectOk(t("the account names someone else, who is told; the first is no longer its owner"), async () => {
    const r = await asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]);
    check(r.owner_status === "invited" && r.owner_id === BOB, JSON.stringify(r));
    check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_owner_invite'", [BOB])) === 1, "Bob was not told");
    await asVal(ORG, "select public.organization_account_set_owner($1)", ["@" + annName]);
    check((await val("select owner_id from public.organizations where id = $1", [org.id])) === ANN, "not Ann again");
  });
  await expectOk(t("the owner accepts: an owner among its people, and the account is told"), async () => {
    const r = await asVal(ANN, "select public.organization_owner_respond($1, true)", [org.id]);
    check(r.owner_status === "accepted", JSON.stringify(r));
    check((await val("select role from public.organization_members where organization_id = $1 and user_id = $2", [org.id, ANN])) === "owner", "not a member");
    check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_owner_accepted'", [ORG])) === 1, "the account was not told");
    check((await asVal(ORG, "select public.student_side_ok()")) === false, "open before staff verified it");
    check((await val("select public.verified_university($1)", [ORG])) === null, "a campus before staff verified it");
  });
  await expectError(t("an organization or a business is never a member of one"), () => db.query("insert into public.organization_members (organization_id, user_id) values ($1, $2)", [org.id, DUP]), "Only students");
  await expectError(t("the account cannot make itself verified or change its owner by writing the row"), async () => {
    await as(ORG, () => db.query("update public.organizations set verified = true, owner_id = $2, owner_status = 'accepted', account_id = $2 where id = $1", [org.id, BOB]));
    const o = await one(db.query("select verified, owner_id, account_id from public.organizations where id = $1", [org.id]));
    if (o.verified === false && o.owner_id === ANN && o.account_id === ORG) throw new Error("kept");
  }, "kept");

  // --- Approved -----------------------------------------------------------------------------------------------------
  await expectOk(t("staff verify it: the account is open, told, and its profile shows to students"), async () => {
    await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [org.id], MFA);
    check((await asVal(ORG, "select public.student_side_ok()")) === true, "still closed");
    check((await val("select public.verified_university($1)", [ORG])) === TX && (await val("select public.verified_university($1)", [BOB])) === TX, "the verified campus");
    check((await asVal(BOB, "select count(*)::int from public.profiles where id = $1", [ORG])) === 1, "hidden from students");
    check((await asVal(BOB, "select count(*)::int from public.organizations where id = $1", [org.id])) === 1, "its organization is hidden from students");
    check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = 'organization_review'", [ORG])) === 1, "not told");
    check((await asVal(ORG, "select (public.organization_account_open() ->> 'open')::boolean")) === true, "open");
    await as(ORG, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [ORG, BOB]));
    check((await asVal(ORG, "select count(*)::int from public.follows where follower_id = $1", [ORG])) === 1, "it cannot read follows");
  });
  await expectOk(t("the staff list shows the account, its address, its contact details and its owner"), async () => {
    const list = await asVal(ADMIN, "select public.events_console_organizations('{}'::jsonb)", [], MFA);
    const row = list.find((o) => o.id === org.id);
    check(row && row.account_email === "txst.robotics@gmail.com" && row.account_confirmed === true && row.owner_username === annName && row.owner_status === "accepted" && row.phone === "512 555 0100", JSON.stringify(row));
  });
  await expectError(t("a verified organization's name is staff's to change"), () => asVal(ORG, "select public.organization_account_save($1)", [JSON.stringify({ name: "Texas State University" })]), "changed by UniBuzz staff");

  // --- Orbit by address -----------------------------------------------------------------------------------------------
  const ORBIT = "reads Orbit and posts events";
  const POST = (await as(BOB, () => one(db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Welcome week!') returning id", [BOB])))).id;
  const COMMENT = (await as(BOB, () => one(db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($1, 'post', $2, 'See you there') returning id", [BOB, POST])))).id;
  await expectOk(t("registered with an address outside the university, an open organization reads Orbit"), async () => {
    const a = await asVal(ORG, "select public.organization_account_open()");
    check(a.open === true && a.orbit === false && a.email === "txst.robotics@gmail.com", JSON.stringify({ open: a.open, orbit: a.orbit, email: a.email }));
    check((await asVal(ORG, "select count(*)::int from public.feed_posts where id = $1", [POST])) === 1, "it cannot read a post");
    check((await asVal(ORG, "select count(*)::int from public.post_comments where id = $1", [COMMENT])) === 1, "it cannot read a comment");
    const list = await asVal(ADMIN, "select public.events_console_organizations('{}'::jsonb)", [], MFA);
    check(list.find((o) => o.id === org.id).account_orbit === false, "staff do not see that it only reads");
  });
  await expectError(t("…and posts nothing there"), () => as(ORG, () => db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Join us')", [ORG])), ORBIT);
  await expectError(t("…likes nothing"), () => as(ORG, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [POST, ORG])), ORBIT);
  await expectError(t("…comments on nothing"), () => as(ORG, () => db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($1, 'post', $2, 'Come by')", [ORG, POST])), ORBIT);
  await expectError(t("…and votes on no comment"), () => asVal(ORG, "select public.post_comment_vote($1, 1::smallint)", [COMMENT]), ORBIT);
  await expectOk(t("Stories and their likes carry the same guard"), async () => {
    const n = await val("select count(*)::int from pg_trigger where tgname in ('stories_block_organization_orbit', 'story_likes_block_organization_orbit', 'feed_posts_block_organization_orbit', 'post_likes_block_organization_orbit', 'post_comments_block_organization_orbit', 'post_comment_votes_block_organization_orbit')");
    check(n === 6, `${n} of 6 triggers`);
  });
  await expectOk(t("an address that is not confirmed, or of no university, counts for nothing; a student is never asked"), async () => {
    check((await val("select public.organization_orbit_ok($1)", [BOB])) === true && (await val("select public.organization_orbit_ok($1)", [BIZ])) === true, "someone who is not an organization was refused");
    await db.query("update auth.users set email = 'robotics@outlook.com', email_confirmed_at = now() where id = $1", [ORG]);
    check((await val("select public.organization_orbit_ok($1)", [ORG])) === false, "an Outlook address counted");
    await db.query("update auth.users set email = 'robotics@txstate.edu', email_confirmed_at = null where id = $1", [ORG]);
    check((await val("select public.organization_orbit_ok($1)", [ORG])) === false, "an unconfirmed university address counted");
  });
  await expectOk(t("its address changed to its campus's and confirmed, it posts, likes and comments like a student"), async () => {
    // Supabase Auth writes the new address to auth.users.email only once it is confirmed.
    await db.query("update auth.users set email = 'robotics@txstate.edu', email_confirmed_at = now() where id = $1", [ORG]);
    const a = await asVal(ORG, "select public.organization_account_open()");
    check(a.orbit === true && a.email === "robotics@txstate.edu", JSON.stringify({ orbit: a.orbit, email: a.email }));
    const mine = (await as(ORG, () => one(db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Join us on Thursday') returning id", [ORG])))).id;
    await as(ORG, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [POST, ORG]));
    await as(ORG, () => db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($1, 'post', $2, 'Come by')", [ORG, POST]));
    await asVal(ORG, "select public.post_comment_vote($1, 1::smallint)", [COMMENT]);
    check((await val("select count(*)::int from public.post_comment_votes where user_id = $1", [ORG])) === 1, "its vote was not kept");
    check((await asVal(BOB, "select count(*)::int from public.feed_posts where id = $1", [mine])) === 1, "a student does not see its post");
    const list = await asVal(ADMIN, "select public.events_console_organizations('{}'::jsonb)", [], MFA);
    check(list.find((o) => o.id === org.id).account_orbit === true, "staff do not see that it posts");
    await db.query("delete from public.post_comment_votes where user_id = $1", [ORG]);
    await db.query("delete from public.post_comments where user_id = $1", [ORG]);
    await db.query("delete from public.post_likes where user_id = $1", [ORG]);
    await db.query("delete from public.feed_posts where author_id = $1", [ORG]);
  });

  // --- A university address is kept -------------------------------------------------------------------------------------
  const KEPT = "university email can only change";
  const setEmail = (id, email) => db.query("update auth.users set email = $2 where id = $1", [id, email]);
  const emailOf = (id) => val("select email::text from auth.users where id = $1", [id]);
  const guards = () => val("select count(*)::int from pg_trigger where tgrelid = 'auth.users'::regclass and tgname like 'organization_email%'");
  await expectError(t("a university address never goes back to another kind: the database refuses it, whoever asks"), () => setEmail(ORG, "txst.robotics@gmail.com"), KEPT);
  await expectOk(t("…nor to another university's address, which proves another campus"), async () => {
    const was = await val("select email_domain from public.universities where id = $1", [ELSEWHERE]);
    const domain = was ?? "elsewhere.example.edu";
    if (!was) await db.query("update public.universities set email_domain = $2 where id = $1", [ELSEWHERE, domain]);
    let refused = "";
    try { await setEmail(ORG, `robotics@${domain}`); } catch (e) { refused = e.message; }
    if (!was) await db.query("update public.universities set email_domain = null where id = $1", [ELSEWHERE]);
    check(refused.includes(KEPT), refused || "another university's address was taken");
  });
  await expectOk(t("…it is still its university address, and still posts"), async () => {
    const a = await asVal(ORG, "select public.organization_account_open()");
    check(a.email === "robotics@txstate.edu" && a.orbit === true, JSON.stringify({ email: a.email, orbit: a.orbit }));
  });
  await expectOk(t("…and it changes to another address at its own campus"), async () => {
    await setEmail(ORG, "robots@txstate.edu");
    check((await asVal(ORG, "select (public.organization_account_open() ->> 'orbit')::boolean")) === true, "the new university address does not post");
    await setEmail(ORG, "robotics@txstate.edu");
  });
  await expectOk(t(live ? "the address Supabase Auth holds until its codes are entered is refused as early" : "a project without Auth's pending-address column gets the one guard"), async () => {
    check((await guards()) === (live ? 2 : 1), `${await guards()} guards on auth.users`);
    if (!live) return;
    let refused = "";
    try { await db.query("update auth.users set email_change = 'txst.robotics@gmail.com' where id = $1", [ORG]); } catch (e) { refused = e.message; }
    check(refused.includes(KEPT) && (await val("select email_change from auth.users where id = $1", [ORG])) === "", refused || "an outside address was kept waiting for its code");
    // An address at its own campus waits for its codes, then takes the place of the old one, as Auth does it.
    await db.query("update auth.users set email_change = 'robots@txstate.edu' where id = $1", [ORG]);
    await db.query("update auth.users set email = email_change, email_change = '' where id = $1", [ORG]);
    check((await emailOf(ORG)) === "robots@txstate.edu", "the pending university address was not taken");
    await setEmail(ORG, "robotics@txstate.edu");
  });
  await expectOk(t("the database's owner puts an address back by hand, for that transaction alone"), async () => {
    // The rest of this suite runs with the address the account signed up with: reading again.
    await db.exec(`begin; select set_config('app.organization_email', 'on', true); update auth.users set email = 'txst.robotics@gmail.com' where id = '${ORG}'; commit;`);
    const a = await asVal(ORG, "select public.organization_account_open()");
    check(a.email === "txst.robotics@gmail.com" && a.orbit === false, JSON.stringify({ email: a.email, orbit: a.orbit }));
    // The setting ended with its transaction: the rule holds again for an account that has a university address.
    let refused = "";
    try { await setEmail(DUP, "rockets@gmail.com"); } catch (e) { refused = e.message; }
    check(refused.includes(KEPT) && (await emailOf(DUP)) === "robots2@txstate.edu", refused || "the setting outlived its transaction");
  });
  await expectOk(t("an outside address is not held: it changes to another outside one, and still only reads"), async () => {
    await setEmail(ORG, "robotics.club@outlook.com");
    check((await val("select public.organization_orbit_ok($1)", [ORG])) === false, "an Outlook address posts");
    if (live) {
      // …and asks for a university one the way Auth does: pending first, in force once the codes are entered.
      await db.query("update auth.users set email_change = 'robotics@txstate.edu' where id = $1", [ORG]);
      check((await val("select public.organization_orbit_ok($1)", [ORG])) === false, "an address nobody confirmed yet posts");
      await db.query("update auth.users set email_change = '' where id = $1", [ORG]);
    }
    await setEmail(ORG, "txst.robotics@gmail.com");
  });
  await expectOk(t("a student's and a business's addresses are not this rule's"), async () => {
    await setEmail(BIZ, "shop2@gmail.com");
    await setEmail(BIZ, "shop@gmail.com");
    await setEmail(CAT, "cat2@txstate.edu");
    await setEmail(CAT, "cat@txstate.edu");
  });

  // --- Handing the account over: two people agree ------------------------------------------------------------------------
  const catName = await val("select username from public.profiles where id = $1", [CAT]);
  const adminName = await val("select username from public.profiles where id = $1", [ADMIN]);
  // The hour between two requests to hand over has its own clock, apart from the owner's first invitation.
  const hourPassed = (id = org.id) => db.query("update public.organization_handover_asks set asked_at = now() - interval '2 hours' where organization_id = $1", [id]);
  const askedAgo = (interval, id = org.id) => db.query(`update public.organization_handover_asks set asked_at = now() - interval '${interval}' where organization_id = $1`, [id]);
  const told = (who, event) => val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = $2", [who, event]);
  const ownedBy = async (who) => {
    const o = await one(db.query("select owner_id, owner_status, verified from public.organizations where id = $1", [org.id]));
    return o.owner_id === who && o.owner_status === "accepted" && o.verified === true;
  };
  const people = async () => (await db.query("select user_id, role from public.organization_members where organization_id = $1", [org.id])).rows;
  const onlyOwner = async (who) => { const m = await people(); return m.length === 1 && m[0].user_id === who && m[0].role === "owner"; };
  const waiting = () => one(db.query("select user_id, accepted_at is not null as accepted, released_at is not null as released, released_by from public.organization_handovers where organization_id = $1", [org.id]));
  const none = async () => (await val("select count(*)::int from public.organization_handovers")) === 0;
  /** The account asks someone, an hour after its last request. */
  const ask = async (name) => { await hourPassed(); return asVal(ORG, "select public.organization_account_set_owner($1)", [name]); };
  const answerAs = (who, accept) => asVal(who, "select public.organization_handover_respond($1, $2)", [org.id, accept]);
  const mine = (who) => asVal(who, "select public.organization_handovers_mine()");
  const staffAnswer = (who, approve, note = null, claims = MFA) => asVal(who, "select public.events_console_handover($1, $2, $3)", [org.id, approve, note], claims);
  const refusal = async (fn) => { try { await fn(); return ""; } catch (e) { return e.message; } };

  await expectOk(t("a verified organization asks someone to take its account over: its owner stays, and both people are asked"), async () => {
    const r = await ask(bobName);
    check(r.owner_id === ANN && r.owner_status === "accepted" && r.next_owner_id === BOB, JSON.stringify(r));
    check(await ownedBy(ANN), "the owner changed");
    check((await asVal(ORG, "select public.student_side_ok()")) === true, "the account closed");
    check((await told(BOB, "organization_handover_invite")) === 1 && (await told(ANN, "organization_handover_started")) === 1, "not both asked");
    const again = await asVal(ORG, "select public.organization_account_set_owner($1)", ["@" + bobName]);
    check(again.next_owner_id === BOB && (await told(BOB, "organization_handover_invite")) === 1, "asked twice");
    const a = await asVal(ORG, "select public.organization_account_open()");
    check(a.next_owner?.username === bobName && a.next_owner.accepted === false && a.next_owner.released === false && a.owner?.username === annName, JSON.stringify({ next: a.next_owner, owner: a.owner }));
    const row = (await asVal(ADMIN, "select public.events_console_organizations('{}'::jsonb)", [], MFA)).find((x) => x.id === org.id);
    check(row.next_owner_username === bobName && row.handover_accepted === false && row.handover_released === false, "staff do not see who was asked, or who agreed");
    const listed = await asVal(ADMIN, "select public.events_console_organizations($1::jsonb)", [JSON.stringify({ handover: true })], MFA);
    check(listed.length === 1 && listed[0].id === org.id, `the list of hand-overs has ${listed.length}`);
    const rest = await asVal(ADMIN, "select public.events_console_organizations($1::jsonb)", [JSON.stringify({ handover: false })], MFA);
    check(rest.length > 0 && !rest.some((x) => x.id === org.id), "listed among those with none");
  });
  await expectError(t("…one person an hour"), () => asVal(ORG, "select public.organization_account_set_owner($1)", [catName]), "less than an hour ago");
  await expectError(t("…never the owner it has"), () => ask(annName), "already runs this account");
  await expectError(t("…never a business or an organization"), () => asVal(ORG, "select public.organization_account_set_owner($1)", ["sam-shop-no-such-name"]), "No verified student or staff account");
  await expectOk(t("the request is read by its two people alone, each on their own side"), async () => {
    const bob = await mine(BOB);
    check(bob.length === 1 && bob[0].id === org.id && bob[0].name === "Robotics Club" && bob[0].side === "incoming" && bob[0].accepted === false && bob[0].released === false, JSON.stringify(bob));
    const ann = await mine(ANN);
    check(ann.length === 1 && ann[0].id === org.id && ann[0].side === "current" && ann[0].next_owner?.username === bobName, JSON.stringify(ann));
    check((await mine(CAT)).length === 0 && (await mine(ORG)).length === 0, "someone else reads it");
    for (const who of [BOB, ANN, CAT, ORG]) {
      let refused = false;
      try { await as(who, () => db.query("select count(*) from public.organization_handovers")); } catch { refused = true; }
      check(refused, "the table is open to the API");
    }
  });
  await expectError(t("nobody else answers it"), () => answerAs(CAT, true), "not available");
  await expectError(t("…least of all the organization's own login, which can agree for neither side"), () => answerAs(ORG, true), "not available");
  await expectError(t("…and the owner's invitation is no way around it"), () => asVal(BOB, "select public.organization_owner_respond($1, true)", [org.id]), "not available");
  await expectOk(t("the person asked accepts: nothing changes on that answer alone, and the account is told whose is awaited"), async () => {
    const r = await answerAs(BOB, true);
    check(r.status === "waiting_current" && r.side === "incoming", JSON.stringify(r));
    check((await ownedBy(ANN)) && (await onlyOwner(ANN)), "handed over on one answer");
    check((await told(ORG, "organization_handover_waiting")) === 1, "the account was not told");
    const w = await waiting();
    check(w.accepted === true && w.released === false && w.released_by === null, JSON.stringify(w));
    const next = await asVal(ORG, "select public.organization_account_open() -> 'next_owner'");
    check(next.accepted === true && next.released === false, JSON.stringify(next));
    check((await mine(ANN))[0].accepted === true, "the owner does not see that the other accepted");
    check((await answerAs(BOB, true)).status === "waiting_current" && (await ownedBy(ANN)), "accepting twice handed it over");
  });
  await expectOk(t("the account takes it back, even after one of them agreed: nothing is left to answer"), async () => {
    const r = await asVal(ORG, "select public.organization_account_set_owner('')");
    check(r.next_owner_id === null && r.owner_id === ANN, JSON.stringify(r));
    for (const who of [BOB, ANN]) {
      check((await mine(who)).length === 0, "still asked");
      const said = await refusal(() => answerAs(who, true));
      check(said.includes("not available"), said || "answered a hand-over that was taken back");
    }
    check((await ownedBy(ANN)) && (await none()), "the owner changed, or something is still pending");
  });
  await expectOk(t("the person asked declines: everything stays, and the account is told"), async () => {
    await ask(bobName);
    const r = await answerAs(BOB, false);
    check(r.status === "declined" && r.side === "incoming" && (await ownedBy(ANN)), JSON.stringify(r));
    check((await told(ORG, "organization_handover_declined")) === 1 && (await none()), "not told, or still pending");
    check((await mine(ANN)).length === 0, "the owner is still asked");
  });
  await expectOk(t("the owner in place declines: the account stays theirs whatever the other answered, and both are told"), async () => {
    await ask(bobName);
    await answerAs(BOB, true);
    const r = await answerAs(ANN, false);
    check(r.status === "declined" && r.side === "current" && (await ownedBy(ANN)) && (await onlyOwner(ANN)), JSON.stringify(r));
    check((await none()) && (await told(ORG, "organization_handover_declined")) === 1 && (await told(BOB, "organization_handover_off")) === 1, "still pending, or the account or the person asked was not told");
  });
  await expectOk(t("the owner in place agrees first: still nothing changes"), async () => {
    await ask(bobName);
    const r = await answerAs(ANN, true);
    check(r.status === "waiting_incoming" && r.side === "current" && (await ownedBy(ANN)), JSON.stringify(r));
    const w = await waiting();
    check(w.accepted === false && w.released === true && w.released_by === ANN, JSON.stringify(w));
    check((await mine(BOB))[0].released === true, "the person asked does not see that the owner agreed");
  });
  await expectOk(t("…then the person asked accepts: they are the owner, shown in the other's place; the organization stays verified and open"), async () => {
    const r = await answerAs(BOB, true);
    check(r.status === "handed_over" && r.side === "incoming" && (await ownedBy(BOB)), JSON.stringify(r));
    check(await onlyOwner(BOB), JSON.stringify(await people()));
    check((await asVal(ORG, "select public.student_side_ok()")) === true, "the account closed");
    check((await asVal(ORG, "select public.organization_account_open() -> 'owner' ->> 'username'")) === bobName, "the profile still names the owner before");
    check((await told(ORG, "organization_handover_accepted")) === 1 && (await told(ANN, "organization_handover_done")) === 1 && (await told(BOB, "organization_handover_yours")) === 1, "one of the three was not told");
    check((await none()) && (await mine(ANN)).length === 0 && (await mine(BOB)).length === 0, "still pending");
  });
  await expectOk(t("an agreement is for the person named: asking someone else starts over"), async () => {
    await ask(annName); // Bob is the owner now.
    await answerAs(BOB, true);
    await ask(catName);
    const w = await waiting();
    check(w.user_id === CAT && w.accepted === false && w.released === false && w.released_by === null, JSON.stringify(w));
    const r = await answerAs(CAT, true);
    check(r.status === "waiting_current" && (await ownedBy(BOB)), "Cat took the account on Bob's agreement to Ann: " + JSON.stringify(r));
    check((await mine(ANN)).length === 0, "Ann is still asked");
    await answerAs(BOB, false);
    check(await none(), "still pending");
  });

  // Staff, in place of an owner who cannot be reached.
  await expectTs(t("staff have nothing to agree to when no hand-over waits"), () => staffAnswer(ADMIN, true), "validation_failed");
  await expectOk(t("staff agree in place of an owner who cannot be reached: it is recorded, and still waits for the person asked"), async () => {
    await ask(annName);
    const r = await staffAnswer(ADMIN, true, "  The owner graduated in May.  ");
    check(r.status === "waiting_incoming" && r.id === org.id && (await ownedBy(BOB)), JSON.stringify(r));
    const w = await waiting();
    check(w.released === true && w.released_by === ADMIN && w.accepted === false, JSON.stringify(w));
    const a = await one(db.query("select actor_role, target_type, target_id, reason, metadata from public.audit_log where actor_id = $1 and action = 'organization.handover_approve'", [ADMIN]));
    check(a && a.target_type === "organization" && a.target_id === org.id && a.reason === "The owner graduated in May." && a.metadata.asked === ANN && a.metadata.owner === BOB && a.metadata.result === "waiting_incoming", JSON.stringify(a));
  });
  await expectOk(t("…and happens once they accept"), async () => {
    const r = await answerAs(ANN, true);
    check(r.status === "handed_over" && (await ownedBy(ANN)) && (await onlyOwner(ANN)), JSON.stringify(r));
    check((await told(BOB, "organization_handover_done")) === 1 && (await none()), "the owner before was not told, or it is still pending");
  });
  await expectOk(t("a student, the organization and staff without their second factor are no one to agree"), async () => {
    await ask(bobName);
    await answerAs(BOB, true);
    for (const [who, claims] of [[CAT, {}], [BOB, {}], [ORG, {}], [ADMIN, { aal: "aal1" }]]) {
      const said = await refusal(() => staffAnswer(who, true, null, claims));
      check(said.includes("ts:") && (await ownedBy(ANN)), said || "someone who is not staff agreed for the owner");
    }
    check((await waiting()).released === false, "an agreement was recorded");
  });
  await expectOk(t("a campus admin agrees for their own campus, never for another"), async () => {
    const said = await refusal(() => staffAnswer(FAR, true));
    check(said.includes("ts:not_found:") && (await ownedBy(ANN)) && (await waiting()).released === false, said || "another campus's admin agreed");
    const r = await staffAnswer(CAM, true);
    check(r.status === "handed_over" && (await ownedBy(BOB)) && (await onlyOwner(BOB)), JSON.stringify(r));
    check((await val("select actor_role from public.audit_log where actor_id = $1 and action = 'organization.handover_approve'", [CAM])) === "campus_admin", "the recorded role");
  });
  await expectOk(t("staff never agree to a hand-over that names themselves: the owner, or a colleague, does"), async () => {
    await ask(adminName);
    check((await answerAs(ADMIN, true)).status === "waiting_current", "the member of staff could not accept as the person asked");
    const said = await refusal(() => staffAnswer(ADMIN, true));
    check(said.includes("ts:validation_failed:") && said.includes("names you") && (await ownedBy(BOB)), said || "a member of staff handed an account to themselves");
    const r = await staffAnswer(CAM, true);
    check(r.status === "handed_over" && (await ownedBy(ADMIN)), JSON.stringify(r));
  });
  await expectOk(t("staff end a hand-over: nothing changes, both are told, and it is recorded"), async () => {
    await ask(annName);
    await answerAs(ANN, true);
    const r = await staffAnswer(ADMIN, false, "Not the club's officer.");
    check(r.status === "declined" && (await ownedBy(ADMIN)) && (await none()), JSON.stringify(r));
    check((await told(ORG, "organization_handover_declined")) === 1 && (await told(ANN, "organization_handover_off")) === 1, "the account or the person asked was not told");
    check((await val("select count(*)::int from public.audit_log where actor_id = $1 and action = 'organization.handover_refuse' and reason = 'Not the club''s officer.'", [ADMIN])) === 1, "not recorded");
  });
  await expectOk(t("…and the account goes back to its first owner, both agreeing (for the checks below)"), async () => {
    await ask(annName);
    await answerAs(ANN, true);
    const r = await answerAs(ADMIN, true);
    check(r.status === "handed_over" && r.side === "current" && (await ownedBy(ANN)) && (await onlyOwner(ANN)), JSON.stringify(r));
  });
  // The hour's own clock. On staging (2026-12-16) a new organization was told it had asked "less than an hour ago" when
  // it had asked nobody: the hour was counted from its owner's first invitation.
  await expectOk(t("the owner's invitation is no hand-over: an organization whose owner was asked a minute ago asks at once"), async () => {
    await hourPassed();
    await db.query("update public.organizations set owner_invited_at = now() - interval '1 minute' where id = $1", [org.id]);
    const invited = await val("select owner_invited_at::text from public.organizations where id = $1", [org.id]);
    const r = await asVal(ORG, "select public.organization_account_set_owner($1)", [catName]);
    check(r.next_owner_id === CAT && (await waiting()).user_id === CAT, JSON.stringify(r));
    check((await val("select owner_invited_at::text from public.organizations where id = $1", [org.id])) === invited, "a request to hand over moved the owner's invitation");
    check((await val("select count(*)::int from public.organization_handover_asks where organization_id = $1 and asked_at > now() - interval '1 minute'", [org.id])) === 1, "the request was not counted");
  });
  await expectOk(t("…the hour runs from the request whatever became of it: taken back, declined, or ended by staff"), async () => {
    await asVal(ORG, "select public.organization_account_set_owner('')");
    let said = await refusal(() => asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]));
    check(said.includes("less than an hour ago") && (await none()), said || "taking a request back started the hour again");
    await ask(catName);
    await answerAs(CAT, false);
    said = await refusal(() => asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]));
    check(said.includes("less than an hour ago") && (await none()), said || "a decline started the hour again");
    await ask(catName);
    await staffAnswer(ADMIN, false, "Asked for by mistake.");
    said = await refusal(() => asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]));
    check(said.includes("less than an hour ago") && (await none()), said || "staff ending a request started the hour again");
  });
  await expectOk(t("…an hour is an hour: refused at 59 minutes, taken at 61"), async () => {
    await askedAgo("59 minutes");
    const said = await refusal(() => asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]));
    check(said.includes("less than an hour ago"), said || "asked twice inside an hour");
    await askedAgo("61 minutes");
    const r = await asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]);
    check(r.next_owner_id === BOB && (await ownedBy(ANN)), JSON.stringify(r));
    await asVal(ORG, "select public.organization_account_set_owner('')");
    check(await none(), "a request was left waiting");
  });
  await expectOk(t("…its clock is one row an organization, and nobody reads it through the API"), async () => {
    check((await val("select count(*)::int from public.organization_handover_asks where organization_id = $1", [org.id])) === 1, "more than one row, or none");
    for (const who of [ORG, ANN, BOB, CAT]) {
      let refused = false;
      try { await as(who, () => db.query("select count(*) from public.organization_handover_asks")); } catch { refused = true; }
      check(refused, "the clock is open to the API");
    }
  });
  await expectOk(t("its words, picture, hours and services are its own, and its profile follows; the profile cannot say otherwise"), async () => {
    const pic = await upload(ORG, `organizations/${ORG}/logo.jpg`);
    const hours = { timezone: "America/Chicago", week: { mon: [{ open: "09:00", close: "17:00" }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] }, special: [] };
    await asVal(ORG, "select public.organization_account_save($1)", [JSON.stringify({ description: "Robots, weekly.", avatar_url: pic, hours, services: ["Workshops"] })]);
    const p = await one(db.query("select full_name, bio, avatar_url from public.profiles where id = $1", [ORG]));
    check(p.full_name === "Robotics Club" && p.bio === "Robots, weekly." && p.avatar_url === pic, JSON.stringify(p));
    await as(ORG, () => db.query("update public.profiles set full_name = 'Texas State University', bio = 'Official', notify_nearby_listings = true where id = $1", [ORG]));
    const q = await one(db.query("select full_name, bio, notify_nearby_listings from public.profiles where id = $1", [ORG]));
    check(q.full_name === "Robotics Club" && q.bio === "Robots, weekly." && q.notify_nearby_listings === false, JSON.stringify(q));
    check((await val("select hours -> 'week' -> 'mon' -> 0 ->> 'open' from public.organizations where id = $1", [org.id])) === "09:00", "hours");
  });
  await expectError(t("hours must be valid"), () => asVal(ORG, "select public.organization_account_save($1)", [JSON.stringify({ hours: { timezone: "Mars/Phobos" } })]), "Check the details");

  // --- Kept out of the listings, classes, and other people's inboxes ------------------------------------------------------
  await as(BOB, () => db.query("insert into public.items (seller_id, title, price, category) values ($1, 'A desk', 20, 'furniture')", [BOB]));
  await db.query("update public.profiles set classes_visibility = 'public' where id = $1", [BOB]);
  await as(BOB, () => db.query("insert into public.profile_classes (user_id, term, code, title) values ($1, 'Fall 2026', 'CS 1428', 'Foundations')", [BOB]));
  await expectOk(t("an open organization sees no listing and no class; students still do"), async () => {
    check((await asVal(CAT, "select count(*)::int from public.items")) === 1, "a student lost the item");
    check((await asVal(ORG, "select count(*)::int from public.items")) === 0, "it saw an item");
    check((await asVal(CAT, "select count(*)::int from public.profile_classes where user_id = $1", [BOB])) === 1, "a student lost the class");
    check((await asVal(ORG, "select count(*)::int from public.profile_classes where user_id = $1", [BOB])) === 0, "it saw a class");
    check((await asVal(ORG, "select count(*)::int from public.apartments")) === 0 && (await asVal(ORG, "select count(*)::int from public.roommate_posts")) === 0, "housing");
  });
  await expectError(t("…and posts none"), () => as(ORG, () => db.query("insert into public.items (seller_id, title, price, category) values ($1, 'A robot', 5, 'electronics')", [ORG])), "do not use listings");
  await expectOk(t("…it saves a post like anyone, and no listing"), async () => {
    const post = (await as(BOB, () => one(db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Robot night was great.') returning id", [BOB])))).id;
    await as(ORG, () => db.query("insert into public.saved_listings (user_id, target_type, target_id) values ($1, 'post', $2)", [ORG, post]));
    check((await asVal(ORG, "select count(*)::int from public.saved_listings where user_id = $1", [ORG])) === 1, "it cannot read its saved post");
    const item = await val("select id from public.items limit 1");
    let refused = "";
    try { await as(ORG, () => db.query("insert into public.saved_listings (user_id, target_type, target_id) values ($1, 'item', $2)", [ORG, item])); } catch (e) { refused = e.message; }
    check(refused.includes("do not use listings"), `saving an item: ${refused || "no error"}`);
  });
  await expectError(t("…and adds no class (so joins no course chat)"), () => as(ORG, () => db.query("insert into public.profile_classes (user_id, term, code, title) values ($1, 'Fall 2026', 'CS 1428', 'x')", [ORG])), "do not use listings");
  await expectError(t("an organization opens no conversation"), () => asVal(ORG, "select public.get_or_create_direct_conversation($1)", [BOB]), "reply to people who message them first");
  await expectError(t("…and no group"), () => asVal(ORG, "select public.create_group_conversation('Robots', $1)", [[BOB, CAT]]), "reply to people who message them first");
  await expectOk(t("a student writes to it first, and it answers"), async () => {
    const chat = await asVal(BOB, "select public.get_or_create_direct_conversation($1)", [ORG]);
    await as(BOB, () => db.query("insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'When do you meet?')", [chat, BOB]));
    await as(ORG, () => db.query("insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Thursdays at 6.')", [chat, ORG]));
    check((await asVal(BOB, "select count(*)::int from public.messages where conversation_id = $1", [chat])) === 2, "the answer is missing");
  });
  await expectOk(t("nobody puts it in a group: the group is made without it"), async () => {
    const group = await asVal(BOB, "select public.create_group_conversation('Study', $1)", [[CAT, ORG]]);
    const members = (await db.query("select user_id from public.conversation_members where conversation_id = $1", [group])).rows.map((r) => r.user_id);
    check(members.length === 2 && !members.includes(ORG), JSON.stringify(members));
    await asVal(BOB, "select public.add_group_members($1, $2)", [group, [ORG]]);
    check((await val("select count(*)::int from public.conversation_members where conversation_id = $1", [group])) === 2, "added later");
  });

  // --- Events -------------------------------------------------------------------------------------------------------
  const EV = "insert into public.events (title, starts_at, source, organization_id, university_id) values ($1, now() + interval '3 days', 'organization', $2, $3) returning *";
  const orgEvent = await expectOk(t("an organization account's event is its organization's: official, scheduled, with no author"), async () => {
    const e = await as(ORG, () => one(db.query(EV, ["Robot night", null, null])));
    check(e.source === "organization" && e.organization_id === org.id && e.status === "scheduled" && e.author_id === null && e.university_id === TX, JSON.stringify(e));
    return e;
  });
  const bobEvent = await expectOk(t("a student's event is their own: unofficial, on their verified campus, visible at once"), async () => {
    const e = await as(BOB, () => one(db.query(EV, ["Board games in the quad", null, null])));
    check(e.source === "student" && e.organization_id === null && e.author_id === BOB && e.status === "scheduled" && e.university_id === TX, JSON.stringify(e));
    check((await asVal(CAT, "select count(*)::int from public.events where id = $1", [e.id])) === 1, "another student cannot see it");
    return e;
  });
  await expectError(t("a student cannot post for an organization they are not in"), () => as(BOB, () => db.query(EV, ["Fake robot night", org.id, null])), "row-level security");
  await expectError(t("a business account posts no event"), () => as(BIZ, () => db.query(EV, ["Sale", null, null])));
  await expectError(t("a closed organization account posts no event"), () => as(DUP, () => db.query(EV, ["Launch", null, null])), "row-level security");
  await expectOk(t("an organization that only reads Orbit still likes and comments on events, and hearts a comment there"), async () => {
    check((await asVal(ORG, "select (public.organization_account_open() ->> 'orbit')::boolean")) === false, "it posts on Orbit here");
    await as(ORG, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('event', $1, $2)", [bobEvent.id, ORG]));
    const c = (await as(ORG, () => one(db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($1, 'event', $2, 'We will be there') returning id", [ORG, bobEvent.id])))).id;
    await asVal(ORG, "select public.post_comment_vote($1, 1::smallint)", [c]);
    await db.query("delete from public.post_comments where id = $1", [c]);
    await db.query("delete from public.post_likes where user_id = $1", [ORG]);
  });
  await expectOk(t("the author edits and cancels their event; nobody else does; it never becomes an organization's"), async () => {
    await as(BOB, () => db.query("update public.events set title = 'Board games, quad', status = 'cancelled', organization_id = $2, source = 'feed' where id = $1", [bobEvent.id, org.id]));
    const e = await one(db.query("select title, status, source, organization_id, author_id from public.events where id = $1", [bobEvent.id]));
    check(e.title === "Board games, quad" && e.status === "cancelled" && e.source === "student" && e.organization_id === null && e.author_id === BOB, JSON.stringify(e));
    await as(CAT, () => db.query("update public.events set title = 'Mine now' where id = $1", [bobEvent.id]));
    await as(CAT, () => db.query("delete from public.events where id = $1", [bobEvent.id]));
    check((await val("select title from public.events where id = $1", [bobEvent.id])) === "Board games, quad", "someone else changed it");
    await as(BOB, () => db.query("update public.events set status = 'scheduled' where id = $1", [bobEvent.id]));
  });
  await expectOk(t("a student's event does not show across a block"), async () => {
    await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [CAT, BOB]);
    check((await asVal(CAT, "select count(*)::int from public.events where id = $1", [bobEvent.id])) === 0, "shown across a block");
    check((await asVal(CAT, "select count(*)::int from public.events where id = $1", [orgEvent.id])) === 1, "the organization's event went too");
    await db.query("delete from public.blocks where blocker_id = $1", [CAT]);
  });
  await expectError(t("five events a day, not six"), async () => {
    for (let i = 0; i < 5; i++) await as(BOB, () => db.query(EV, [`Event ${i}`, null, null]));
  }, "five events today");
  await expectOk(t("the staff list says who posted a student's event"), async () => {
    const list = await asVal(ADMIN, "select public.events_console_events($1)", [JSON.stringify({ source: "student" })], MFA);
    check(list.total === 5 && list.items.every((e) => e.author_username === bobName), JSON.stringify(list.items[0]));
  });

  // --- Reports ------------------------------------------------------------------------------------------------------
  await expectOk(t("an event is reported like a post, and filed for staff"), async () => {
    await as(CAT, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'event', $2, 'spam')", [CAT, bobEvent.id]));
    const r = await one(db.query("select queue_id, university_id from public.reports where reporter_id = $1 and target_type = 'event'", [CAT]));
    check(r && r.queue_id !== null && r.university_id === TX, JSON.stringify(r));
    check((await val("select public.ts_author_of('event', $1)", [bobEvent.id])) === BOB && (await val("select public.ts_author_of('event', $1)", [orgEvent.id])) === ORG, "author");
  });
  await expectError(t("nobody reports their own event"), () => as(BOB, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'event', $2, 'spam')", [BOB, bobEvent.id])), "own content");
  await expectOk(t("staff removing a reported event hides it; restoring schedules it again"), async () => {
    await db.query("select public.ts_set_content_status('event', $1, 'removed')", [bobEvent.id]);
    check((await val("select status from public.events where id = $1", [bobEvent.id])) === "hidden", "not hidden");
    check((await asVal(CAT, "select count(*)::int from public.events where id = $1", [bobEvent.id])) === 0, "still shown");
    await as(BOB, () => db.query("update public.events set status = 'scheduled' where id = $1", [bobEvent.id]));
    check((await val("select status from public.events where id = $1", [bobEvent.id])) === "hidden", "its author un-hid it");
    await db.query("select public.ts_set_content_status('event', $1, 'active')", [bobEvent.id]);
    check((await val("select status from public.events where id = $1", [bobEvent.id])) === "scheduled", "not restored");
  });

  // --- Organizations students made before -----------------------------------------------------------------------------
  await expectOk(t("a student-made organization still works: its maker answers for it, and the next owner after them"), async () => {
    const o = await as(CAT, () => one(db.query("insert into public.organizations (name, university_id) values ('Film Club', $1) returning *", [TX])));
    check(o.account_id === null && o.owner_id === CAT && o.owner_status === "accepted" && o.created_by === CAT, JSON.stringify(o));
    await as(CAT, () => db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'owner')", [o.id, BOB]));
    await as(CAT, () => db.query("delete from public.organization_members where organization_id = $1 and user_id = $2", [o.id, CAT]));
    check((await val("select owner_id from public.organizations where id = $1", [o.id])) === BOB, "the owner shown did not move on");
    await expectError(t("…and its last owner cannot leave"), () => as(BOB, () => db.query("delete from public.organization_members where organization_id = $1 and user_id = $2", [o.id, BOB])), "at least one owner");
  });

  // --- What it posted goes with its profile ---------------------------------------------------------------------------
  // The account is open and, for these writes, on its campus's address (put back by hand right after, as above): a
  // post, a Reel, a comment and a like on Bob's post, a Story. (The Story is written as the database's owner: its
  // photo would have to be an upload, which is not this rule's.)
  await setEmail(ORG, "robotics@txstate.edu");
  const orgPost = (await as(ORG, () => one(db.query("insert into public.feed_posts (author_id, kind, body) values ($1, 'post', 'Robot night is on Thursday') returning id", [ORG])))).id;
  const orgReel = (await as(ORG, () => one(db.query("insert into public.feed_posts (author_id, kind, body, videos) values ($1, 'reel', 'Robot demo', $2::jsonb) returning id", [ORG, REEL_VIDEO])))).id;
  const orgComment = (await as(ORG, () => one(db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($1, 'post', $2, 'Come by') returning id", [ORG, POST])))).id;
  await as(ORG, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [POST, ORG]));
  await db.query("update public.profiles set liked_visibility = 'public' where id = $1", [ORG]);
  await db.exec(`begin; select set_config('app.organization_email', 'on', true); update auth.users set email = 'txst.robotics@gmail.com' where id = '${ORG}'; commit;`);
  const orgStory = (await one(db.query("insert into public.stories (author_id, kind, image_url) values ($1, 'photo', 'https://x.example/robots.jpg') returning id", [ORG]))).id;
  /** What `who` reads of the organization's: its post, its comment, its Story, its name under Bob's post, its Liked list, its Reel in the Reels feed. */
  const readsOf = async (who, claims = {}) => [
    await asVal(who, "select count(*)::int from public.feed_posts where id = $1", [orgPost], claims),
    await asVal(who, "select count(*)::int from public.post_comments where id = $1", [orgComment], claims),
    await asVal(who, "select count(*)::int from public.stories where id = $1", [orgStory], claims),
    await asVal(who, "select count(*)::int from public.post_likers_many('post', $1::uuid[], 10) where user_id = $2", [[POST], ORG], claims),
    (await asVal(who, "select public.can_view_profile_section($1, 'liked')", [ORG], claims)) ? 1 : 0,
    await asVal(who, "select count(*)::int from public.reels_feed() where source_id = $1", [orgReel], claims),
  ].join("");
  await expectOk(t("an open organization's post, Reel, comment, Story and likes are read by students"), async () => {
    check((await readsOf(CAT)) === "111111" && (await readsOf(BOB)) === "111111", `${await readsOf(CAT)} ${await readsOf(BOB)}`);
    check((await asVal(CAT, "select count(*)::int from public.post_comments where target_id = $1", [POST])) === 2, "Bob's post does not show both comments");
  });

  // --- …and takes what a student sends it, only while it shows ------------------------------------------------------
  // Every write a screen that kept an id can still send once the account has closed: the hidden rows must take none
  // (block_hidden_organization_writes()). Open, each is accepted, which is what proves the refusals below are the
  // closing's and not a malformed row's. Bob's comment under its post, and what Bob gave it, are for the checks of
  // what stays a student's own.
  const bobOnOrg = (await as(BOB, () => one(db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($1, 'post', $2, 'I will be there') returning id", [BOB, orgPost])))).id;
  const chat = await asVal(CAT, "select public.get_or_create_direct_conversation($1)", [BOB]);
  const card = (type, id) => JSON.stringify({ target_type: type, target_id: id, kind: type === "story" ? "story" : "post", path: `${type === "story" ? "/stories/" : "/posts/"}${id}`, title: null, caption: "Robot night", image_url: null, author: { id: ORG, name: "Robotics Club", avatar_url: null } });
  const writes = (who) => [
    ["a like of its post", "not available", () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [orgPost, who])],
    ["a like of its Reel", "not available", () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [orgReel, who])],
    ["a comment on its post", "not available", () => db.query("insert into public.post_comments (user_id, target_type, target_id, body) values ($2, 'post', $1, 'Still on?')", [orgPost, who])],
    ["a save of its post", "not available", () => db.query("insert into public.saved_listings (user_id, target_type, target_id) values ($2, 'post', $1)", [orgPost, who])],
    ["a reply to its comment under a student's post", "answering is gone", () => db.query("insert into public.post_comments (user_id, target_type, target_id, parent_id, body) values ($3, 'post', $1, $2, 'When?')", [POST, orgComment, who])],
    ["a vote on its comment", "Comment not found", () => db.query("select * from public.post_comment_vote($1, 1)", [orgComment])],
    ["a vote on a student's comment under its post", "Comment not found", () => db.query("select * from public.post_comment_vote($1, 1)", [bobOnOrg])],
    ["a like of its Story", "", () => db.query("insert into public.story_likes (story_id, user_id) values ($1, $2)", [orgStory, who])],
    ["a follow of the account", "account is not available", () => db.query("insert into public.follows (follower_id, followee_id) values ($2, $1)", [ORG, who])],
    ["a card of its post sent into a chat", "not available", () => db.query("insert into public.messages (conversation_id, sender_id, content, shared_post) values ($1, $2, '', $3::jsonb)", [chat, who, card("post", orgPost)])],
    ["a card of its Story sent into a chat", "story is no longer available", () => db.query("insert into public.messages (conversation_id, sender_id, content, shared_post) values ($1, $2, '', $3::jsonb)", [chat, who, card("story", orgStory)])],
  ];
  const ALL_WRITES = writes(CAT).map(([name]) => name);
  /** The writes `who` gets through, by name. */
  const accepted = async (who, claims = {}) => {
    const out = [];
    for (const [name, , fn] of writes(who)) { try { await as(who, fn, claims); out.push(name); } catch { /* refused */ } }
    return out;
  };
  /** The views of its post and its Story that count for `who`: asked for, then read as the database's owner. */
  const viewsOf = async (who) => {
    await asVal(who, "select public.record_view('post', $1, null)", [orgPost]);
    await asVal(who, "select public.mark_story_seen($1)", [orgStory]);
    return `${await val("select count(*)::int from public.post_views where target_id = $1 and viewer_id = $2", [orgPost, who])}${await val("select count(*)::int from public.story_views where story_id = $1 and viewer_id = $2", [orgStory, who])}`;
  };
  /** What `who` sent it, taken away again by the database's owner, so each round starts from nothing. */
  const wipe = async (who) => {
    await db.query("delete from public.post_likes where user_id = $1 and target_id = any($2::uuid[])", [who, [orgPost, orgReel]]);
    await db.query("delete from public.post_comments where user_id = $1 and (target_id = $2 or parent_id = $3)", [who, orgPost, orgComment]);
    await db.query("delete from public.saved_listings where user_id = $1 and target_id = $2", [who, orgPost]);
    await db.query("delete from public.post_comment_votes where user_id = $1 and comment_id = any($2::uuid[])", [who, [orgComment, bobOnOrg]]);
    await db.query("delete from public.story_likes where user_id = $1 and story_id = $2", [who, orgStory]);
    await db.query("delete from public.follows where follower_id = $1 and followee_id = $2", [who, ORG]);
    await db.query("delete from public.messages where sender_id = $1 and conversation_id = $2 and shared_post is not null", [who, chat]);
    await db.query("delete from public.post_views where viewer_id = $1 and target_id = $2", [who, orgPost]);
    await db.query("delete from public.story_views where viewer_id = $1 and story_id = $2", [who, orgStory]);
  };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  // --- The screens already open are told ----------------------------------------------------------------------------
  // A stand-in for Supabase's realtime schema, made only now: everything above ran without one, so the migration applied,
  // an organization was verified and nothing was sent or missed. realtime.send() keeps what the trigger says; Realtime's
  // own check, when a client joins a private channel, is a read of a broadcast message with realtime.topic() set.
  await db.exec(`create schema realtime;
    create table realtime.messages (id bigserial primary key, topic text not null, extension text not null, event text, payload jsonb, private boolean not null default true);
    alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '')::text $$;
    create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $f$
      begin insert into realtime.messages (payload, event, topic, private, extension) values (payload, event, topic, private, 'broadcast'); end $f$;
    grant usage on schema realtime to anon, authenticated;
    grant select, insert on realtime.messages to anon, authenticated;
    grant usage on sequence realtime.messages_id_seq to anon, authenticated;`);
  const VISIBILITY = "organizations:visibility";
  /** What the database has announced since the last look, oldest first, then forgotten. */
  const announced = async () => {
    const got = (await db.query("select topic, event, private, extension, payload from realtime.messages order by id")).rows;
    await db.query("delete from realtime.messages");
    return got;
  };
  const onTopic = (uid, topic, fn, claims = {}) => {
    const run = async () => {
      await db.query("select set_config('realtime.topic', $1, false)", [topic]);
      try { return await fn(); } finally { await db.query("select set_config('realtime.topic', '', false)"); }
    };
    return uid ? as(uid, run, claims) : asAnon(run);
  };
  /** Whether `uid` may join the private channel on `topic`: Realtime asks by reading a message of that kind there. */
  const joins = async (uid, topic = VISIBILITY, extension = "broadcast", claims = {}) => {
    const id = (await one(db.query("insert into realtime.messages (topic, extension) values ($1, $2) returning id", [topic, extension]))).id;
    try { return await onTopic(uid, topic, async () => (await one(db.query("select count(*)::int as n from realtime.messages where id = $1", [id]))).n === 1, claims); }
    finally { await db.query("delete from realtime.messages where id = $1", [id]); }
  };
  /** Whether `uid` may speak on the topic: Realtime asks by inserting a message there. */
  const speaks = (uid, topic = VISIBILITY) => onTopic(uid, topic, async () => {
    try { await db.query("insert into realtime.messages (topic, extension) values ($1, 'broadcast')", [topic]); return true; }
    catch (e) { if (e.message.includes("row-level security")) return false; throw e; }
  });
  const listenPolicies = async () => (await db.query("select policyname, cmd, roles::text[] as roles from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname like 'organization%' order by 1")).rows.map((r) => `${r.policyname}:${r.cmd}:${r.roles.join("+")}`).join(", ");
  await expectOk(t("no listening rule was made without a realtime schema; with one, a re-run makes it, once, with the data in place"), async () => {
    check((await listenPolicies()) === "", "a policy before the realtime schema existed");
    await db.exec(read(MIGRATION));
    await db.exec(read(MIGRATION));
    check((await listenPolicies()) === "organization_visibility_select:SELECT:authenticated", await listenPolicies());
    check((await announced()).length === 0, "running the migration announced something");
  });
  await expectOk(t("a student may listen; a business, staff, an account that is signed out and another topic may not; nobody may speak"), async () => {
    check((await joins(CAT)) === true && (await joins(BOB)) === true && (await joins(ANN)) === true, "a student cannot listen");
    check((await joins(ORG)) === true, "the open organization cannot listen");
    check((await joins(BIZ)) === false, "a business account listens");
    check((await joins(ADMIN, VISIBILITY, "broadcast", MFA)) === false && (await joins(ADMIN)) === false, "staff listen: their screens keep a hidden account's content");
    check((await joins(null)) === false, "signed out, the topic is read");
    check((await joins(CAT, VISIBILITY, "presence")) === false, "presence is read on the topic");
    check((await joins(CAT, "organizations:visibility:x")) === false && (await joins(CAT, "organizations")) === false, "another topic is read by this rule");
    for (const who of [CAT, ANN, ORG, ADMIN]) check((await speaks(who)) === false, "a client may write to the topic");
    check((await announced()).length === 0, "a refused write left a message");
  });
  await expectOk(t("…and the two functions: the trigger's is no API role's to call, the listener's is for the signed-in alone"), async () => {
    for (const role of ["anon", "authenticated", "public"]) {
      check((await val("select has_function_privilege($1, 'public.organizations_announce_visibility()', 'execute')", [role])) === false, `${role} may call the trigger's function`);
    }
    check((await val("select has_function_privilege('authenticated', 'public.organization_visibility_listener()', 'execute')")) === true, "the signed-in cannot ask");
    check((await val("select has_function_privilege('anon', 'public.organization_visibility_listener()', 'execute')")) === false && (await val("select has_function_privilege('public', 'public.organization_visibility_listener()', 'execute')")) === false, "signed out, it answers");
    check((await val("select public.organization_visibility_listener()")) === false, "it answers yes with nobody signed in");
  });
  await expectOk(t("a change that leaves it open says nothing: its own words, a status it already has, an organization with no account"), async () => {
    await asVal(ORG, "select public.organization_account_save($1)", [JSON.stringify({ description: "Robots, weekly." })]);
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'active')", [org.id], MFA);
    const film = await val("select id from public.organizations where name = 'Film Club' and account_id is null");
    check(Boolean(film), "the suite's student-made organization is gone");
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'hidden')", [film], MFA);
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'active')", [film], MFA);
    const got = await announced();
    check(got.length === 0, JSON.stringify(got));
  });

  await expectOk(t("open, it takes a student's like, comment, save, reply, vote, Story like, follow and card, and their views count"), async () => {
    const got = await accepted(CAT);
    check(same(got, ALL_WRITES), `refused while open: ${ALL_WRITES.filter((n) => !got.includes(n)).join("; ")}`);
    check((await viewsOf(CAT)) === "11", `the views: ${await viewsOf(CAT)}`);
    await wipe(CAT);
  });
  // What Bob gave it while it was open, and his report of its Reel: his to take back, and staff's to answer, later.
  await as(BOB, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [orgPost, BOB]));
  await as(BOB, () => db.query("insert into public.saved_listings (user_id, target_type, target_id) values ($2, 'post', $1)", [orgPost, BOB]));
  await as(BOB, () => db.query("insert into public.follows (follower_id, followee_id) values ($2, $1)", [ORG, BOB]));
  await as(BOB, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'post', $2, 'spam')", [BOB, orgReel]));

  await expectOk(t("staff hide the organization: what it posted goes with its profile, for students; its owner and staff still read it"), async () => {
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'hidden')", [org.id], MFA);
    check((await asVal(CAT, "select count(*)::int from public.profiles where id = $1", [ORG])) === 0, "its profile still shows");
    check((await readsOf(CAT)) === "000000" && (await readsOf(BOB)) === "000000", `a student still reads: ${await readsOf(CAT)} ${await readsOf(BOB)}`);
    check((await readsOf(ANN)) === "111111" && (await readsOf(ADMIN, MFA)) === "111111", `its owner or staff do not: ${await readsOf(ANN)} ${await readsOf(ADMIN, MFA)}`);
    // Nothing of a student's goes with it: Bob's post and his own comment on it are read as before.
    check((await asVal(CAT, "select count(*)::int from public.feed_posts where id = $1", [POST])) === 1, "Bob's post went too");
    check((await asVal(CAT, "select count(*)::int from public.post_comments where target_id = $1", [POST])) === 1 && (await asVal(CAT, "select count(*)::int from public.post_comments where id = $1", [COMMENT])) === 1, "Bob's comment went too, or the organization's stayed");
    // The feed's own question, a post with the author it may read: no row comes back without one.
    const orphans = await asVal(CAT, "select count(*)::int from public.feed_posts f where not exists (select 1 from public.profiles p where p.id = f.author_id)");
    const orphanComments = await asVal(CAT, "select count(*)::int from public.post_comments c where not exists (select 1 from public.profiles p where p.id = c.user_id)");
    const orphanStories = await asVal(CAT, "select count(*)::int from public.stories s where not exists (select 1 from public.profiles p where p.id = s.author_id)");
    check(orphans === 0 && orphanComments === 0 && orphanStories === 0, `rows whose author a student cannot read: ${orphans} posts, ${orphanComments} comments, ${orphanStories} Stories`);
  });
  /** One announcement, on the private topic, naming the account, the person who answers for it and whether it is open. */
  const oneAnnouncement = (got, open, owner) => {
    check(got.length === 1, `${got.length} announcements: ${JSON.stringify(got)}`);
    const m = got[0];
    check(m.topic === VISIBILITY && m.event === "visibility" && m.private === true && m.extension === "broadcast", JSON.stringify(m));
    check(m.payload.account_id === ORG && m.payload.owner_id === owner && m.payload.open === open, JSON.stringify(m.payload));
    check(Object.keys(m.payload).sort().join(",") === "account_id,open,owner_id", `the message says more than it should: ${Object.keys(m.payload).join(", ")}`);
  };
  await expectOk(t("…and the screens already open are told once: the account, its owner, closed"), async () => {
    oneAnnouncement(await announced(), false, ANN);
  });
  await expectOk(t("…and hidden, it takes nothing new from a student: none of the writes, and no view counts"), async () => {
    const got = await accepted(CAT);
    check(got.length === 0, `accepted while hidden: ${got.join("; ")}`);
    check((await viewsOf(CAT)) === "00", `the views: ${await viewsOf(CAT)}`);
  });
  await expectOk(t("…each refusal with the hint an app reads to say the post is gone, and a report in Trust & Safety's code"), async () => {
    for (const [name, , fn] of writes(CAT)) {
      let e = null;
      try { await as(CAT, fn); } catch (err) { e = err; }
      check(e && e.code === "42501" && e.hint === "content_unavailable", `${name}: ${e ? `${e.code} / ${e.hint} / ${e.message}` : "accepted"}`);
    }
    let said = "";
    try { await as(CAT, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'post', $2, 'spam')", [CAT, orgPost])); } catch (e) { said = e.message; }
    check(said.startsWith("ts:not_found:"), said || "the report was taken");
    // A write refused for another reason carries no such hint: a second like of a student's post is a duplicate, not a post that went.
    await as(CAT, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [POST, CAT]));
    let other = null;
    try { await as(CAT, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [POST, CAT])); } catch (e) { other = e; }
    await db.query("delete from public.post_likes where user_id = $1 and target_id = $2", [CAT, POST]);
    check(other && other.hint !== "content_unavailable", "another refusal carries the hint");
    check((await announced()).length === 0, "a refused write announced something");
    check((await joins(ORG)) === false, "the closed organization may listen");
  });
  await expectOk(t("…and it all comes back when staff show the organization again"), async () => {
    await asVal(ADMIN, "select public.events_console_set_organization($1, null, 'active')", [org.id], MFA);
    check((await readsOf(CAT)) === "111111", await readsOf(CAT));
    const got = await accepted(CAT);
    check(same(got, ALL_WRITES), `still refused: ${ALL_WRITES.filter((n) => !got.includes(n)).join("; ")}`);
    await wipe(CAT);
  });
  await expectOk(t("…and the open screens are told it is back, once"), async () => {
    oneAnnouncement(await announced(), true, ANN);
  });
  await expectOk(t("a student's own posts, comments, Stories and Liked list are not this rule's"), async () => {
    check((await val("select bool_and(public.organization_author_visible(id)) from public.profiles where role <> 'organization'")) === true, "an account that is no organization's was hidden");
    check((await val("select count(*)::int from pg_policies where policyname in ('feed_posts_organization_scope', 'post_comments_organization_scope', 'stories_organization_scope') and permissive = 'RESTRICTIVE' and cmd = 'SELECT'")) === 3, "the three read rules are not all there");
    let refused = false;
    try { await asAnon(() => db.query("select public.organization_author_visible(gen_random_uuid())")); } catch { refused = true; }
    check(refused, "signed out, the question is answered");
  });

  // --- The owner steps down -------------------------------------------------------------------------------------------
  await expectOk(t("the owner steps down: the organization is unverified, its events wait, its account closes"), async () => {
    const r = await asVal(ANN, "select public.organization_owner_respond($1, false)", [org.id]);
    const o = await one(db.query("select verified, owner_status from public.organizations where id = $1", [org.id]));
    check(r.owner_status === "declined" && o.verified === false && o.owner_status === "declined", JSON.stringify(o));
    check((await val("select status from public.events where id = $1", [orgEvent.id])) === "pending", "its event stayed public");
    check((await asVal(ORG, "select public.student_side_ok()")) === false && (await val("select public.verified_university($1)", [ORG])) === null, "still open");
    check((await val("select count(*)::int from public.organization_members where organization_id = $1", [org.id])) === 0, "still a member");
    check((await asVal(CAT, "select count(*)::int from public.profiles where id = $1", [ORG])) === 0, "its profile still shows");
  });
  await expectOk(t("…and that closing is announced too, though no member of staff made it"), async () => {
    oneAnnouncement(await announced(), false, ANN);
  });
  await expectOk(t("…and what it posted closes with it: no post, comment or Story of its reaches a student, nor its name under a post"), async () => {
    check((await readsOf(CAT)) === "000000" && (await readsOf(BOB)) === "000000", `a student still reads: ${await readsOf(CAT)} ${await readsOf(BOB)}`);
    check((await readsOf(ANN)) === "111111" && (await readsOf(ADMIN, MFA)) === "111111", `the person it named or staff do not: ${await readsOf(ANN)} ${await readsOf(ADMIN, MFA)}`);
  });
  for (const [name, message, fn] of writes(CAT)) {
    await expectError(t(`…and takes nothing new: ${name} is refused`), () => as(CAT, fn), message);
  }
  await expectOk(t("…nor does a view of its post or its Story count, and nothing was written"), async () => {
    check((await viewsOf(CAT)) === "00", `the views: ${await viewsOf(CAT)}`);
    const left = await val(`select (select count(*) from public.post_likes where user_id = $1 and target_id = any($2::uuid[]))
      + (select count(*) from public.post_comments where user_id = $1 and (target_id = $3 or parent_id = $4))
      + (select count(*) from public.saved_listings where user_id = $1 and target_id = $3)
      + (select count(*) from public.post_comment_votes where user_id = $1)
      + (select count(*) from public.story_likes where user_id = $1)
      + (select count(*) from public.follows where follower_id = $1 and followee_id = $5)
      + (select count(*) from public.messages where sender_id = $1 and shared_post is not null)`, [CAT, [orgPost, orgReel], orgPost, orgComment, ORG]);
    check(Number(left) === 0, `${left} rows were written`);
  });
  for (const [what, type, id] of [["its post", "post", orgPost], ["its comment", "comment", orgComment], ["its Story", "story", orgStory], ["a student's comment under its post", "comment", bobOnOrg]]) {
    await expectTs(t(`…and a report of ${what} is refused in Trust & Safety's own words`),
      () => as(CAT, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, $2, $3, 'spam')", [CAT, type, id])), "not_found");
  }
  await expectOk(t("…while a student's own post takes all of it as before, and a report of it reaches staff"), async () => {
    const mine = (await as(CAT, () => one(db.query("insert into public.post_comments (user_id, target_type, target_id, parent_id, body) values ($1, 'post', $2, $3, 'Me too') returning id", [CAT, POST, COMMENT])))).id;
    await as(CAT, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [POST, CAT]));
    await as(CAT, () => db.query("insert into public.saved_listings (user_id, target_type, target_id) values ($2, 'post', $1)", [POST, CAT]));
    await asVal(CAT, "select count(*) from public.post_comment_vote($1, 1)", [COMMENT]);
    await as(CAT, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [CAT, ANN]));
    await as(CAT, () => db.query("insert into public.messages (conversation_id, sender_id, content, shared_post) values ($1, $2, '', $3::jsonb)", [chat, CAT, card("post", POST)]));
    await asVal(CAT, "select public.record_view('post', $1, null)", [POST]);
    await as(CAT, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'post', $2, 'spam')", [CAT, POST]));
    check((await val("select count(*)::int from public.post_views where target_id = $1 and viewer_id = $2", [POST, CAT])) === 1, "the view of a student's post did not count");
    check((await val("select queue_id is not null from public.reports where reporter_id = $1 and target_type = 'post' and target_id = $2", [CAT, POST])) === true, "the report did not reach the queue");
    await db.query("delete from public.post_comments where id = $1", [mine]);
    await db.query("delete from public.post_likes where user_id = $1 and target_id = $2", [CAT, POST]);
    await db.query("delete from public.saved_listings where user_id = $1 and target_id = $2", [CAT, POST]);
    await db.query("delete from public.post_comment_votes where user_id = $1 and comment_id = $2", [CAT, COMMENT]);
    await db.query("delete from public.follows where follower_id = $1 and followee_id = $2", [CAT, ANN]);
    await db.query("delete from public.messages where sender_id = $1 and conversation_id = $2 and shared_post is not null", [CAT, chat]);
  });
  await expectOk(t("…and the person it named and staff, who still read it, are not refused: moderation goes on"), async () => {
    await as(ANN, () => db.query("insert into public.post_likes (target_type, target_id, user_id) values ('post', $1, $2)", [orgPost, ANN]));
    await as(ADMIN, () => db.query("insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'post', $2, 'spam')", [ADMIN, orgPost]), MFA);
    check((await val("select queue_id is not null from public.reports where reporter_id = $1 and target_id = $2", [ADMIN, orgPost])) === true, "staff's report did not reach the queue");
    // Bob's report of its Reel, made while it was open, is still staff's to answer.
    check((await val("select status from public.reports where reporter_id = $1 and target_id = $2", [BOB, orgReel])) === "open", "the earlier report went with the closing");
    await db.query("delete from public.post_likes where user_id = $1 and target_id = $2", [ANN, orgPost]);
  });
  await expectOk(t("…and what a student gave it before is theirs to take back: the like, the save, the follow, their own comment under its post"), async () => {
    await as(BOB, () => db.query("delete from public.post_likes where user_id = $1 and target_id = $2", [BOB, orgPost]));
    await as(BOB, () => db.query("delete from public.saved_listings where user_id = $1 and target_id = $2", [BOB, orgPost]));
    await as(BOB, () => db.query("delete from public.follows where follower_id = $1 and followee_id = $2", [BOB, ORG]));
    const left = await val(`select (select count(*) from public.post_likes where user_id = $1 and target_id = $2) + (select count(*) from public.saved_listings where user_id = $1 and target_id = $2)
      + (select count(*) from public.follows where follower_id = $1 and followee_id = $3)`, [BOB, orgPost, ORG]);
    check(Number(left) === 0, `${left} of Bob's rows could not be taken back`);
    check((await val("select count(*)::int from public.post_comments where id = $1", [bobOnOrg])) === 1, "Bob's comment went with the closing");
  });
  await expectOk(t("…by a trigger on each table that takes an interaction, and by two functions no API role may call"), async () => {
    const tables = ["post_likes", "post_comments", "post_comment_votes", "saved_listings", "post_views", "story_likes", "story_views", "reports", "follows", "messages"];
    const have = (await db.query("select c.relname from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_proc f on f.oid = g.tgfoid where f.proname = 'block_hidden_organization_writes' and g.tgname = c.relname || '_block_hidden_organization' order by 1")).rows.map((r) => r.relname);
    check(same(have, [...tables].sort()), `the triggers: ${have.join(", ")}`);
    for (const f of ["public.organization_target_visible(text, uuid)", "public.block_hidden_organization_writes()"]) {
      for (const role of ["anon", "authenticated", "public"]) {
        check((await val("select has_function_privilege($1, $2, 'execute')", [role, f])) === false, `${role} may call ${f}`);
      }
    }
  });
  const had = await val("select conversation_id from public.conversation_members where user_id = $1 limit 1", [ORG]);
  await expectError(t("…and writes no message in a conversation it had"), () => as(ORG, () => db.query("insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Still here.')", [had, ORG])));
  await expectOk(t("…and its organization is hidden from students again"), async () => {
    check((await asVal(CAT, "select count(*)::int from public.organizations where id = $1", [org.id])) === 0, "a student still reads it");
    check((await asVal(ANN, "select count(*)::int from public.organizations where id = $1", [org.id])) === 1, "the person it named cannot");
  });
  await expectError(t("nobody opens a conversation with a closed organization account"), () => asVal(CAT, "select public.get_or_create_direct_conversation($1)", [ORG]), "User not found");
  await expectOk(t("…and that refusal carries the hint the apps read, while a chat with an account that does not exist carries none"), async () => {
    let closed = null, missing = null;
    const chats = () => val("select count(*)::int from public.conversation_members where user_id = $1", [ORG]);
    const before = await chats();
    try { await asVal(CAT, "select public.get_or_create_direct_conversation($1)", [ORG]); } catch (e) { closed = e; }
    try { await asVal(CAT, "select public.get_or_create_direct_conversation($1)", ["00000000-0000-4000-8000-00000000dead"]); } catch (e) { missing = e; }
    check(closed && closed.hint === "content_unavailable", `closed: ${closed ? `${closed.code} / ${closed.hint} / ${closed.message}` : "accepted"}`);
    check(missing && missing.hint !== "content_unavailable", `missing: ${missing ? `${missing.code} / ${missing.hint} / ${missing.message}` : "accepted"}`);
    check((await chats()) === before, "the closed account was put in a conversation");
  });
  await expectOk(t("a vote in a Buzz poll is guarded like the other Buzz writes"), async () => {
    check((await val("select count(*)::int from pg_trigger where tgname = 'buzz_poll_votes_block_business'")) === 1, "no trigger");
  });
  await expectOk(t("signed out, nothing of this is reachable"), async () => {
    for (const q of ["select public.organization_account_open()", "select public.explore_side_ok()", "select public.organization_profile_visible(gen_random_uuid())",
      "select public.organization_owner_respond(gen_random_uuid(), true)", "select count(*) from public.organizations", "select count(*) from public.events",
      "select public.organization_handovers_mine()", "select count(*) from public.organization_handovers", "select count(*) from public.organization_handover_asks",
      "select public.organization_orbit_ok(gen_random_uuid())"]) {
      let refused = false;
      try { await asAnon(() => db.query(q)); } catch { refused = true; }
      check(refused, `anon ran: ${q}`);
    }
  });

  await expectOk(t("the account opens again by the owner's road (named again, accepted, verified): what it posted is back for students, and its event with it"), async () => {
    await asVal(ORG, "select public.organization_account_set_owner($1)", [annName]);
    check((await readsOf(CAT)) === "000000", `named, not yet accepted: ${await readsOf(CAT)}`);
    await asVal(ANN, "select public.organization_owner_respond($1, true)", [org.id]);
    check((await readsOf(CAT)) === "000000", `accepted, not yet verified: ${await readsOf(CAT)}`);
    await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [org.id], MFA);
    check((await readsOf(CAT)) === "111111" && (await readsOf(BOB)) === "111111", `${await readsOf(CAT)} ${await readsOf(BOB)}`);
    check((await val("select status from public.events where id = $1", [orgEvent.id])) === "scheduled", "its event still waits");
    check((await asVal(CAT, "select count(*)::int from public.profiles where id = $1", [ORG])) === 1, "its profile is still hidden");
  });
  await expectOk(t("…and open again it takes a student's like, comment, save, reply, vote, Story like, follow and card again"), async () => {
    const got = await accepted(CAT);
    check(same(got, ALL_WRITES), `still refused: ${ALL_WRITES.filter((n) => !got.includes(n)).join("; ")}`);
    check((await viewsOf(CAT)) === "11", `the views: ${await viewsOf(CAT)}`);
    await wipe(CAT);
  });

  // --- An owner whose account is gone ---------------------------------------------------------------------------------
  const LAB = await val("select id from public.organizations where account_id = $1", [DUP]);
  await expectOk(t("an owner who deletes their own account leaves the organization open, with no owner shown and no row pointing at nobody"), async () => {
    const EVE = await mk("eve@txstate.edu", "Eve Leaving");
    const eveName = await val("select username from public.profiles where id = $1", [EVE]);
    await asVal(DUP, "select public.organization_account_set_owner($1)", [eveName]);
    await asVal(EVE, "select public.organization_owner_respond($1, true)", [LAB]);
    await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [LAB], MFA);
    // A club she made herself, shared with another owner, keeps going too.
    const club = (await as(EVE, () => one(db.query("insert into public.organizations (name, university_id) values ('Eve''s Book Club', $1) returning id", [TX])))).id;
    await as(EVE, () => db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'owner')", [club, CAT]));
    await asVal(EVE, "select public.delete_my_account()");
    check((await val("select count(*)::int from auth.users where id = $1", [EVE])) === 0, "the account stayed");
    const o = await one(db.query("select owner_id, owner_status, verified from public.organizations where id = $1", [LAB]));
    check(o.owner_id === null && o.owner_status === "accepted" && o.verified === true, JSON.stringify(o));
    const c = await one(db.query("select owner_id, created_by from public.organizations where id = $1", [club]));
    check(c.owner_id === CAT && c.created_by === null, JSON.stringify(c));
    const lost = await val(`select count(*)::int from public.organizations o
      where (o.owner_id is not null and not exists (select 1 from public.profiles p where p.id = o.owner_id))
         or (o.created_by is not null and not exists (select 1 from auth.users u where u.id = o.created_by))`);
    check(lost === 0, `${lost} organizations point at an account that is gone`);
    const a = await asVal(DUP, "select public.organization_account_open()");
    check(a.owner === null && a.open === true, JSON.stringify({ owner: a.owner, open: a.open }));
  });
  await expectOk(t("…its hand-over takes the person asked and staff, there being no owner to agree"), async () => {
    // Its owner was invited minutes ago, and it has never asked for a hand-over: no hour to wait (the clock is its own).
    check((await val("select count(*)::int from public.organization_handover_asks where organization_id = $1", [LAB])) === 0, "a hand-over was counted before any was asked");
    const r = await asVal(DUP, "select public.organization_account_set_owner($1)", [catName]);
    check(r.next_owner_id === CAT && r.owner_id === null, JSON.stringify(r));
    const first = await asVal(CAT, "select public.organization_handover_respond($1, true)", [LAB]);
    check(first.status === "waiting_current" && (await val("select owner_id from public.organizations where id = $1", [LAB])) === null, JSON.stringify(first));
    const second = await asVal(ADMIN, "select public.events_console_handover($1, true, 'The owner left UniBuzz.')", [LAB], MFA);
    const o = await one(db.query("select owner_id, owner_status, verified from public.organizations where id = $1", [LAB]));
    check(second.status === "handed_over" && o.owner_id === CAT && o.owner_status === "accepted" && o.verified === true, JSON.stringify({ second, o }));
    check((await val("select role from public.organization_members where organization_id = $1 and user_id = $2", [LAB, CAT])) === "owner", "not among its people");
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 81 exactly; organization accounts stay closed; the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    check((await guards()) === 0, "the address rule's triggers stayed on auth.users");
    check((await listenPolicies()) === "", `the listening rule stayed: ${await listenPolicies()}`);
    check((await val("select count(*)::int from pg_proc where proname in ('organizations_announce_visibility', 'organization_visibility_listener')")) === 0, "the announcement's functions stayed");
    check((await val("select count(*)::int from pg_trigger where tgname = 'organizations_announce_visibility'")) === 0, "the announcement's trigger stayed");
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check((await val("select count(*)::int from public.events where organization_id is null and feed_id is null")) === 0, "a student's event stayed");
    check((await val("select role from public.profiles where id = $1", [ORG])) === "business_staff", "the account's role");
    check((await asVal(ORG, "select public.student_side_ok()")) === false, "the account is open after the rollback");
    await db.exec(read(MIGRATION));
    check((await val("select count(*)::int from information_schema.columns where table_name = 'events' and column_name = 'author_id'")) === 1, "not re-applied");
    check((await guards()) === (live ? 2 : 1), "the address rule's triggers did not come back");
    check((await listenPolicies()) === "organization_visibility_select:SELECT:authenticated", "the listening rule did not come back");
  });
  await db.close();
}

done("MIGRATION-82 ORGANIZATION ACCOUNTS");
