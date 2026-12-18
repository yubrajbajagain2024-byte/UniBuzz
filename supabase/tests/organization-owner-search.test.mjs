// Migration 87 (an organization account finds its owner by name) against PGlite, twice: in this repo's order and in
// production's. A confirmed organization account that is not approved yet reads no student's profile or photo; the
// search hands it the people it could name as its owner, matched from the start of a username or of a word of a name,
// with their name, username and photo's address and nothing else, six at a time, thirty searches an hour and a hundred
// a day. A photo opens only for the people a search handed to that account in the last day, for the owner it named
// and for the person it asked to take the account over. Nobody else may call it. Naming the owner by the username a
// search returned works as before. The rollback restores 86 exactly, and the migration applies again.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boot, read, ok, fail, expectOk, expectError, done } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const NAME = "20261221000000_organization_owner_search.sql";
const MIGRATION = `migrations/${NAME}`;
const ROLLBACK = "rollbacks/20261221000000_organization_owner_search.down.sql";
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
  await expectOk(t(`the migration applies after ${BEFORE} and re-runs cleanly`), async () => { await db.exec(read(MIGRATION)); await db.exec(read(MIGRATION)); });

  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  const ELSEWHERE = await val("select id from public.universities where id <> $1 order by name limit 1", [TX]);
  await db.query("update public.universities set email_domain = 'elsewhere.example.edu' where id = $1", [ELSEWHERE]);
  const signup = async (email, meta, confirmed = true) =>
    (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3) returning id", [email, JSON.stringify(meta), confirmed ? new Date() : null])).rows[0].id;
  /** A person with the username given, and a profile photo of their own in the uploads bucket. */
  const person = async (email, name, username, opts) => {
    const id = await mk(email, name, opts);
    await as(id, () => db.query("update public.profiles set username = $2 where id = $1", [id, username]));
    const file = `avatars/${id}/me.jpg`;
    await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [file, id, id]);
    await db.query("update public.profiles set avatar_url = $2 where id = $1", [id, BASE + file]);
    return { id, username, name, file };
  };
  const reads = async (who, name) => (await as(who, () => db.query("select 1 from storage.objects where bucket_id = 'uploads' and name = $1", [name]))).rows.length === 1;

  const MAYA = await person("maya@txstate.edu", "Maya Torres", "mayatorres");
  const MAX = await person("max@txstate.edu", "Max Maynard", "maxm");
  const TOM = await person("tom@txstate.edu", "Tomas De La Maya", "tdlm");
  const ANA = await person("ana@txstate.edu", "Ana Lopez", "analopez");
  const PCT = await person("pct@txstate.edu", "Percy Hundred", "per_cent");
  const AWAY = await person("maya@elsewhere.example.edu", "Maya Away", "mayaaway");
  const LATE = await person("mayb@txstate.edu", "Maya Unconfirmed", "mayalate", { confirmed: false });
  const STAFF = await person("mara@txstate.edu", "Mara Staff", "marastaff");
  // A member of staff whose own campus is another one.
  const FAR = await person("mark@elsewhere.example.edu", "Mark Faraway", "markfar");
  const ROOT = await mk("root@txstate.edu", "Rory Root");
  if (live) {
    await db.query("select public.admin_bootstrap_owner('root@txstate.edu')");
    for (const staff of [STAFF, FAR]) await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'admin', $2)", [staff.id, ROOT]);
  } else {
    for (const staff of [STAFF, FAR]) await db.query("insert into public.staff_members (user_id, role) values ($1, 'admin')", [staff.id]);
  }
  const BIZ = await signup("maya.shop@gmail.com", { full_name: "Maya Shop", account_type: "business", business_name: "Maya's Shop" });
  const orgMeta = (name) => ({ full_name: name, account_type: "organization", organization_name: name, organization_kind: "club", organization_university_id: TX });
  const ORG = await signup("txst.robotics@gmail.com", orgMeta("Robotics Club"));
  const OTHER = await signup("txst.chess@gmail.com", orgMeta("Maya Chess Club"));
  const UNCONFIRMED = await signup("txst.late@gmail.com", orgMeta("Late Club"), false);
  // Its name is taken on its campus, so the sign-up kept no organization for it.
  const NOROW = await signup("txst.robots@gmail.com", orgMeta("Robotics Club"));
  const search = (who, q) => asVal(who, "select public.organization_owner_search($1)", [q]);
  const names = (list) => list.map((p) => p.username);

  await expectOk(t("a closed organization account is made with no owner, and reads no student's profile or photo by itself"), async () => {
    const o = await one(db.query("select owner_status, verified from public.organizations where account_id = $1", [ORG]));
    check(o && o.owner_status === "none" && o.verified === false, JSON.stringify(o));
    check((await asVal(ORG, "select count(*)::int from public.profiles where id = $1", [MAYA.id])) === 0, "it reads a student's profile");
    check(!(await reads(ORG, MAYA.file)), "it reads a student's photo before any search");
  });

  let found;
  await expectOk(t("a name finds the people who could be its owner: from the start of a username or of a word of the name, an exact username first"), async () => {
    found = await search(ORG, "maya");
    // "maya" is nobody's whole username: usernames that start with it, then names that do, then a later word of a name.
    check(JSON.stringify(names(found)) === JSON.stringify(["mayatorres", "tdlm"]), JSON.stringify(found));
    check(JSON.stringify(names(await search(ORG, "  @MaxM "))) === JSON.stringify(["maxm"]), "an exact username, typed with @ and capitals");
    check(JSON.stringify(names(await search(ORG, "torres"))) === JSON.stringify(["mayatorres"]), "a last name");
    check(JSON.stringify(names(await search(ORG, "ma"))) === JSON.stringify(["marastaff", "maxm", "mayatorres", "tdlm"]), JSON.stringify(names(await search(ORG, "ma"))));
    check(JSON.stringify(names(await search(ORG, "aya"))) === "[]", "the middle of a name matched");
  });
  await expectOk(t("each match carries its id, name, username and photo's address, and nothing else"), async () => {
    const maya = found[0];
    check(JSON.stringify(Object.keys(maya).sort()) === JSON.stringify(["avatar_url", "full_name", "id", "username"]), JSON.stringify(Object.keys(maya)));
    check(maya.id === MAYA.id && maya.full_name === "Maya Torres" && maya.avatar_url === BASE + MAYA.file, JSON.stringify(maya));
  });
  await expectOk(t("left out: another campus's student, an unconfirmed one, a business, another organization; the campus's staff are found"), async () => {
    const all = names(await search(ORG, "may"));
    for (const out of ["mayaaway", "mayalate"]) check(!all.includes(out), `${out} was found`);
    check((await search(ORG, "Maya Shop")).length === 0 && (await search(ORG, "Maya Chess")).length === 0, "a business or an organization was found");
    check(JSON.stringify(names(await search(ORG, "mara"))) === JSON.stringify(["marastaff"]), "staff are not found");
  });
  await expectOk(t("nobody outside the campus is found by name: a student there not even by their whole username, a member of staff only by theirs"), async () => {
    check((await search(ORG, "mayaaway")).length === 0 && (await search(ORG, "Maya Away")).length === 0, "a student of another campus was found");
    for (const typed of ["mark", "markfa", "Mark Faraway", "faraway"]) check((await search(ORG, typed)).length === 0, `staff elsewhere found by "${typed}"`);
    check(JSON.stringify(names(await search(ORG, "@MarkFar"))) === JSON.stringify(["markfar"]), "staff elsewhere not found by their whole username");
  });
  await expectOk(t("an account without its organization searches nobody, and its campus is not one to search by"), async () => {
    check((await val("select count(*)::int from public.organizations where account_id = $1", [NOROW])) === 0, "the sign-up kept an organization");
    let message = "";
    try { await search(NOROW, "maya"); } catch (e) { message = e.message; }
    check(/Finish your organization/.test(message), message || "answered");
    check((await val("select count(*)::int from public.organization_owner_searches where account_id = $1", [NOROW])) === 0, "the refused search left a row");
  });
  await expectOk(t("what is typed is matched as it is (a % or _ finds only itself), and one character finds nobody and is not counted"), async () => {
    check((await search(ORG, "%%")).length === 0 && (await search(ORG, "__")).length === 0, "a wildcard matched");
    check(JSON.stringify(names(await search(ORG, "per_"))) === JSON.stringify(["per_cent"]), "an underscore in a username");
    const before = await val("select hour_searches from public.organization_owner_searches where account_id = $1", [ORG]);
    check((await search(ORG, "m")).length === 0 && (await search(ORG, " @ ")).length === 0 && (await search(ORG, null)).length === 0, "one character found someone");
    check((await val("select hour_searches from public.organization_owner_searches where account_id = $1", [ORG])) === before, "it was counted");
  });
  await expectOk(t("six at most"), async () => {
    for (let i = 0; i < 8; i++) await person(`zed${i}@txstate.edu`, `Zed Person${i}`, `zed.person${i}`);
    const list = await search(ORG, "zed");
    check(list.length === 6 && list[0].username === "zed.person0", JSON.stringify(names(list)));
  });

  await expectOk(t("a photo opens for the people a search handed to this account, and for nobody else's or anything else of theirs"), async () => {
    check(await reads(ORG, MAYA.file), "the photo of a person it was shown stays closed");
    check(!(await reads(ORG, ANA.file)), "the photo of a person it was never shown opens");
    check(!(await reads(OTHER, MAYA.file)), "another organization account, which searched for nobody, reads it");
    check(!(await reads(ORG, AWAY.file)), "the photo of a person left out of the search opens");
    await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [`posts/${MAYA.id}/p.jpg`, MAYA.id, MAYA.id]);
    await as(MAYA.id, () => db.query("insert into public.feed_posts (author_id, body, images) values ($1, 'hello', $2)", [MAYA.id, [`${BASE}posts/${MAYA.id}/p.jpg`]]));
    check(!(await reads(ORG, `posts/${MAYA.id}/p.jpg`)), "a post's photo of someone it was shown opens");
    await db.query("insert into storage.objects (bucket_id, name, owner, owner_id) values ('uploads', $1, $2::uuid, $3)", [`avatars/${MAYA.id}/old.jpg`, MAYA.id, MAYA.id]);
    check(!(await reads(ORG, `avatars/${MAYA.id}/old.jpg`)), "a file in their folder that is not their photo opens");
    check(await reads(ANA.id, MAYA.file), "a student no longer reads a student's photo");
  });
  await expectOk(t("a day later the photos close again, until a search hands the person out anew"), async () => {
    await db.query("update public.organization_owner_searches set shown_at = now() - interval '25 hours' where account_id = $1", [ORG]);
    check(!(await reads(ORG, MAYA.file)), "still open a day later");
    await search(ORG, "ana");
    check((await reads(ORG, ANA.file)) && !(await reads(ORG, MAYA.file)), "the list of a day ago was kept");
    check((await val("select cardinality(shown) from public.organization_owner_searches where account_id = $1", [ORG])) === 1, "the old list was not dropped");
  });

  await expectOk(t("the person picked is named by the username the search returned, and their photo stays open as its owner"), async () => {
    const r = await asVal(ORG, "select public.organization_account_set_owner($1)", [found[0].username]);
    check(r.owner_id === MAYA.id && r.owner_status === "invited", JSON.stringify(r));
    await db.query("update public.organization_owner_searches set shown = '{}' where account_id = $1", [ORG]);
    check(await reads(ORG, MAYA.file), "its named owner's photo is closed");
    const state = await asVal(ORG, "select public.organization_account_open()");
    check(state.owner.username === "mayatorres" && state.owner.avatar_url === BASE + MAYA.file, JSON.stringify(state.owner));
  });

  await expectError(t("a student may not search"), () => search(ANA.id, "maya"), "Only an organization account");
  await expectError(t("a business may not search"), () => search(BIZ, "maya"), "Only an organization account");
  await expectError(t("an organization account whose address is not confirmed may not search"), () => search(UNCONFIRMED, "maya"), "Only an organization account");
  await expectError(t("signed out, there is nothing to call"), () => asAnon(() => db.query("select public.organization_owner_search('maya')")), "permission denied");
  await expectOk(t("the list of who was shown is closed to the API, and so is asking about a photo signed out"), async () => {
    for (const who of [ORG, ANA.id]) {
      let refused = false;
      try { await as(who, () => db.query("select * from public.organization_owner_searches")); } catch (e) { refused = /permission denied/.test(e.message); }
      check(refused, `${who === ORG ? "an organization" : "a student"} reads the table`);
    }
    let refused = false;
    try { await asAnon(() => db.query("select public.organization_owner_photo_visible($1, $2)", [MAYA.id, MAYA.file])); } catch (e) { refused = /permission denied/.test(e.message); }
    check(refused, "signed out, the photo question answers");
    check((await asVal(ANA.id, "select public.organization_owner_photo_visible($1, $2)", [MAYA.id, MAYA.file])) === false, "it says yes to a student");
  });

  await expectOk(t("thirty searches an hour, then a wait; a hundred a day"), async () => {
    await db.query("update public.organization_owner_searches set hour_searches = 29, hour_start = now(), day_searches = 29, day_start = now() where account_id = $1", [OTHER]);
    await db.query("insert into public.organization_owner_searches (account_id, hour_searches, day_searches) values ($1, 29, 29) on conflict (account_id) do update set hour_searches = 29, day_searches = 29, hour_start = now(), day_start = now()", [OTHER]);
    check((await search(OTHER, "maya")).length === 2, "the thirtieth search was refused");
    let message = "";
    try { await search(OTHER, "maya"); } catch (e) { message = e.message; }
    check(/searched many times/.test(message), `the thirty-first: ${message || "answered"}`);
    check((await val("select hour_searches from public.organization_owner_searches where account_id = $1", [OTHER])) === 30, "a refused search was counted");
    await db.query("update public.organization_owner_searches set hour_start = now() - interval '61 minutes' where account_id = $1", [OTHER]);
    check((await search(OTHER, "maya")).length === 2, "still refused an hour later");
    check((await val("select hour_searches from public.organization_owner_searches where account_id = $1", [OTHER])) === 1, "the hour did not start again");
    await db.query("update public.organization_owner_searches set day_searches = 100, hour_searches = 0 where account_id = $1", [OTHER]);
    message = "";
    try { await search(OTHER, "maya"); } catch (e) { message = e.message; }
    check(/searched many times/.test(message), `past a hundred in a day: ${message || "answered"}`);
    await db.query("update public.organization_owner_searches set day_start = now() - interval '25 hours' where account_id = $1", [OTHER]);
    check((await search(OTHER, "maya")).length === 2, "still refused a day later");
  });

  await expectOk(t("an account that goes takes its row with it"), async () => {
    await db.query("delete from auth.users where id = $1", [OTHER]);
    check((await val("select count(*)::int from public.organization_owner_searches where account_id = $1", [OTHER])) === 0, "the row stayed");
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 86's schema exactly, a student's photo still opens for students; the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check(await reads(ANA.id, MAYA.file), "a student's photo closed for students after the rollback");
    await db.exec(read(MIGRATION));
    check(JSON.stringify(names(await search(ORG, "torres"))) === JSON.stringify(["mayatorres"]), "not applied again");
  });
  await db.close();
}

done("MIGRATION-87 ORGANIZATION OWNER SEARCH");
