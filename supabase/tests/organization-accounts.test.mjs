// Migration 82 (organization accounts, and events from students) against PGlite, twice: in this repo's order and in
// production's. An organization signs up with any address, names its campus and becomes an organization account with
// its details kept (a student still needs a university address); the owner it names is told only once the account signs in, and accepts or declines; staff verify only
// after that. Until then the account is closed on the student side and its profile is hidden. Open, it is refused the
// listings, classes and course chats, opens no conversation and joins no group, and its profile says what its
// organization says. Students post events on their verified campus (five a day, not across a block), organizations'
// events stay official, and nobody changes an event's kind. Events are reported and hidden through Trust & Safety.
// The rollback restores 81 exactly, and the migration applies again.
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
  for (const u of [...(live ? [OWNER] : []), ADMIN]) await as(u, () => val("select 1"), MFA);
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
    await db.query("update auth.users set email = 'robotics@txstate.edu', email_confirmed_at = null where id = $1", [ORG]);
    check((await val("select public.organization_orbit_ok($1)", [ORG])) === false, "an unconfirmed university address counted");
    await db.query("update auth.users set email = 'robotics@outlook.com', email_confirmed_at = now() where id = $1", [ORG]);
    check((await val("select public.organization_orbit_ok($1)", [ORG])) === false, "an Outlook address counted");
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
    // The rest of this suite runs with the address it signed up with: reading again.
    await db.query("delete from public.post_comment_votes where user_id = $1", [ORG]);
    await db.query("delete from public.post_comments where user_id = $1", [ORG]);
    await db.query("delete from public.post_likes where user_id = $1", [ORG]);
    await db.query("delete from public.feed_posts where author_id = $1", [ORG]);
    await db.query("update auth.users set email = 'txst.robotics@gmail.com' where id = $1", [ORG]);
    check((await asVal(ORG, "select (public.organization_account_open() ->> 'orbit')::boolean")) === false, "still posting after the address went back");
  });

  // --- Handing the account over ---------------------------------------------------------------------------------------
  const catName = await val("select username from public.profiles where id = $1", [CAT]);
  const hourPassed = () => db.query("update public.organizations set owner_invited_at = now() - interval '2 hours' where id = $1", [org.id]);
  const told = (who, event) => val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'event' = $2", [who, event]);
  await expectOk(t("a verified organization asks someone to take its account over: its owner stays until they accept, and both are told"), async () => {
    await hourPassed();
    const r = await asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]);
    check(r.owner_id === ANN && r.owner_status === "accepted" && r.next_owner_id === BOB, JSON.stringify(r));
    const o = await one(db.query("select owner_id, owner_status, verified from public.organizations where id = $1", [org.id]));
    check(o.owner_id === ANN && o.owner_status === "accepted" && o.verified === true, JSON.stringify(o));
    check((await asVal(ORG, "select public.student_side_ok()")) === true, "the account closed");
    check((await told(BOB, "organization_handover_invite")) === 1 && (await told(ANN, "organization_handover_started")) === 1, "not both told");
    const again = await asVal(ORG, "select public.organization_account_set_owner($1)", ["@" + bobName]);
    check(again.next_owner_id === BOB && (await told(BOB, "organization_handover_invite")) === 1, "asked twice");
    const a = await asVal(ORG, "select public.organization_account_open()");
    check(a.next_owner?.username === bobName && a.owner?.username === annName, JSON.stringify({ next: a.next_owner, owner: a.owner }));
    const list = await asVal(ADMIN, "select public.events_console_organizations('{}'::jsonb)", [], MFA);
    check(list.find((x) => x.id === org.id).next_owner_username === bobName, "staff do not see who was asked");
  });
  await expectError(t("…one person an hour"), () => asVal(ORG, "select public.organization_account_set_owner($1)", [catName]), "less than an hour ago");
  await expectError(t("…never the owner it has"), async () => { await hourPassed(); await asVal(ORG, "select public.organization_account_set_owner($1)", [annName]); }, "already runs this account");
  await expectError(t("…never a business or an organization"), () => asVal(ORG, "select public.organization_account_set_owner($1)", ["sam-shop-no-such-name"]), "No verified student or staff account");
  await expectOk(t("who was asked is read by that person alone"), async () => {
    const mine = await asVal(BOB, "select public.organization_handovers_mine()");
    check(mine.length === 1 && mine[0].id === org.id && mine[0].name === "Robotics Club", JSON.stringify(mine));
    check((await asVal(CAT, "select public.organization_handovers_mine()")).length === 0, "someone else reads it");
    for (const who of [BOB, CAT, ORG]) {
      let refused = false;
      try { await as(who, () => db.query("select count(*) from public.organization_handovers")); } catch { refused = true; }
      check(refused, "the table is open to the API");
    }
  });
  await expectError(t("nobody else answers the hand-over"), () => asVal(CAT, "select public.organization_owner_respond($1, true)", [org.id]), "not available");
  await expectOk(t("the account withdraws it: nothing is left to accept"), async () => {
    const r = await asVal(ORG, "select public.organization_account_set_owner('')");
    check(r.next_owner_id === null && r.owner_id === ANN, JSON.stringify(r));
    check((await asVal(BOB, "select public.organization_handovers_mine()")).length === 0, "still asked");
    let refusal = "";
    try { await asVal(BOB, "select public.organization_owner_respond($1, true)", [org.id]); } catch (e) { refusal = e.message; }
    check(refusal.includes("not available") && (await val("select owner_id from public.organizations where id = $1", [org.id])) === ANN, refusal || "Bob took a withdrawn hand-over");
  });
  await expectOk(t("the person asked declines: everything stays, and the account is told"), async () => {
    await hourPassed();
    await asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]);
    const r = await asVal(BOB, "select public.organization_owner_respond($1, false)", [org.id]);
    const o = await one(db.query("select owner_id, owner_status, verified from public.organizations where id = $1", [org.id]));
    check(r.handed_over === false && o.owner_id === ANN && o.owner_status === "accepted" && o.verified === true, JSON.stringify({ r, o }));
    check((await told(ORG, "organization_handover_declined")) === 1 && (await val("select count(*)::int from public.organization_handovers")) === 0, "not told, or still pending");
  });
  await expectOk(t("the person asked accepts: they are the owner at once, shown in the other's place; the organization stays verified and open"), async () => {
    await hourPassed();
    await asVal(ORG, "select public.organization_account_set_owner($1)", [bobName]);
    const r = await asVal(BOB, "select public.organization_owner_respond($1, true)", [org.id]);
    const o = await one(db.query("select owner_id, owner_status, verified from public.organizations where id = $1", [org.id]));
    check(r.handed_over === true && r.owner_status === "accepted" && o.owner_id === BOB && o.owner_status === "accepted" && o.verified === true, JSON.stringify({ r, o }));
    const members = (await db.query("select user_id, role from public.organization_members where organization_id = $1", [org.id])).rows;
    check(members.length === 1 && members[0].user_id === BOB && members[0].role === "owner", JSON.stringify(members));
    check((await asVal(ORG, "select public.student_side_ok()")) === true, "the account closed");
    check((await asVal(ORG, "select public.organization_account_open() -> 'owner' ->> 'username'")) === bobName, "the profile still names the owner before");
    check((await told(ORG, "organization_handover_accepted")) === 1 && (await told(ANN, "organization_handover_done")) === 1, "the account or the owner before was not told");
    check((await val("select count(*)::int from public.organization_handovers")) === 0, "still pending");
  });
  await expectOk(t("…and it can be handed on again (back to the first owner, for the checks below)"), async () => {
    await hourPassed();
    await asVal(ORG, "select public.organization_account_set_owner($1)", [annName]);
    await asVal(ANN, "select public.organization_owner_respond($1, true)", [org.id]);
    const members = (await db.query("select user_id from public.organization_members where organization_id = $1", [org.id])).rows;
    check((await val("select owner_id from public.organizations where id = $1", [org.id])) === ANN && members.length === 1 && members[0].user_id === ANN, JSON.stringify(members));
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
  const had = await val("select conversation_id from public.conversation_members where user_id = $1 limit 1", [ORG]);
  await expectError(t("…and writes no message in a conversation it had"), () => as(ORG, () => db.query("insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Still here.')", [had, ORG])));
  await expectOk(t("…and its organization is hidden from students again"), async () => {
    check((await asVal(CAT, "select count(*)::int from public.organizations where id = $1", [org.id])) === 0, "a student still reads it");
    check((await asVal(ANN, "select count(*)::int from public.organizations where id = $1", [org.id])) === 1, "the person it named cannot");
  });
  await expectError(t("nobody opens a conversation with a closed organization account"), () => asVal(CAT, "select public.get_or_create_direct_conversation($1)", [ORG]), "User not found");
  await expectOk(t("a vote in a Buzz poll is guarded like the other Buzz writes"), async () => {
    check((await val("select count(*)::int from pg_trigger where tgname = 'buzz_poll_votes_block_business'")) === 1, "no trigger");
  });
  await expectOk(t("signed out, nothing of this is reachable"), async () => {
    for (const q of ["select public.organization_account_open()", "select public.explore_side_ok()", "select public.organization_profile_visible(gen_random_uuid())",
      "select public.organization_owner_respond(gen_random_uuid(), true)", "select count(*) from public.organizations", "select count(*) from public.events",
      "select public.organization_handovers_mine()", "select count(*) from public.organization_handovers", "select public.organization_orbit_ok(gen_random_uuid())"]) {
      let refused = false;
      try { await asAnon(() => db.query(q)); } catch { refused = true; }
      check(refused, `anon ran: ${q}`);
    }
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 81 exactly; organization accounts stay closed; the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check((await val("select count(*)::int from public.events where organization_id is null and feed_id is null")) === 0, "a student's event stayed");
    check((await val("select role from public.profiles where id = $1", [ORG])) === "business_staff", "the account's role");
    check((await asVal(ORG, "select public.student_side_ok()")) === false, "the account is open after the rollback");
    await db.exec(read(MIGRATION));
    check((await val("select count(*)::int from information_schema.columns where table_name = 'events' and column_name = 'author_id'")) === 1, "not re-applied");
  });
  await db.close();
}

done("MIGRATION-82 ORGANIZATION ACCOUNTS");
