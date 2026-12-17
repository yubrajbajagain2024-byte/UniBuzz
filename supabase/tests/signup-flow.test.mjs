// Migration 84 (the sign-up flow) against PGlite, in this repo's order and production's. Accounts from before it are
// not sent back through the flow and a second run marks nobody; sign-up keeps "student or professor" and a first and
// last name; the account type is the person's to say until the flow is finished and nobody's afterwards; hometown and
// high school are read and written only by their owner, shown to others only where switched on; the course catalog is
// read by student-side accounts and written by none; onboarding_state() names the steps left empty;
// people_to_follow() ranks by class year, major, courses, high school, hometown and never names what its owner hides;
// organizations_to_follow() puts the major's organizations first; signed out, nothing new is reachable; the rollback
// restores migration 83's schema exactly, and the migration applies again.
import { boot, read, expectOk, expectError, done } from "./harness.mjs";
import { catalog, diffCatalogs } from "./catalog.mjs";

const MIGRATION = "migrations/20261218000000_signup_flow.sql";
const ROLLBACK = "rollbacks/20261218000000_signup_flow.down.sql";
const BEFORE = "20261217000000_buzz_students.sql";
const check = (cond, message) => { if (!cond) throw new Error(message); };
const TERM = "Fall 2099";

for (const live of [false, true]) {
  const tag = live ? "[production's order] " : "[repo order] ";
  const t = (name) => tag + name;
  const { db, mk, as, asAnon, asService } = await boot({ upTo: BEFORE, live });
  const one = async (p) => (await p).rows[0];
  const rows = async (q, params = []) => (await db.query(q, params)).rows;
  const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
  const asVal = (uid, q, params = []) => as(uid, () => val(q, params));
  const asRows = (uid, q, params = []) => as(uid, () => rows(q, params));
  const signup = async (email, meta, confirmed = true) => (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,$3) returning id", [email, JSON.stringify(meta), confirmed ? new Date() : null])).rows[0].id;
  const profile = (id) => one(db.query("select * from public.profiles where id = $1", [id]));
  const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
  const OTHER_U = await val("select id from public.universities where id <> $1 order by name limit 1", [TX]);
  const before = await catalog(async (q) => (await db.query(q)).rows);

  // --- Applying ---------------------------------------------------------------------------------------------------------
  const OLD = await mk("old@txstate.edu", "Olive Old");
  let between;
  await expectOk(t("the migration applies after 83; an account from before it is not sent through the flow; a second run marks nobody"), async () => {
    await db.exec(read(MIGRATION));
    check((await profile(OLD)).onboarded_at !== null, "an existing account has no onboarded_at");
    check((await profile(OLD)).academic_role === "student", "an existing account is not a student");
    between = await signup("between@txstate.edu", { full_name: "Bea Between", academic_role: "student" });
    check((await profile(between)).onboarded_at === null, "a new account starts finished");
    await db.exec(read(MIGRATION));
    check((await profile(between)).onboarded_at === null, "the second run marked an account that had not finished");
    check((await val("select term_system from public.universities where id = $1", [TX])) === "semester", "term_system");
  });

  // --- Sign-up -----------------------------------------------------------------------------------------------------------
  let PROF, STU;
  await expectOk(t("sign-up: a professor is kept as one, a first and last name make the name, a student is the default"), async () => {
    PROF = await signup("prof@txstate.edu", { first_name: " Grace ", last_name: "Hopper", academic_role: "professor" });
    STU = await signup("stu@txstate.edu", { full_name: "Sam Student", academic_role: "something" });
    const p = await profile(PROF), s = await profile(STU);
    check(p.academic_role === "professor" && p.role === "student" && p.full_name === "Grace Hopper" && p.onboarded_at === null && p.university_id === TX, JSON.stringify(p));
    check(s.academic_role === "student" && s.full_name === "Sam Student" && s.onboarded_at === null, JSON.stringify(s));
  });
  await expectOk(t("sign-up: only an account that came through the flow starts in it (the form, or a provider sign-in); one made without it starts finished"), async () => {
    const tool = await mk("tool@txstate.edu", "Tess Tool");
    check((await profile(tool)).onboarded_at !== null && (await profile(tool)).academic_role === "student", "an account made without the form was sent through the flow");
    // Supabase Auth keeps the provider in raw_app_meta_data, which the harness's auth.users has no column for.
    await db.exec("alter table auth.users add column if not exists raw_app_meta_data jsonb");
    const google = (await db.query("insert into auth.users (email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values ($1,$2,$3,now()) returning id", ["google@txstate.edu", JSON.stringify({ name: "Gia Google" }), JSON.stringify({ provider: "google", providers: ["google"] })])).rows[0].id;
    check((await profile(google)).onboarded_at === null && (await profile(google)).full_name === "Gia Google", "a provider sign-in has no form, so the flow asks: " + JSON.stringify(await profile(google)));
    const email = (await db.query("insert into auth.users (email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values ($1,$2,$3,now()) returning id", ["plain@txstate.edu", JSON.stringify({ full_name: "Pia Plain" }), JSON.stringify({ provider: "email", providers: ["email"] })])).rows[0].id;
    check((await profile(email)).onboarded_at !== null, "an email account made without the form was sent through the flow");
  });
  let BIZ, ORG;
  await expectOk(t("sign-up: a business and an organization account have no flow and are never professors"), async () => {
    BIZ = await signup("shop@gmail.com", { full_name: "Sam Shop", account_type: "business", business_name: "Sam's Shop", academic_role: "professor" });
    const b = await profile(BIZ);
    check(b.role === "business_owner" && b.academic_role === "student" && b.onboarded_at !== null, JSON.stringify(b));
    if ((await val("select count(*)::int from information_schema.columns where table_name = 'organizations' and column_name = 'account_id'")) > 0) {
      ORG = await signup("club@gmail.com", { account_type: "organization", organization_name: "Chess Society", organization_university_id: TX, academic_role: "professor" });
      const o = await profile(ORG);
      check(o.role === "organization" && o.academic_role === "student" && o.onboarded_at !== null, JSON.stringify(o));
    }
  });

  // --- Student or professor, and finishing ---------------------------------------------------------------------------------
  await expectOk(t("the account type is the person's to say until the flow is finished, and the flow finishes once"), async () => {
    check((await asVal(STU, "select public.set_academic_role('professor')")) === "professor", "not set");
    check((await asVal(STU, "select public.set_academic_role('student')")) === "student", "not set back");
    const state = await asVal(STU, "select public.onboarding_state()");
    check(state.onboarded === false && state.academic_role === "student", JSON.stringify(state));
    const at = await asVal(STU, "select public.finish_onboarding()");
    check(at, "no time");
    check(String(await asVal(STU, "select public.finish_onboarding()")) === String(at), "finishing twice moved the time");
    check((await asVal(STU, "select public.onboarding_state()")).onboarded === true, "not finished");
  });
  await expectError(t("afterwards the account type is refused in words"), () => asVal(STU, "select public.set_academic_role('professor')"), "Your account type is set");
  await expectError(t("an unknown account type is refused"), () => asVal(PROF, "select public.set_academic_role('dean')"), "Choose student or professor");
  await expectError(t("a business account has no account type to set"), () => asVal(BIZ, "select public.set_academic_role('professor')"), "not a student's or a professor's");
  await expectOk(t("a profile update cannot change the type or clear the flow once finished; before that it may set the type"), async () => {
    await as(STU, () => db.query("update public.profiles set academic_role = 'professor', onboarded_at = null where id = $1", [STU]));
    const s = await profile(STU);
    check(s.academic_role === "student" && s.onboarded_at !== null, JSON.stringify([s.academic_role, s.onboarded_at]));
    await as(PROF, () => db.query("update public.profiles set academic_role = 'student', onboarded_at = '2000-01-01' where id = $1", [PROF]));
    const p = await profile(PROF);
    check(p.academic_role === "student" && new Date(p.onboarded_at).getFullYear() > 2020, "the time is the database's: " + JSON.stringify([p.academic_role, p.onboarded_at]));
    await as(BIZ, () => db.query("update public.profiles set academic_role = 'professor' where id = $1", [BIZ]));
    check((await profile(BIZ)).academic_role === "student", "a business account became a professor");
    // The database's owner still changes one (support): the same flag grant_role() raises.
    await db.exec(`begin; select set_config('app.role_change', 'on', true); update public.profiles set academic_role = 'professor' where id = '${PROF}'; commit;`);
    check((await profile(PROF)).academic_role === "professor", "the owner could not change it");
  });
  await expectOk(t("the new columns are readable signed in (select * still works) and a start year is kept"), async () => {
    await as(STU, () => db.query("update public.profiles set start_year = 2024, graduation_year = 2028, program = 'Computer Science' where id = $1", [STU]));
    const r = await as(OLD, () => one(db.query("select * from public.profiles where id = $1", [STU])));
    check(r.start_year === 2024 && r.academic_role === "student" && r.onboarded_at, JSON.stringify(r));
  });
  await expectError(t("a start year out of range is refused"), () => as(STU, () => db.query("update public.profiles set start_year = 1800 where id = $1", [STU])), "profiles_start_year_check");

  // --- Hometown and high school -------------------------------------------------------------------------------------------
  await expectOk(t("background: empty at first, saved by its owner, hidden from others until switched on"), async () => {
    const empty = await asVal(STU, "select public.my_background()");
    check(empty.high_school === null && empty.hometown === null && empty.high_school_visible === false && empty.hometown_visible === false, JSON.stringify(empty));
    const saved = await asVal(STU, "select public.set_background($1, $2)", ["  Westlake   High School ", "Austin, TX"]);
    check(saved.high_school === "Westlake High School" && saved.hometown === "Austin, TX" && saved.high_school_visible === false && saved.hometown_visible === false, JSON.stringify(saved));
    const keys = await one(db.query("select high_school_key, hometown_key, hometown_region from public.profile_background where user_id = $1", [STU]));
    check(keys.high_school_key === "westlake" && keys.hometown_key === "austin" && keys.hometown_region === "tx", JSON.stringify(keys));
    const other = await asVal(OLD, "select public.shown_background($1)", [STU]);
    check(other.high_school === null && other.hometown === null, "a suggestions-only field was shown: " + JSON.stringify(other));
    const own = await asVal(STU, "select public.shown_background($1)", [STU]);
    check(own.high_school === "Westlake High School" && own.hometown === "Austin, TX", "the owner does not see their own");
    await asVal(STU, "select public.set_background($1, $2, false, true)", ["Westlake High School", "Austin, TX"]);
    const shown = await asVal(OLD, "select public.shown_background($1)", [STU]);
    check(shown.high_school === null && shown.hometown === "Austin, TX", JSON.stringify(shown));
  });
  await expectOk(t("background: a blocked person and a business account are shown nothing; a cleared field turns its switch off"), async () => {
    await as(STU, () => db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [STU, OLD]));
    const blocked = await asVal(OLD, "select public.shown_background($1)", [STU]);
    check(blocked.hometown === null, "a blocked person was shown the hometown");
    await as(STU, () => db.query("delete from public.blocks where blocker_id = $1", [STU]));
    const biz = await asVal(BIZ, "select public.shown_background($1)", [STU]);
    check(biz.hometown === null, "a business account was shown the hometown");
    const cleared = await asVal(STU, "select public.set_background($1, $2, true, true)", ["Westlake High School", " "]);
    check(cleared.hometown === null && cleared.hometown_visible === false && cleared.high_school_visible === true, JSON.stringify(cleared));
    await asVal(STU, "select public.set_background($1, $2)", ["Westlake High School", "Austin, TX"]);
  });
  await expectError(t("background: the table itself is closed to signed-in people"), () => as(OLD, () => db.query("select * from public.profile_background")), "permission denied");
  await expectError(t("background: and to writes"), () => as(STU, () => db.query("update public.profile_background set hometown_visible = true")), "permission denied");
  await expectError(t("background: a business account has none"), () => asVal(BIZ, "select public.set_background('A High', 'Austin')"), "no hometown or high school");
  await expectError(t("background: one letter is not a hometown"), () => asVal(STU, "select public.set_background(null, 'A')"), "Enter your hometown");
  await expectOk(t("how text is compared: majors, high schools, hometowns"), async () => {
    const k = async (fn, v) => val(`select public.${fn}($1)`, [v]);
    for (const m of ["Computer Science", "B.S. in Computer Science", "BS Computer Science", "Bachelor of Science in Computer Science", "computer science major", "Department of Computer Science", "Computer Science Department"]) check((await k("major_key", m)) === "computer science", `major_key(${m}) = ${await k("major_key", m)}`);
    check((await k("major_key", "Master of Business Administration")) === "master of business administration", "a spelled-out degree with no major lost its name");
    check((await k("major_key", "Mathematics")) === "mathematics" && (await k("major_key", "  ")) === null, "major_key");
    for (const s of ["Westlake High School", "Westlake HS", "westlake high", "WESTLAKE SENIOR HIGH SCHOOL"]) check((await k("school_key", s)) === "westlake", `school_key(${s}) = ${await k("school_key", s)}`);
    check((await k("place_key", "São Paulo, Brazil")) === "sao paulo" && (await k("place_region", "Austin, Texas")) === "tx" && (await k("place_region", "Austin")) === null && (await k("place_region", "Kathmandu, Nepal")) === "nepal", "places");
  });

  // --- The course catalog ---------------------------------------------------------------------------------------------------
  await expectOk(t("the catalog: loaded by the database's owner, tidied, counted; a second load updates and may replace"), async () => {
    const r = await val("select public.course_catalog_import($1, $2::jsonb)", [TX, JSON.stringify([{ code: "cs3358", title: " Data   Structures " }, { code: "CS 1428", title: "Foundations of Computer Science I" }, { code: "MATH 2471", title: "Calculus I" }, { code: "x", title: "Too short" }, { code: "ENG 1310", title: "" }])]);
    check(r.saved === 3 && r.skipped === 2 && r.total === 3, JSON.stringify(r));
    const again = await val("select public.course_catalog_import($1, $2::jsonb, true)", [TX, JSON.stringify([{ code: "CS 3358", title: "Data Structures and Algorithms" }, { code: "CS 1428", title: "Foundations of Computer Science I" }, { code: "MATH 2471", title: "Calculus I" }, { code: "HIST 1310", title: "History of the United States to 1877" }])]);
    check(again.saved === 4 && again.removed === 0 && again.total === 4, JSON.stringify(again));
    await val("select public.course_catalog_import($1, $2::jsonb)", [OTHER_U, JSON.stringify([{ code: "CS 3358", title: "Somewhere else" }, { code: "ZOO 1000", title: "Zoology" }])]);
  });
  await expectOk(t("the catalog: searched by code with or without the space, and by title, in the caller's own university only"), async () => {
    const codes = async (q) => (await asRows(STU, "select code, title from public.course_catalog_search($1)", [q])).map((r) => r.code);
    check(JSON.stringify(await codes("cs33")) === '["CS 3358"]', "cs33: " + (await codes("cs33")));
    check(JSON.stringify(await codes("CS 3")) === '["CS 3358"]', "CS 3: " + (await codes("CS 3")));
    check(JSON.stringify(await codes("calc")) === '["MATH 2471"]', "calc: " + (await codes("calc")));
    check(JSON.stringify(await codes("cs")) === '["CS 1428","CS 3358"]', "cs: " + (await codes("cs")));
    check(JSON.stringify(await codes("%")) === JSON.stringify(await codes("")), "a wildcard was taken as one");
    check((await codes("")).length === 4 && !(await codes("")).includes("ZOO 1000"), "the empty search: " + (await codes("")));
    check((await asRows(STU, "select title from public.course_catalog where code = 'CS 3358'")).length === 2, "the table is not readable by a student");
    check((await asRows(BIZ, "select 1 from public.course_catalog")).length === 0, "a business account reads the catalog");
    if (ORG) check((await asRows(ORG, "select 1 from public.course_catalog")).length === 0, "an organization account reads the catalog");
  });
  await expectError(t("the catalog: no student writes it"), () => as(STU, () => db.query("insert into public.course_catalog (university_id, code, title) values ($1, 'CS 9999', 'Made up')", [TX])), "permission denied");
  await expectError(t("the catalog: no student loads it"), () => asVal(STU, "select public.course_catalog_import($1, '[]'::jsonb)", [TX]), "permission denied");
  await expectOk(t("the catalog: the service role loads it"), async () => {
    const r = await asService(() => val("select public.course_catalog_import($1, $2::jsonb)", [TX, JSON.stringify([{ code: "PHYS 1430", title: "Mechanics" }])]));
    check(r.saved === 1 && r.total === 5, JSON.stringify(r));
  });

  // --- What was skipped -------------------------------------------------------------------------------------------------------
  await expectOk(t("onboarding_state(): names the empty steps in order and drops each as it is filled"), async () => {
    const NEW = await signup("new@txstate.edu", { first_name: "Nia", last_name: "New" });
    const missing = async (uid) => (await asVal(uid, "select public.onboarding_state()")).missing.join(",");
    check((await missing(NEW)) === "academic,courses,background,profile", await missing(NEW));
    await as(NEW, () => db.query("update public.profiles set program = 'Biology' where id = $1", [NEW]));
    check((await missing(NEW)).startsWith("academic"), "a student with no class year is not missing 'academic'");
    await as(NEW, () => db.query("update public.profiles set graduation_year = 2029 where id = $1", [NEW]));
    check((await missing(NEW)) === "courses,background,profile", await missing(NEW));
    await as(NEW, () => db.query("insert into public.profile_classes (user_id, term, code) values ($1, 'Spring 2001', 'BIO 1330')", [NEW]));
    check((await missing(NEW)).startsWith("courses"), "a class in a term that ended counted");
    await as(NEW, () => db.query("insert into public.profile_classes (user_id, term, code) values ($1, $2, 'BIO 1330')", [NEW, TERM]));
    await asVal(NEW, "select public.set_background(null, 'Dallas, TX')");
    check((await missing(NEW)) === "profile", await missing(NEW));
    await as(NEW, () => db.query("update public.profiles set bio = 'Hello', avatar_url = 'https://example.com/a.jpg' where id = $1", [NEW]));
    check((await missing(NEW)) === "", await missing(NEW));
    // A professor has no class year to give.
    await db.exec(`begin; select set_config('app.role_change', 'on', true); update public.profiles set program = 'Computer Science', graduation_year = null where id = '${PROF}'; commit;`);
    check(!(await missing(PROF)).includes("academic"), "a professor with a department is missing 'academic'");
    const biz = await asVal(BIZ, "select public.onboarding_state()");
    check(biz.onboarded === true && biz.missing.length === 0, JSON.stringify(biz));
    await db.query("delete from auth.users where id = $1", [NEW]);
  });

  // --- People to follow ---------------------------------------------------------------------------------------------------------
  const person = async (key, fields = {}) => {
    const id = await signup(`${key}@txstate.edu`, { full_name: `${key[0].toUpperCase()}${key.slice(1)} Person`, academic_role: fields.professor ? "professor" : "student" }, fields.confirmed !== false);
    await db.exec(`begin; select set_config('app.role_change', 'on', true); update public.profiles set program = ${fields.program ? `'${fields.program}'` : "null"}, graduation_year = ${fields.year ?? "null"}, classes_visibility = '${fields.classes ?? "friends"}'${fields.university ? `, university_id = '${fields.university}'` : ""} where id = '${id}'; commit;`);
    for (const code of fields.codes ?? []) await as(id, () => db.query("insert into public.profile_classes (user_id, term, code) values ($1, $2, $3)", [id, TERM, code]));
    if (fields.highSchool || fields.hometown) await asVal(id, "select public.set_background($1, $2, $3, $4)", [fields.highSchool ?? null, fields.hometown ?? null, fields.showSchool === true, fields.showTown === true]);
    return id;
  };
  const P = {};
  await expectOk(t("people to follow: the people, and me: Class of 2028, Computer Science, two classes, Westlake, Austin TX"), async () => {
    P.me = await person("me", { program: "Computer Science", year: 2028, codes: ["CS 3358", "MATH 2471"], highSchool: "Westlake High School", hometown: "Austin, TX" });
    P.classMajor = await person("classmajor", { program: "B.S. in Computer Science", year: 2028 });
    P.classOnly = await person("classonly", { program: "History", year: 2028 });
    P.major = await person("major", { program: "computer science", year: 2027 });
    P.prof = await person("prof2", { program: "Department of Computer Science", year: 2028, professor: true });
    P.courses = await person("courses", { codes: ["CS 3358", "MATH 2471", "HIST 1310"], classes: "public" });
    P.courseFriends = await person("coursefriends", { codes: ["CS 3358"] });
    P.coursePrivate = await person("courseprivate", { codes: ["CS 3358", "MATH 2471"], classes: "private" });
    P.schoolShown = await person("schoolshown", { highSchool: "Westlake HS", showSchool: true });
    P.schoolHidden = await person("schoolhidden", { highSchool: "westlake high" });
    P.townShown = await person("townshown", { hometown: "Austin, Texas", showTown: true });
    P.townCity = await person("towncity", { hometown: "Austin" });
    P.townElsewhere = await person("townelsewhere", { hometown: "Austin, MN", showTown: true });
    P.filler = await person("filler", { program: "Nursing", year: 2026 });
    P.followed = await person("followed", { program: "Computer Science", year: 2028 });
    P.blocked = await person("blocked", { program: "Computer Science", year: 2028 });
    P.unconfirmed = await person("unconfirmed", { program: "Computer Science", year: 2028, confirmed: false });
    P.banned = await person("banned", { program: "Computer Science", year: 2028 });
    P.elsewhere = await person("elsewhere", { program: "Computer Science", year: 2028, university: OTHER_U });
    await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [P.banned]);
    await as(P.me, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [P.me, P.followed]));
    await as(P.blocked, () => db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [P.blocked, P.me]));
  });
  const suggestions = (uid, limit = 60) => asRows(uid, "select * from public.people_to_follow($1)", [limit]);
  const nameOf = (id) => Object.keys(P).find((k) => P[k] === id) ?? id;
  let list;
  await expectOk(t("people to follow: class year, then major, then courses, then high school, then hometown, then the rest of the campus"), async () => {
    list = await suggestions(P.me);
    // Among the people made for this check: the accounts of the checks above are on the campus too.
    const known = list.filter((r) => nameOf(r.id) !== r.id);
    const at = (key) => known.findIndex((r) => r.id === P[key]);
    const order = known.map((r) => nameOf(r.id)).join(" > ");
    for (const key of ["classMajor", "classOnly", "major", "prof", "courses", "courseFriends", "schoolShown", "schoolHidden", "townShown", "townCity", "coursePrivate", "townElsewhere", "filler"]) check(at(key) >= 0, `${key} is missing: ${order}`);
    check(at("classMajor") === 0 && at("classOnly") === 1, "class year first, more shared before less: " + order);
    const tiers = [["major", "prof"], ["courses"], ["courseFriends"], ["schoolShown", "schoolHidden"], ["townShown", "townCity"], ["coursePrivate", "townElsewhere", "filler"]];
    let floor = 1;
    for (const tier of tiers) {
      const places = tier.map(at);
      check(Math.min(...places) > floor, `${tier.join("/")} is not after the tier before it: ${order}`);
      floor = Math.max(...places);
    }
  });
  await expectOk(t("people to follow: nobody I follow, nobody blocked, unconfirmed, banned, at another university, no business, not me"), async () => {
    const ids = new Set(list.map((r) => r.id));
    for (const key of ["me", "followed", "blocked", "unconfirmed", "banned", "elsewhere"]) check(!ids.has(P[key]), `${key} is suggested`);
    check(!ids.has(BIZ) && !(ORG && ids.has(ORG)), "a business or an organization account is suggested");
  });
  await expectOk(t("people to follow: why, as far as I may already see"), async () => {
    const row = (key) => list.find((r) => r.id === P[key]);
    check(row("classMajor").same_class === true && row("classMajor").same_major === true && row("classOnly").same_major === false, "class and major flags");
    check(row("prof").same_class === false && row("prof").same_major === true && row("prof").academic_role === "professor", "a professor shares a department, not a class year: " + JSON.stringify(row("prof")));
    check(row("courses").shared_courses === 2 && JSON.stringify(row("courses").course_codes) === '["CS 3358","MATH 2471"]', "public classes are named: " + JSON.stringify(row("courses")));
    check(row("courseFriends").shared_courses === 1 && row("courseFriends").course_codes.length === 0, "friends-only classes were named: " + JSON.stringify(row("courseFriends")));
    check(row("coursePrivate").shared_courses === 0 && row("coursePrivate").course_codes.length === 0, "Only-me classes were counted");
    check(row("schoolShown").same_high_school === true && row("schoolShown").high_school === "Westlake HS", "a shown high school is not named");
    check(row("schoolHidden").same_high_school === false && row("schoolHidden").high_school === null, "a suggestions-only high school was named: " + JSON.stringify(row("schoolHidden")));
    check(row("townShown").same_hometown === true && row("townShown").hometown === "Austin, Texas", "a shown hometown is not named");
    check(row("townCity").same_hometown === false && row("townCity").hometown === null, "a suggestions-only hometown was named");
    check(row("townElsewhere").same_hometown === false && row("townElsewhere").hometown === null, "Austin, MN matched Austin, TX");
    check(!("score" in row("filler")), "the rank is returned");
  });
  await expectOk(t("people to follow: friends see the shared codes; the limit holds; an account with no flow gets nothing"), async () => {
    await as(P.courseFriends, () => db.query("insert into public.follows (follower_id, followee_id) values ($1, $2)", [P.courseFriends, P.me]));
    const before = (await suggestions(P.me)).find((r) => r.id === P.courseFriends);
    check(before.course_codes.length === 0, "one-way follow named the codes");
    check((await suggestions(P.me, 3)).length === 3 && (await suggestions(P.me, 0)).length === 1 && (await suggestions(P.me, 1000)).length <= 60, "the limit");
    check((await suggestions(BIZ)).length === 0, "a business account is given suggestions");
    await as(P.courseFriends, () => db.query("delete from public.follows where follower_id = $1", [P.courseFriends]));
  });

  // --- Organizations to follow ---------------------------------------------------------------------------------------------------
  const O = {};
  await expectOk(t("organizations to follow: the campus's organizations"), async () => {
    const org = async (key, name, kind, description, extra = {}) => { O[key] = await val("insert into public.organizations (university_id, name, kind, description, verified, status) values ($1, $2, $3, $4, $5, $6) returning id", [extra.university ?? TX, name, kind, description, extra.verified ?? false, extra.status ?? "active"]); };
    await org("dept", "Department of Computer Science", "department", "Advising, labs and news for majors.");
    await org("acm", "ACM", "club", "For students who love computer science and programming contests.", { verified: true });
    await org("council", "Class Council", "organization", "Events for the Class of 2028.");
    await org("austin", "Austin Bobcats", "club", "Rides home and meetups for students from the Austin area.");
    await org("alumni", "Chaps on Campus", "club", "Westlake graduates at Texas State.");
    await org("chess", "Chess Club", "club", "Weekly games in the library.", { verified: true });
    await org("texas", "Texas Two-Step Club", "club", "Dancing every Thursday.");
    await org("nepal", "Nepalese Student Association", "club", "Dashain, Tihar and momo nights.");
    await org("hidden", "Computer Science Mentors", "club", "computer science", { status: "hidden" });
    await org("followed", "Computer Science Tutors", "club", "computer science tutoring");
    await org("elsewhere", "Computer Science Society", "club", "computer science", { university: OTHER_U });
    await as(P.me, () => db.query("insert into public.organization_follows (organization_id, user_id) values ($1, $2)", [O.followed, P.me]));
  });
  const orgs = (uid, limit = 50) => asRows(uid, "select * from public.organizations_to_follow($1)", [limit]);
  const orgOf = (id) => Object.keys(O).find((k) => O[k] === id) ?? id;
  await expectOk(t("organizations to follow: the major's department, then its clubs, then the class year, the hometown, the high school, then the rest"), async () => {
    const got = await orgs(P.me);
    const order = got.map((r) => `${orgOf(r.id)}:${r.reason ?? "-"}`).join(" > ");
    check(order.startsWith("dept:major > acm:major > council:class > austin:hometown > alumni:high_school > "), order);
    check(order.endsWith("chess:- > nepal:- > texas:-"), "the rest, verified first: " + order);
    const ids = new Set(got.map((r) => r.id));
    check(!ids.has(O.hidden) && !ids.has(O.followed) && !ids.has(O.elsewhere), "a hidden, followed or other campus's organization is listed: " + order);
    check((await orgs(P.me, 2)).length === 2, "the limit");
  });
  await expectOk(t("organizations to follow: a hometown's country finds its club; the campus's own state does not match every club"), async () => {
    await asVal(P.filler, "select public.set_background(null, 'Kathmandu, Nepal')");
    const nepali = await orgs(P.filler);
    check(nepali[0].id === O.nepal && nepali[0].reason === "hometown", nepali.map((r) => `${orgOf(r.id)}:${r.reason ?? "-"}`).join(" > "));
    await asVal(P.filler, "select public.set_background(null, 'Houston, Texas')");
    const texan = await orgs(P.filler);
    check(texan.every((r) => r.reason === null), "a Texan at Texas State matched: " + texan.map((r) => `${orgOf(r.id)}:${r.reason ?? "-"}`).join(" > "));
    check((await orgs(BIZ)).length === 0, "a business account is given organizations");
  });

  // --- Signed out ---------------------------------------------------------------------------------------------------------------
  await expectOk(t("signed out, nothing new is reachable"), async () => {
    const functions = await rows(`select p.oid::regprocedure::text as f from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
      and p.proname in ('fold_text','major_key','school_key','place_key','place_region','us_state_code','suggestable_account','profiles_keep_onboarding','profile_background_keys','my_background','set_background','shown_background','set_academic_role','finish_onboarding','onboarding_state','course_catalog_search','course_catalog_import','people_to_follow','organizations_to_follow')`);
    check(functions.length === 0, "anon may run " + functions.map((r) => r.f).join(", "));
    for (const table of ["course_catalog", "profile_background"]) check((await val("select has_table_privilege('anon', $1, 'select')", [`public.${table}`])) === false, `anon reads ${table}`);
    for (const column of ["academic_role", "start_year", "onboarded_at"]) check((await val("select has_column_privilege('anon', 'public.profiles', $1, 'select')", [column])) === false, `anon reads profiles.${column}`);
    let refused = false;
    try { await asAnon(() => db.query("select public.people_to_follow(5)")); } catch (e) { refused = /permission denied/.test(e.message); }
    check(refused, "anon ran people_to_follow()");
    const internal = await rows(`select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname in ('place_key','place_region','us_state_code','suggestable_account','profiles_keep_onboarding','profile_background_keys','course_catalog_import')`);
    check(internal.length === 0, "a signed-in caller may run the internal " + internal.map((r) => r.proname).join(", "));
  });

  // --- Rolling back -------------------------------------------------------------------------------------------------------------
  await expectOk(t("the rollback restores migration 83's schema exactly, sign-up still works, and the migration applies again"), async () => {
    await db.exec(read(ROLLBACK));
    const changed = diffCatalogs(before, await catalog(async (q) => (await db.query(q)).rows));
    check(changed.length === 0, changed.slice(0, 12).join("; "));
    const again = await signup("again@txstate.edu", { first_name: "Ana", last_name: "Again", academic_role: "professor" });
    check((await profile(again)).full_name === "again", "migration 82's trigger is not back: " + (await profile(again)).full_name);
    check((await one(db.query("select count(*)::int as n from public.profile_classes where user_id = $1", [P.me]))).n === 2, "the classes did not stay");
    await db.exec(read(ROLLBACK));
    await db.exec(read(MIGRATION));
    check((await profile(again)).onboarded_at !== null && (await val("select count(*)::int from public.course_catalog")) === 0, "the second apply");
  });
}

done("MIGRATION-84 SIGN-UP FLOW");
