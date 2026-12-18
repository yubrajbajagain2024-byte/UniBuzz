// Migration 86 (a suggestion never tells what its owner's Classes setting hides) against PGlite, in this repo's order
// and production's. Before it people_to_follow() left Classes kept to "Only me" out of the ranking and returned the
// number of shared courses for Classes kept to "Friends"; with it every shared course ranks, and how many are shared
// and which are returned only to someone who may open that person's Classes. A row that hides its courses is told
// apart from the rest of the campus by nothing but its place in the list. The columns are unchanged, signed out
// nothing answers, the migration re-runs, and its rollback restores migration 85's schema exactly.
import { boot, read, expectOk, done } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const MIGRATION = "migrations/20261220000000_follow_course_privacy.sql";
const ROLLBACK = "rollbacks/20261220000000_follow_course_privacy.down.sql";
const BEFORE = "20261219000000_buzz_professors.sql";
const check = (cond, message) => { if (!cond) throw new Error(message); };
const TERM = "Fall 2099";

for (const live of [false, true]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const t = (name) => tag + name;
  const { db, as, asAnon } = await boot({ upTo: BEFORE, live });
  const one = async (p) => (await p).rows[0];
  const rows = async (q, params = []) => (await db.query(q, params)).rows;
  const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
  const asRows = (uid, q, params = []) => as(uid, () => rows(q, params));
  const signup = async (email, meta) => (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id", [email, JSON.stringify(meta)])).rows[0].id;
  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");

  // A person on the campus: their Classes setting ("friends" is what a profile starts with), their courses this term,
  // and optionally a high school they show. Made a minute apart, so that ties fall in a known order (newest first).
  let made = 0;
  const person = async (key, fields = {}) => {
    const id = await signup(`${key}@txstate.edu`, { full_name: `${key[0].toUpperCase()}${key.slice(1)} Person`, academic_role: fields.professor ? "professor" : "student" });
    await db.query("update public.profiles set classes_visibility = $2, created_at = now() - make_interval(mins => $3) where id = $1", [id, fields.classes ?? "friends", ++made]);
    for (const code of fields.codes ?? []) await as(id, () => db.query("insert into public.profile_classes (user_id, term, code) values ($1, $2, $3)", [id, TERM, code]));
    if (fields.highSchool) await as(id, () => db.query("select public.set_background($1, null, true, false)", [fields.highSchool]));
    return id;
  };
  const P = {};
  P.me = await person("me", { codes: ["CS 3358", "MATH 2471"], highSchool: "Westlake High School" });
  P.open2 = await person("opentwo", { codes: ["CS 3358", "MATH 2471", "HIST 1310"], classes: "public" });
  P.friends2 = await person("friendstwo", { codes: ["CS 3358", "MATH 2471"] });
  P.private2 = await person("privatetwo", { codes: ["CS 3358", "MATH 2471"], classes: "private" });
  P.friends1 = await person("friendsone", { codes: ["CS 3358", "ART 1301"] });
  P.private1 = await person("privateone", { codes: ["MATH 2471"], classes: "private" });
  P.teaches = await person("teaches", { codes: ["CS 3358"], classes: "private", professor: true });
  P.openNone = await person("opennone", { codes: ["HIST 1310"], classes: "public" });
  P.school = await person("school", { highSchool: "Westlake HS" });
  P.filler = await person("filler");
  const HIDDEN = ["friends2", "private2", "friends1", "private1", "teaches"];
  check((await val("select university_id from public.profiles where id = $1", [P.me])) === TX, "the people are not at Texas State");

  const suggestions = (uid, limit = 60) => asRows(uid, "select * from public.people_to_follow($1)", [limit]);
  const nameOf = (id) => Object.keys(P).find((k) => P[k] === id) ?? id;
  const orderOf = (list) => list.map((r) => nameOf(r.id));
  const tiersHold = (list, tiers) => {
    const names = orderOf(list);
    let floor = -1;
    for (const tier of tiers) {
      const places = tier.map((k) => names.indexOf(k));
      check(places.every((p) => p >= 0), `${tier.join("/")} is missing: ${names.join(" > ")}`);
      check(Math.min(...places) > floor, `${tier.join("/")} is not after the tier before it: ${names.join(" > ")}`);
      floor = Math.max(...places);
    }
  };

  // --- Before the migration: what it changes ----------------------------------------------------------------------------
  let columnsBefore;
  await expectOk(t("without the migration: Classes kept to Only me do not rank, and the number is returned for Classes kept to Friends"), async () => {
    const list = await suggestions(P.me);
    columnsBefore = Object.keys(list[0]).join(",");
    const row = (key) => list.find((r) => r.id === P[key]);
    check(row("open2").shared_courses === 2 && JSON.stringify(row("open2").course_codes) === '["CS 3358","MATH 2471"]', JSON.stringify(row("open2")));
    check(row("friends2").shared_courses === 2 && row("friends1").shared_courses === 1 && row("friends2").course_codes.length === 0, "friends-only classes: " + JSON.stringify(row("friends2")));
    check(row("private2").shared_courses === 0 && row("private1").shared_courses === 0, "Only-me classes were counted");
    // Only me: after the shared high school, with the rest of the campus.
    tiersHold(list, [["open2", "friends2"], ["friends1"], ["school"], ["private2", "private1", "teaches", "openNone", "filler"]]);
  });

  await expectOk(t("the migration applies after 85 and re-runs cleanly; the columns are the same"), async () => {
    await db.exec(read(MIGRATION));
    await db.exec(read(MIGRATION));
    check(Object.keys((await suggestions(P.me))[0]).join(",") === columnsBefore, "the columns changed");
  });

  // --- With the migration ---------------------------------------------------------------------------------------------
  let list;
  await expectOk(t("every shared course ranks, whoever may read it: two shared before one, both before a shared high school, then the rest"), async () => {
    list = await suggestions(P.me);
    tiersHold(list, [["open2", "friends2", "private2"], ["friends1", "private1", "teaches"], ["school"], ["openNone", "filler"]]);
  });
  await expectOk(t("Classes open to everyone: the shared courses are counted and named, and no others"), async () => {
    const row = list.find((r) => r.id === P.open2);
    check(row.shared_courses === 2 && JSON.stringify(row.course_codes) === '["CS 3358","MATH 2471"]', JSON.stringify(row));
    const none = list.find((r) => r.id === P.openNone);
    check(none.shared_courses === 0 && none.course_codes.length === 0, "a course nobody shares was told: " + JSON.stringify(none));
  });
  await expectOk(t("Classes kept to Friends or to Only me: no number and no names, for a student and for a professor"), async () => {
    for (const key of HIDDEN) {
      const row = list.find((r) => r.id === P[key]);
      check(row.shared_courses === 0 && Array.isArray(row.course_codes) && row.course_codes.length === 0, `${key} tells its courses: ${JSON.stringify(row)}`);
    }
  });
  await expectOk(t("such a row says nothing the rest of the campus's rows do not: only its place in the list differs"), async () => {
    // Everything a row carries about what the two share, for someone who shares nothing with me at all.
    const shared = (r) => JSON.stringify([r.same_class, r.same_major, r.shared_courses, r.course_codes, r.same_high_school, r.high_school, r.same_hometown, r.hometown]);
    const nothing = shared(list.find((r) => r.id === P.filler));
    for (const key of HIDDEN) check(shared(list.find((r) => r.id === P[key])) === nothing, `${key}: ${shared(list.find((r) => r.id === P[key]))}`);
    check(!Object.keys(list[0]).some((k) => /score|rank|count|visib/.test(k)), "a rank or a setting is returned: " + Object.keys(list[0]).join(","));
  });
  await expectOk(t("someone who follows me is not my friend yet: still nothing; the caller's own setting changes nothing"), async () => {
    await as(P.friends2, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [P.friends2, P.me]));
    const row = (await suggestions(P.me)).find((r) => r.id === P.friends2);
    check(row.shared_courses === 0 && row.course_codes.length === 0, "a one-way follow told the courses: " + JSON.stringify(row));
    await as(P.friends2, () => db.query("delete from public.follows where follower_id = $1", [P.friends2]));
    await db.query("update public.profiles set classes_visibility = 'private' where id = $1", [P.me]);
    const mine = await suggestions(P.me);
    check(mine.find((r) => r.id === P.open2).shared_courses === 2 && mine.find((r) => r.id === P.private2).shared_courses === 0, "the caller's own setting changed what is told");
    await db.query("update public.profiles set classes_visibility = 'friends' where id = $1", [P.me]);
  });
  await expectOk(t("the other way round holds too: the person who hides their courses is suggested the classmate, and told only what that classmate shows"), async () => {
    const theirs = await suggestions(P.private2);
    const me = theirs.find((r) => r.id === P.me), open = theirs.find((r) => r.id === P.open2);
    check(me && me.shared_courses === 0 && me.course_codes.length === 0, "my friends-only courses were told: " + JSON.stringify(me));
    check(open.shared_courses === 2 && JSON.stringify(open.course_codes) === '["CS 3358","MATH 2471"]', JSON.stringify(open));
    const names = orderOf(theirs);
    check(names.indexOf("me") < names.indexOf("filler") && names.indexOf("me") < names.indexOf("school"), "a classmate does not rank for someone who hides their courses: " + names.join(" > "));
  });
  await expectOk(t("opening Classes to everyone is what tells them; closing them again takes it back"), async () => {
    await db.query("update public.profiles set classes_visibility = 'public' where id = $1", [P.private2]);
    const shown = (await suggestions(P.me)).find((r) => r.id === P.private2);
    check(shown.shared_courses === 2 && JSON.stringify(shown.course_codes) === '["CS 3358","MATH 2471"]', JSON.stringify(shown));
    await db.query("update public.profiles set classes_visibility = 'private' where id = $1", [P.private2]);
    const hidden = (await suggestions(P.me)).find((r) => r.id === P.private2);
    check(hidden.shared_courses === 0 && hidden.course_codes.length === 0, JSON.stringify(hidden));
  });
  await expectOk(t("who may call it is unchanged: signed-in people, nobody signed out"), async () => {
    check((await val("select has_function_privilege('authenticated', 'public.people_to_follow(integer)', 'execute')")) === true, "authenticated lost it");
    check((await val("select has_function_privilege('anon', 'public.people_to_follow(integer)', 'execute')")) === false, "anon may call it");
    let refused = false;
    try { await asAnon(() => db.query("select public.people_to_follow(5)")); } catch (e) { refused = /permission denied/.test(e.message); }
    check(refused, "anon ran people_to_follow()");
    check((await suggestions(P.me, 3)).length === 3 && (await suggestions(P.me, 1000)).length <= 60, "the limit");
  });

  // --- Rollback -------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores 85's schema exactly and the number comes back; the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    const reference = await boot({ upTo: BEFORE, live });
    const changed = diffCatalogs(await catalog(async (q) => (await reference.db.query(q)).rows), await catalog(async (q) => (await db.query(q)).rows));
    await reference.db.close();
    check(changed.length === 0, changed.join("; "));
    check((await suggestions(P.me)).find((r) => r.id === P.friends2).shared_courses === 2, "the rollback did not bring 84's function back");
    await db.exec(read(MIGRATION));
    check((await suggestions(P.me)).find((r) => r.id === P.friends2).shared_courses === 0, "not applied again");
  });
  await db.close();
}

done("MIGRATION-86 SUGGESTIONS AND HIDDEN COURSES");
