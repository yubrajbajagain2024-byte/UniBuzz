// Migration 88 (an organization account uploads its own picture before it is approved) against PGlite, twice: in this
// repo's order and in production's. Before it, an organization account that is not open yet is refused every upload,
// its own picture included. With it, such an account adds files to uploads/organizations/<its own id>/ and nowhere
// else: no other folder, no other account's folder, no other bucket, at most twenty files while it is closed, and
// only when its address is confirmed. The picture it uploaded is then taken by organization_account_save(). Nobody
// else gains anything: a student and an open organization upload as before, and a student gets nothing through the
// new clause. The rollback restores 87 exactly, and the migration applies again.
// The uploads here are rows put into storage.objects as the signed-in account, so the policies answer as they do for
// Storage's own insert.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boot, read, expectOk, done } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const NAME = "20261222000000_organization_photo_upload.sql";
const MIGRATION = `migrations/${NAME}`;
const ROLLBACK = "rollbacks/20261222000000_organization_photo_upload.down.sql";
const BEFORE = fs.readdirSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations")).filter((f) => f.endsWith(".sql") && f < NAME).sort().at(-1);
const check = (cond, message) => { if (!cond) throw new Error(message); };
const MFA = { aal: "aal2" };
const BASE = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/uploads/";

for (const live of [false, true]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const t = (name) => tag + name;
  const { db, mk, as, asAnon } = await boot({ upTo: BEFORE, live });
  const one = async (p) => (await p).rows[0];
  const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
  const asVal = (uid, q, params = [], claims = {}) => as(uid, () => val(q, params), claims);
  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  const signup = async (email, meta, confirmed = true) =>
    (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3) returning id", [email, JSON.stringify(meta), confirmed ? new Date() : null])).rows[0].id;
  const orgMeta = (name) => ({ full_name: name, account_type: "organization", organization_name: name, organization_kind: "club", organization_university_id: TX });

  const MAYA = await mk("maya@txstate.edu", "Maya Torres");
  const ADMIN = await mk("ada@txstate.edu", "Ada Admin");
  if (live) {
    const ROOT = await mk("root@txstate.edu", "Rory Root");
    await db.query("select public.admin_bootstrap_owner('root@txstate.edu')");
    await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'admin', $2)", [ADMIN, ROOT]);
  } else {
    await db.query("insert into public.staff_members (user_id, role) values ($1, 'admin')", [ADMIN]);
  }
  const ORG = await signup("txst.robotics@gmail.com", orgMeta("Robotics Club"));
  const OTHER = await signup("txst.chess@gmail.com", orgMeta("Chess Club"));
  const UNCONFIRMED = await signup("txst.late@gmail.com", orgMeta("Late Club"), false);

  /** Adds a file as the account itself, as Storage does; true when the policies refused it. */
  const refused = async (who, name, bucket = "uploads") => {
    try {
      await as(who, () => db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ($1, $2, $3::uuid, $4)", [bucket, name, who, who]));
      return false;
    } catch (e) {
      if (/row-level security/.test(e.message)) return true;
      throw e;
    }
  };
  /** The rule every upload passes, as the database holds it: the catalog below compares the public schema only. */
  const insertRule = () => val("select with_check from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'objects_business_uploads_insert'");
  const ruleBefore = await insertRule();
  const mine = (who) => val("select count(*)::int from storage.objects where bucket_id = 'uploads' and name like 'organizations/' || $1 || '/%'", [who]);

  await expectOk(t(`before the migration (${BEFORE}) a closed organization account is refused its own picture, and a student uploads`), async () => {
    check((await val("select public.organization_account_closed($1)", [ORG])) === true, "the account is not closed");
    check(await refused(ORG, `organizations/${ORG}/logo.jpg`), "the picture went up before the migration");
    check(!(await refused(MAYA, `avatars/${MAYA}/me.jpg`)), "a student was refused");
  });

  await expectOk(t("the migration applies and re-runs cleanly, and the upload rule asks the organization's clause too"), async () => {
    await db.exec(read(MIGRATION));
    await db.exec(read(MIGRATION));
    check(/business_uploads_ok\(\)/.test(await insertRule()) && /organization_upload_ok\(bucket_id, name\)/.test(await insertRule()), await insertRule());
  });

  await expectOk(t("signed out there is nothing to call; signed in, the rule answers only about the caller"), async () => {
    let denied = false;
    try { await asAnon(() => db.query("select public.organization_upload_ok('uploads', $1)", [`organizations/${ORG}/a.jpg`])); } catch (e) { denied = /permission denied/.test(e.message); }
    check(denied, "signed out, the rule answers");
    check((await asVal(ORG, "select public.organization_upload_ok('uploads', $1)", [`organizations/${ORG}/a.jpg`])) === true, "it refuses the account's own folder");
    check((await asVal(MAYA, "select public.organization_upload_ok('uploads', $1)", [`organizations/${ORG}/a.jpg`])) === false, "a student passes for the organization's folder");
    check((await asVal(MAYA, "select public.organization_upload_ok('uploads', $1)", [`organizations/${MAYA}/a.jpg`])) === false, "a student passes through the organization's clause");
  });

  const LOGO = `organizations/${ORG}/logo.jpg`;
  await expectOk(t("a closed organization account uploads its picture to its own organizations folder, and its details take it"), async () => {
    check(!(await refused(ORG, LOGO)), "the picture was refused");
    await asVal(ORG, "select public.organization_account_save($1)", [JSON.stringify({ avatar_url: BASE + LOGO })]);
    check((await val("select avatar_url from public.organizations where account_id = $1", [ORG])) === BASE + LOGO, "the organization did not take the picture");
    check((await val("select avatar_url from public.profiles where id = $1", [ORG])) === BASE + LOGO, "the profile did not take the picture");
    check((await val("select public.organization_account_closed($1)", [ORG])) === true, "uploading opened the account");
  });

  await expectOk(t("…and nothing else: no other folder, no other account's folder, no deeper or shallower path, no other bucket"), async () => {
    for (const name of [
      `posts/${ORG}/a.jpg`, `stories/${ORG}/a.jpg`, `events/${ORG}/a.jpg`, `avatars/${ORG}/a.jpg`, `listings/${ORG}/a.jpg`,
      `organizations/${OTHER}/a.jpg`, `organizations/${MAYA}/a.jpg`, `organizations/${ORG}/deep/a.jpg`, "organizations/a.jpg", "buzz/anon/a.jpg",
    ]) check(await refused(ORG, name), `${name.replaceAll(ORG, "<its id>")} went up`);
    for (const bucket of ["message-media", "snaps", "other"]) check(await refused(ORG, `organizations/${ORG}/a.jpg`, bucket), `the ${bucket} bucket took a file`);
  });

  await expectOk(t("an organization account whose address is not confirmed uploads nothing"), async () => {
    check(await refused(UNCONFIRMED, `organizations/${UNCONFIRMED}/a.jpg`), "it uploaded");
  });

  await expectOk(t("twenty files while it is closed, then no more until one goes"), async () => {
    for (let i = 1; i <= 19; i++) check(!(await refused(OTHER, `organizations/${OTHER}/${i}.jpg`)), `file ${i} was refused`);
    check(!(await refused(OTHER, `organizations/${OTHER}/twentieth.jpg`)), "the twentieth file was refused");
    check((await mine(OTHER)) === 20, `it holds ${await mine(OTHER)} files`);
    check(await refused(OTHER, `organizations/${OTHER}/21.jpg`), "the twenty-first file went up");
    await db.query("delete from storage.objects where bucket_id = 'uploads' and name = $1", [`organizations/${OTHER}/2.jpg`]);
    check(!(await refused(OTHER, `organizations/${OTHER}/again.jpg`)), "refused with room again");
    check(!(await refused(ORG, `organizations/${ORG}/second.jpg`)), "another account's count held this one back");
  });

  await expectOk(t("once its owner accepted and staff verified it, the account uploads like any student-side account"), async () => {
    const org = await val("select id from public.organizations where account_id = $1", [ORG]);
    await asVal(ORG, "select public.organization_account_set_owner($1)", [await val("select username from public.profiles where id = $1", [MAYA])]);
    await asVal(MAYA, "select public.organization_owner_respond($1, true)", [org]);
    await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [org], MFA);
    check((await val("select public.organization_account_closed($1)", [ORG])) === false, "the account did not open");
    check(!(await refused(ORG, `posts/${ORG}/a.jpg`)), "an open organization was refused a post's photo");
    for (let i = 0; i < 25; i++) await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [`organizations/${ORG}/old-${i}.jpg`, ORG, ORG]);
    check(!(await refused(ORG, `organizations/${ORG}/new.jpg`)), "the closed account's count holds an open one back");
  });

  await expectOk(t("a student uploads as before"), async () => {
    check(!(await refused(MAYA, `posts/${MAYA}/a.jpg`)), "a student was refused");
    check(await refused(MAYA, `posts/${ORG}/a.jpg`), "a student wrote into another account's folder");
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 87's schema exactly and refuses a closed account again; the migration applies again"), async () => {
    await db.query("delete from storage.objects where bucket_id = 'uploads' and name like 'organizations/' || $1 || '/%'", [OTHER]);
    await db.exec(read(ROLLBACK));
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check((await insertRule()) === ruleBefore && ruleBefore, `the upload rule after the rollback: ${await insertRule()}`);
    check(await refused(OTHER, `organizations/${OTHER}/a.jpg`), "a closed account still uploads after the rollback");
    check(!(await refused(MAYA, `avatars/${MAYA}/after.jpg`)), "a student was refused after the rollback");
    await db.exec(read(MIGRATION));
    check(!(await refused(OTHER, `organizations/${OTHER}/a.jpg`)), "not applied again");
  });
  await db.close();
}

done("MIGRATION-88 ORGANIZATION PHOTO UPLOAD");
