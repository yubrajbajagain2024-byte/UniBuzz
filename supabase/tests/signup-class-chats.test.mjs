// The sign-up flow's course step and the class group chats, against PGlite in production's order (no migration of its
// own: the step is the profile's "Add a class" form since 2026-12-18, so it writes through the Classes tab's own
// queries, packages/shared/src/queries/profile-page.ts, onto migrations 24 and 25). What the owner asked the step to
// guarantee, held here to what the database really does with the row the form sends:
//  * a class added while signing up keeps its subject and number, section, semester, days, times and room;
//  * it puts the person in the one chat of their university, semester, course and section, and in no other;
//  * nobody is ever in a chat twice, whatever is saved again, changed or added back;
//  * the chat, its members and its messages are gone once the semester has ended (the daily rollover), which is what
//    the step's notice promises.
//
// The client here is an imitation: it turns the three calls those queries make on profile_classes into SQL and runs
// them as the person, under row-level security. That the real API takes them the same way is what the Classes tab has
// done on production since migration 24, and what a staging walk of the step shows (docs/testing.md). The daily
// schedule itself (pg_cron) is not in PGlite: the rollover is called here for the day the job would run.
import { register } from "node:module";
import { boot, expectOk, done } from "./harness.mjs";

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
const { addProfileClass, updateProfileClass, removeProfileClass } = await import("../../packages/shared/src/queries/profile-page.ts");
const { joinClassCode, pickableTerms, courseChatName, CLASS_CHAT_EXPIRY_NOTICE } = await import("../../packages/shared/src/profile.ts");

const { db, mk, as } = await boot({ live: true });
const check = (cond, msg) => { if (!cond) throw new Error(msg); };
const one = async (p) => (await p).rows[0];
const rows = async (q, params = []) => (await db.query(q, params)).rows;
const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };

/** A Supabase client signed in as `uid`: only what the class queries send to profile_classes, answered as the API answers. */
function clientFor(uid) {
  return {
    from(table) {
      check(table === "profile_classes", `only profile_classes here, not ${table}`);
      const q = { op: "select", row: null, id: null };
      const cell = (k, v) => (k === "meetings" ? JSON.stringify(v) : v);
      const run = () =>
        as(uid, async () => {
          try {
            if (q.op === "insert") {
              const cols = Object.keys(q.row);
              return { data: await one(db.query(`insert into public.profile_classes (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, cols.map((c) => cell(c, q.row[c])))), error: null };
            }
            if (q.op === "update") {
              const cols = Object.keys(q.row);
              const row = await one(db.query(`update public.profile_classes set ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} where id = $${cols.length + 1} returning *`, [...cols.map((c) => cell(c, q.row[c])), q.id]));
              // PostgREST's answer to .single() when row-level security let no row through.
              return row ? { data: row, error: null } : { data: null, error: { message: "no row", code: "PGRST116" } };
            }
            if (q.op === "delete") {
              await db.query("delete from public.profile_classes where id = $1", [q.id]);
              return { data: null, error: null };
            }
            throw new Error("this imitation only adds, changes and removes");
          } catch (e) {
            return { data: null, error: { message: e.message, code: e.code } };
          }
        });
      const chain = {
        insert: (row) => { q.op = "insert"; q.row = row; return chain; },
        update: (row) => { q.op = "update"; q.row = row; return chain; },
        delete: () => { q.op = "delete"; return chain; },
        eq: (col, v) => { check(col === "id", `only by id here, not ${col}`); q.id = v; return chain; },
        select: () => chain,
        single: () => chain,
        then: (resolve, reject) => run().then(resolve, reject),
      };
      return chain;
    },
  };
}

// --- Who is here ------------------------------------------------------------------------------------------------------
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const OTHER_U = await val("select id from public.universities where id <> $1 order by name limit 1", [TX]);
/** A sign-up as the form makes it (migration 84): the account starts inside the flow, its university read from the address. */
const signup = async (email, meta) => (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id", [email, JSON.stringify(meta)])).rows[0].id;
const NIA = await signup("nia@txstate.edu", { first_name: "Nia", last_name: "New", academic_role: "student" });
const OMAR = await signup("omar@txstate.edu", { first_name: "Omar", last_name: "Next", academic_role: "student" });
const PAT = await signup("pat@txstate.edu", { first_name: "Pat", last_name: "Other", academic_role: "student" });
const PROF = await signup("prof@txstate.edu", { first_name: "Grace", last_name: "Teach", academic_role: "professor" });
// One student of another campus: the same course, section and semester there is another class.
const AWAY = await mk("away@txstate.edu", "Ari Away");
await db.query("update public.profiles set university_id = $2 where id = $1", [AWAY, OTHER_U]);

// The semesters the step offers are the Classes tab's: this one, the next, and the last one (already over).
const [NOW_TERM, NEXT_TERM, LAST_TERM] = pickableTerms(new Date());
const CODE = joinClassCode("cs", "3358");
const MEETINGS = [{ days: ["wed", "mon"], start: "10:00", end: "10:50" }, { days: ["fri"], start: "13:00", end: "14:15" }];
const groupOf = (id) => one(db.query("select * from public.course_groups where id = $1", [id]));
const memberships = (conversationId, uid) => val("select count(*)::int from public.conversation_members where conversation_id = $1 and user_id = $2", [conversationId, uid]);
const membersOf = async (conversationId) => (await rows("select user_id from public.conversation_members where conversation_id = $1", [conversationId])).map((r) => r.user_id);
const chatsOf = (uid) => val("select count(*)::int from public.conversation_members m join public.course_groups g on g.conversation_id = m.conversation_id where m.user_id = $1", [uid]);

// --- The class the step saves -------------------------------------------------------------------------------------------
let niaClass, group;
await expectOk("a student still signing up adds a class as on the profile: subject and number, section, semester, days, times and room are kept", async () => {
  check((await one(db.query("select onboarded_at, university_id, academic_role from public.profiles where id = $1", [NIA]))).onboarded_at === null, "the account is not inside the sign-up flow");
  niaClass = await addProfileClass(clientFor(NIA), NIA, { term: NOW_TERM, code: CODE, title: " Data Structures ", section: " 001 ", meetings: MEETINGS, location: " Derrick Hall 240 " });
  check(niaClass.code === "CS 3358" && niaClass.section === "001" && niaClass.term === NOW_TERM && niaClass.title === "Data Structures" && niaClass.location === "Derrick Hall 240", JSON.stringify(niaClass));
  // The days in the week's order, as the form's own query sorts them (jsonb keeps no key order: compared field by field).
  const kept = niaClass.meetings.map((m) => `${m.days.join("+")} ${m.start}-${m.end}`).join("; ");
  check(kept === "mon+wed 10:00-10:50; fri 13:00-14:15", "days and times: " + kept);
});
await expectOk("saving it put them in the chat of their university, semester, course and section, once, and told them", async () => {
  check(niaClass.course_group_id, "the class joined no chat");
  group = await groupOf(niaClass.course_group_id);
  check(group.university_id === TX && group.term === NOW_TERM && group.code === "CS 3358" && group.section === "001", JSON.stringify(group));
  const chat = await one(db.query("select type, name from public.conversations where id = $1", [group.conversation_id]));
  check(chat.type === "group" && chat.name === courseChatName("CS 3358", "001", NOW_TERM), JSON.stringify(chat));
  check((await memberships(group.conversation_id, NIA)) === 1, "not a member exactly once");
  check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'dedupe' = $2", [NIA, `course_join:${group.id}`])) === 1, "no notice of the chat, or more than one");
});
let omarClass;
await expectOk("a classmate with the same course, section and semester lands in the same chat: two members, each once", async () => {
  omarClass = await addProfileClass(clientFor(OMAR), OMAR, { term: NOW_TERM, code: joinClassCode("CS", "3358"), section: "001" });
  check(omarClass.course_group_id === group.id, "the classmate got another chat");
  const m = await membersOf(group.conversation_id);
  check(m.length === 2 && m.includes(NIA) && m.includes(OMAR), "members: " + m.length);
  check((await val("select count(*)::int from public.course_groups where university_id = $1 and term = $2 and code = 'CS 3358' and section = '001'", [TX, NOW_TERM])) === 1, "more than one chat for one section");
});
await expectOk("another section, another semester and another university are each another chat", async () => {
  const section = await addProfileClass(clientFor(PAT), PAT, { term: NOW_TERM, code: CODE, section: "002" });
  const semester = await addProfileClass(clientFor(PAT), PAT, { term: NEXT_TERM, code: CODE, section: "001" });
  const campus = await addProfileClass(clientFor(AWAY), AWAY, { term: NOW_TERM, code: CODE, section: "001" });
  const ids = [group.id, section.course_group_id, semester.course_group_id, campus.course_group_id];
  check(ids.every(Boolean) && new Set(ids).size === 4, "the four classes share a chat or miss one: " + JSON.stringify(ids));
  check((await groupOf(campus.course_group_id)).university_id === OTHER_U, "the other campus's class is not in its own campus's chat");
  for (const uid of [PAT, AWAY]) check((await memberships(group.conversation_id, uid)) === 0, "someone of another section, semester or campus is in the first chat");
});
await expectOk("a class without a section, and one in a semester that has ended, join no chat", async () => {
  const bare = await addProfileClass(clientFor(OMAR), OMAR, { term: NOW_TERM, code: joinClassCode("HIST", "1310") });
  const over = await addProfileClass(clientFor(OMAR), OMAR, { term: LAST_TERM, code: joinClassCode("ENG", "1310"), section: "001" });
  check(bare.course_group_id === null && over.course_group_id === null, JSON.stringify([bare.course_group_id, over.course_group_id]));
  check((await chatsOf(OMAR)) === 1, "Omar is in more chats than his one section's");
});
await expectOk("a professor who gives a section is in that section's chat too, as from the profile", async () => {
  const taught = await addProfileClass(clientFor(PROF), PROF, { term: NOW_TERM, code: CODE, section: "001" });
  check(taught.course_group_id === group.id && (await memberships(group.conversation_id, PROF)) === 1, "the professor is not in the section's chat once");
});

// --- Never twice ---------------------------------------------------------------------------------------------------------
await expectOk("saving the class again, with new times and room, keeps the one membership and the one chat", async () => {
  const again = await updateProfileClass(clientFor(NIA), niaClass.id, { term: NOW_TERM, code: CODE, title: "Data Structures", section: "001", meetings: [{ days: ["tue", "thu"], start: "09:30", end: "10:50" }], location: "Alkek 101" });
  check(again.course_group_id === group.id && again.location === "Alkek 101", JSON.stringify(again));
  check((await memberships(group.conversation_id, NIA)) === 1, "saved again, a member " + (await memberships(group.conversation_id, NIA)) + " times");
  check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'dedupe' = $2", [NIA, `course_join:${group.id}`])) === 1, "told of the same chat twice");
});
await expectOk("the same course twice in one semester is refused, in the words the form shows", async () => {
  let said = "";
  try { await addProfileClass(clientFor(NIA), NIA, { term: NOW_TERM, code: "cs 3358", section: "003" }); } catch (e) { said = e.message; }
  check(/CS 3358 is already on your .* classes\./.test(said), "not refused as a repeat: " + said);
  check((await chatsOf(NIA)) === 1, "the refused class joined a chat");
});
await expectOk("moving to another section and back, and removing the class and adding it again, never doubles a membership", async () => {
  const moved = await updateProfileClass(clientFor(NIA), niaClass.id, { term: NOW_TERM, code: CODE, section: "002" });
  check(moved.course_group_id && moved.course_group_id !== group.id, "the section change did not move the student");
  check((await memberships(group.conversation_id, NIA)) === 0 && (await chatsOf(NIA)) === 1, "left in the old chat, or in two");
  const back = await updateProfileClass(clientFor(NIA), niaClass.id, { term: NOW_TERM, code: CODE, section: "001" });
  check(back.course_group_id === group.id && (await memberships(group.conversation_id, NIA)) === 1 && (await chatsOf(NIA)) === 1, "not back in the first chat once");
  await removeProfileClass(clientFor(NIA), niaClass.id);
  check((await memberships(group.conversation_id, NIA)) === 0, "removing the class left the student in its chat");
  niaClass = await addProfileClass(clientFor(NIA), NIA, { term: NOW_TERM, code: CODE, section: "001", meetings: MEETINGS, location: "Derrick Hall 240" });
  check(niaClass.course_group_id === group.id && (await memberships(group.conversation_id, NIA)) === 1, "added back, not a member once");
  check((await val("select count(*)::int from (select 1 from public.conversation_members group by conversation_id, user_id having count(*) > 1) d")) === 0, "somebody is in a chat twice");
});

// --- The end of the semester --------------------------------------------------------------------------------------------
await expectOk("the notice is the owner's sentence, and it is true: on the semester's last day the chat is still there", async () => {
  check(CLASS_CHAT_EXPIRY_NOTICE === "Class group chats automatically expire at the end of the semester. Connect with your classmates and make friends before the semester ends!", CLASS_CHAT_EXPIRY_NOTICE);
  await as(NIA, () => db.query("insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Anyone studying for the final?')", [group.conversation_id, NIA]));
  await db.query("select public.course_groups_rollover(public.term_end($1), $1)", [NOW_TERM]);
  check((await val("select count(*)::int from public.conversations where id = $1", [group.conversation_id])) === 1, "the chat went before the semester ended");
  check((await membersOf(group.conversation_id)).length === 3, "members were taken out early");
});
await expectOk("the day after the semester ends the daily run removes its chats, members and messages; the classes stay as history, the next semester's chat stays", async () => {
  const next = await val("select g.conversation_id from public.course_groups g where g.term = $1", [NEXT_TERM]);
  await db.query("select public.course_groups_rollover(public.term_end($1) + 1, $1)", [NOW_TERM]);
  check((await val("select count(*)::int from public.course_groups where term = $1", [NOW_TERM])) === 0, "a chat of the ended semester is left");
  check((await val("select count(*)::int from public.conversations where id = $1", [group.conversation_id])) === 0, "the chat survived its semester");
  check((await val("select count(*)::int from public.conversation_members where conversation_id = $1", [group.conversation_id])) === 0, "members survived the chat");
  check((await val("select count(*)::int from public.messages where conversation_id = $1", [group.conversation_id])) === 0, "messages survived the chat");
  const kept = await one(db.query("select code, section, course_group_id from public.profile_classes where id = $1", [niaClass.id]));
  check(kept && kept.code === "CS 3358" && kept.section === "001" && kept.course_group_id === null, "the class did not stay as history without a chat: " + JSON.stringify(kept));
  check((await val("select count(*)::int from public.notifications where user_id = $1 and data ->> 'dedupe' = $2", [NIA, `course_term_over:${NOW_TERM}`])) === 1, "the member was not told once");
  check((await val("select count(*)::int from public.conversations where id = $1", [next])) === 1, "the next semester's chat was touched");
});
done("SIGN-UP CLASS CHATS");
