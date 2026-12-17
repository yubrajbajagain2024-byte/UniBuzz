// A newly published event in the Events lists, against PGlite in production's order (no migration of its own: it holds
// the apps' own queries, packages/shared/src/queries/events.ts, to what migrations 61 and 82 store and let a reader
// see). The owner published an event and did not find it under Events (2026-12-17); this posts events the way the apps
// do (createEvent), as a student, as a verified organization's account and as a member of a club staff have not
// verified, then reads For you, Official and Unofficial the way the pages do (listEvents, listForYouEvents,
// forYouEvents) as another student of the campus, under row-level security.
//
// The client here is an imitation: it turns the filters those queries send into SQL by PostgREST's rules for the few
// operators they use, and runs it as the person. It proves what the filters mean and what the database answers; that
// the real API reads them the same way is the staging run's to prove (docs/testing.md).
import { register } from "node:module";
import { boot, ok, fail, expectOk, expectError, done } from "./harness.mjs";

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
const { createEvent, listEvents, listForYouEvents } = await import("../../packages/shared/src/queries/events.ts");
const { forYouEvents, eventDateRange, isEventLive, startOfDay } = await import("../../packages/shared/src/events.ts");
const { EVENTS_PAGE_SIZE, FOR_YOU_EVENTS_POOL } = await import("../../packages/shared/src/constants.ts");

const MFA = { aal: "aal2" };
const TZ = "America/Chicago";
const check = (cond, message) => { if (!cond) throw new Error(message); };

const { db, mk, as } = await boot({ live: true });
const one = async (p) => (await p).rows[0];
const val = async (q, params = []) => { const r = await one(db.query(q, params)); return r ? r[Object.keys(r)[0]] : undefined; };
const asVal = (uid, q, params = [], claims = {}) => as(uid, () => val(q, params), claims);

// --- The apps' client, over PGlite -------------------------------------------------------------------------------------
// One request at a time: as() sets the role on the one connection, and listForYouEvents sends two requests at once.
let turn = Promise.resolve();
const alone = (fn) => {
  const next = turn.then(fn, fn);
  turn = next.catch(() => {});
  return next;
};
const column = (name) => { check(/^[a-z_]+$/.test(name), `not a column: ${name}`); return `e.${name}`; };
/** An event row as the API sends it: instants as ISO text, with the organization and the author the reader may see. */
const SELECT = `select e.*,
  (select to_jsonb(o) from (select o.id, o.name, o.kind, o.avatar_url, o.verified, o.account_id, o.owner_status from public.organizations o where o.id = e.organization_id) o) as organization,
  (select to_jsonb(a) from (select a.id, a.full_name, a.username, a.avatar_url from public.profiles a where a.id = e.author_id) a) as author
  from public.events e`;
const wire = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));

/** PostgREST's `or=(…)`: conditions `column.operator.value` separated by commas, and `and(…)` groups of them. */
function orSql(filter, param) {
  const split = (text) => {
    const parts = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "(") depth++;
      else if (text[i] === ")") depth--;
      else if (text[i] === "," && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
    }
    parts.push(text.slice(from));
    return parts;
  };
  const term = (t) => {
    if (t.startsWith("and(") && t.endsWith(")")) return `(${split(t.slice(4, -1)).map(term).join(" and ")})`;
    const m = /^([a-z_]+)\.([a-z]+)\.(.*)$/.exec(t);
    check(m, `not a condition: ${t}`);
    const [, col, op, value] = m;
    if (op === "is") { check(["null", "true", "false"].includes(value), `is.${value}`); return `${column(col)} is ${value}`; }
    const sign = { gte: ">=", gt: ">", lt: "<", lte: "<=" }[op];
    check(sign, `operator ${op}`);
    return `${column(col)} ${sign} ${param(value)}::timestamptz`;
  };
  return `(${split(filter).map(term).join(" or ")})`;
}

/** A Supabase client signed in as `uid`: only what createEvent and listEvents send, refused like the API refuses. */
function clientFor(uid, claims = {}) {
  return {
    from(table) {
      check(table === "events", `only events here, not ${table}`);
      const q = { where: [], params: [], order: [], range: null, insert: null };
      const param = (v) => { q.params.push(v); return `$${q.params.length}`; };
      const run = () =>
        as(uid, async () => {
          try {
            if (q.insert) {
              const cols = Object.keys(q.insert);
              const id = (await one(db.query(`insert into public.events (${cols.map((c) => column(c).slice(2)).join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, cols.map((c) => q.insert[c])))).id;
              return { data: wire(await one(db.query(`${SELECT} where e.id = $1`, [id]))), error: null };
            }
            const sql = `${SELECT}${q.where.length ? ` where ${q.where.join(" and ")}` : ""}${q.order.length ? ` order by ${q.order.join(", ")}` : ""}${q.range ? ` limit ${q.range[1] - q.range[0] + 1} offset ${q.range[0]}` : ""}`;
            return { data: (await db.query(sql, q.params)).rows.map(wire), error: null };
          } catch (e) {
            return { data: null, error: { message: e.message, code: e.code } };
          }
        }, claims);
      const chain = {
        select: () => chain,
        single: () => chain,
        insert: (row) => { q.insert = row; return chain; },
        order: (col, { ascending }) => { q.order.push(`${column(col)} ${ascending ? "asc" : "desc"}`); return chain; },
        eq: (col, v) => { q.where.push(`${column(col)} = ${param(v)}`); return chain; },
        neq: (col, v) => { q.where.push(`${column(col)} <> ${param(v)}`); return chain; },
        lt: (col, v) => { q.where.push(`${column(col)} < ${param(v)}::timestamptz`); return chain; },
        or: (filter) => { q.where.push(orSql(filter, param)); return chain; },
        range: (a, b) => { q.range = [a, b]; return chain; },
        then: (resolve, reject) => alone(run).then(resolve, reject),
      };
      return chain;
    },
  };
}

// --- Who is here ------------------------------------------------------------------------------------------------------
const TX = await val("select id from public.universities where email_domain = 'txstate.edu'");
const ANN = await mk("ann@txstate.edu", "Ann Owner");
const BOB = await mk("bob@txstate.edu", "Bob Student");
const CAT = await mk("cat@txstate.edu", "Cat Student");
const DEE = await mk("dee@txstate.edu", "Dee Student");
const ADMIN = await mk("ada@txstate.edu", "Ada Admin");
const OWNER = await mk("root@txstate.edu", "Rory Root");
await db.query("select public.admin_bootstrap_owner('root@txstate.edu')");
await db.query("insert into public.staff (user_id, role, granted_by) values ($1, 'admin', $2)", [ADMIN, OWNER]);
const annName = await val("select username from public.profiles where id = $1", [ANN]);

/** A sign-up as Supabase Auth makes it: the form's values are the user's metadata. */
const signup = async (email, name) =>
  (await db.query("insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1,$2,now()) returning id", [email, JSON.stringify({ full_name: name, account_type: "organization", organization_name: name, organization_kind: "club", organization_about: "Rocks, mostly.", organization_owner: "@" + annName, organization_university_id: TX })])).rows[0].id;
/** An organization account whose owner accepted; `verify` is staff's decision, which opens it. */
async function organizationAccount(email, name, verify) {
  const account = await signup(email, name);
  await asVal(account, "select public.organization_account_open()");
  const id = await val("select id from public.organizations where account_id = $1", [account]);
  await asVal(ANN, "select public.organization_owner_respond($1, true)", [id]);
  if (verify) await asVal(ADMIN, "select public.events_console_set_organization($1, true)", [id], MFA);
  return { account, id };
}
const GEO = await organizationAccount("geology.circle@example.org", "Geology Circle", true);
const WAIT = await organizationAccount("waiting.society@example.org", "Waiting Society", false);

// The campus's calendars fill the coming days, as production's do: more official events than For you's first request
// takes, all before the organization's own.
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const hours = (h) => iso(NOW + h * 3600_000);
const CALENDAR = FOR_YOU_EVENTS_POOL + 5;
const feed = await val("insert into public.event_feeds (university_id, name, url, kind) values ($1, 'Campus calendar', 'https://events.example.edu/calendar.ics', 'ics') returning id", [TX]);
await db.query(
  `insert into public.events (university_id, feed_id, external_uid, title, starts_at, ends_at, source)
   select $1, $2, 'uid-' || i, 'Calendar event ' || i, $3::timestamptz + (i || ' hours')::interval, $3::timestamptz + ((i + 1) || ' hours')::interval, 'feed' from generate_series(1, $4::int) i`,
  [TX, feed, iso(NOW), CALENDAR],
);

// --- Publishing, as the apps do ---------------------------------------------------------------------------------------
const form = (title, startsAt, extra = {}) => ({ title, startsAt, allDay: false, category: "social", ...extra });
const posted = {};
await expectOk("a student's event is saved as theirs: unofficial, scheduled, on their campus", async () => {
  posted.soon = await createEvent(clientFor(BOB), form("Board games in the quad", hours(1)));
  const e = posted.soon;
  check(e.source === "student" && e.status === "scheduled" && e.university_id === TX && e.author_id === BOB && e.organization_id === null, JSON.stringify(e));
  check(e.author?.id === BOB, "it does not name who posted it");
});
await expectOk("…and so are one for all of today, posted without an end, and one that started half an hour ago", async () => {
  // The app's form sends an all-day event's own midnight and no end unless one was added.
  posted.allDay = await createEvent(clientFor(BOB), form("Bobcat Day", iso(startOfDay(NOW, TZ)), { allDay: true }));
  posted.running = await createEvent(clientFor(BOB), form("Pickup soccer", hours(-0.5)));
  for (const e of [posted.allDay, posted.running]) check(e.source === "student" && e.status === "scheduled" && e.ends_at === null, JSON.stringify(e));
  check(isEventLive(posted.allDay, NOW) && isEventLive(posted.running, NOW), "their own pages would not say Happening now");
});
await expectOk("a verified organization's account posts an official event: its organization's, scheduled, with no author", async () => {
  // Three weeks out: after every calendar event above.
  posted.club = await createEvent(clientFor(GEO.account), form("Field trip to Enchanted Rock", hours(21 * 24)));
  const e = posted.club;
  check(e.source === "organization" && e.status === "scheduled" && e.organization_id === GEO.id && e.university_id === TX && e.author_id === null, JSON.stringify(e));
  check(e.organization?.verified === true, "it does not name a verified organization");
});
await expectError("an organization account staff have not verified posts nothing: the database refuses it", () => createEvent(clientFor(WAIT.account), form("Launch party", hours(30))), "row-level security");
await expectOk("a member's event for a club staff have not verified is saved, pending", async () => {
  const club = (await as(DEE, () => one(db.query("insert into public.organizations (name, kind) values ('Chess Club', 'club') returning id")))).id;
  posted.pending = await createEvent(clientFor(DEE), form("Chess night", hours(5), { organizationId: club }));
  check(posted.pending.source === "organization" && posted.pending.status === "pending" && posted.pending.organization_id === club, JSON.stringify(posted.pending));
});

// --- Reading, as the pages do -----------------------------------------------------------------------------------------
const range = eventDateRange("any", NOW, TZ);
const page = { universityId: TX, from: iso(range.from), to: iso(range.to) };
const ids = (events) => events.map((e) => e.id);
/** Every page of Official or Unofficial, as the app's list loads them. */
async function everyPage(reader, official, filters = page) {
  const out = [];
  for (let n = 1; ; n++) {
    const rows = await listEvents(clientFor(reader), { ...filters, official, limit: EVENTS_PAGE_SIZE, offset: (n - 1) * EVENTS_PAGE_SIZE });
    out.push(...rows);
    if (rows.length < EVENTS_PAGE_SIZE) return out;
  }
}

await expectOk("Unofficial, for another student: the three students' events, the one for today and the one under way included, and nothing official", async () => {
  const list = await everyPage(CAT, false);
  // In time order (in the half hour after the campus's midnight the one under way started before today's own).
  const expected = [posted.allDay, posted.running, posted.soon].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  check(JSON.stringify(ids(list)) === JSON.stringify(ids(expected)), `listed: ${list.map((e) => e.title).join(", ")}`);
  check(list.every((e) => e.source === "student" && e.author?.id === BOB), "an event without its student");
});
await expectOk("…where the two conditions the lists sent until now left out the event for today and the one under way", async () => {
  const before = (await clientFor(CAT).from("events").select().eq("university_id", TX).or(`starts_at.gte.${page.from},ends_at.gte.${page.from}`).eq("source", "student")).data;
  check(JSON.stringify(ids(before)) === JSON.stringify([posted.soon.id]), `listed: ${before.map((e) => e.title).join(", ")}`);
});
await expectOk("Official, for another student: the calendars' events and the organization's, under its own day (pages later), no student's event, nothing pending", async () => {
  const first = await listEvents(clientFor(CAT), { ...page, official: true, limit: EVENTS_PAGE_SIZE });
  check(first.length === EVENTS_PAGE_SIZE && !ids(first).includes(posted.club.id), "the first page is not the soonest forty");
  const list = await everyPage(CAT, true);
  check(list.length === CALENDAR + 1, `${list.length} events`);
  check(ids(list).filter((id) => id === posted.club.id).length === 1 && list.at(-1).id === posted.club.id, "the organization's event is not listed once, at its time");
  check(list.every((e) => e.source !== "student") && !ids(list).includes(posted.pending.id), "a student's or a pending event is listed");
});
await expectOk("For you, for another student: the students' events and the organization's are in it, though the calendars alone fill the first request", async () => {
  const soonest = await listEvents(clientFor(CAT), { ...page, official: true, limit: FOR_YOU_EVENTS_POOL });
  check(soonest.length === FOR_YOU_EVENTS_POOL && !ids(soonest).includes(posted.club.id) && soonest.every((e) => e.source === "feed"), "what For you asked for until now held the organization's event");
  const pool = await listForYouEvents(clientFor(CAT), page);
  check(new Set(ids(pool)).size === pool.length, "an event twice");
  const ranked = forYouEvents(pool, {}, NOW);
  check(ranked.length === FOR_YOU_EVENTS_POOL, `${ranked.length} rows`);
  for (const [what, e] of Object.entries({ "the student's event": posted.soon, "the one for today": posted.allDay, "the one under way": posted.running }))
    check(ids(ranked).includes(e.id), `${what} is not on the page`);
  check(!ids(ranked).includes(posted.pending.id), "a pending event is on the page");
  // Three weeks out it scores under 200 sooner events for a reader the page knows nothing about; following its
  // organization is what brings it up, and before this it could not, the event never reaching the ranking.
  check(ids(pool).includes(posted.club.id), "the organization's event is not eligible");
  const follower = forYouEvents(pool, { followedOrganizationIds: [GEO.id] }, NOW);
  check(follower[0].id === posted.club.id, `a follower's page starts with ${follower[0].title}`);
});
await expectOk("the pending event shows to the member who posted it and to staff, in Official and For you, and to nobody else", async () => {
  const sees = async (reader, claims) => ids(await listForYouEvents(clientFor(reader, claims), page)).includes(posted.pending.id);
  check((await sees(DEE)) === true, "its member does not see it");
  check((await sees(ADMIN, MFA)) === true, "staff do not see it");
  check((await sees(CAT)) === false && (await sees(BOB)) === false, "another student sees it");
  check(ids(await everyPage(DEE, true)).includes(posted.pending.id), "it is not in its member's Official");
});
await expectOk("Today holds the event for today and the one under way; another campus's student, under their own campus, none of these", async () => {
  const today = eventDateRange("today", NOW, TZ);
  const list = await everyPage(CAT, false, { universityId: TX, from: iso(today.from), to: iso(today.to) });
  check(ids(list).includes(posted.allDay.id) && ids(list).includes(posted.running.id), `listed: ${list.map((e) => e.title).join(", ")}`);
  const other = await val("select id from public.universities where id <> $1 and email_domain is not null limit 1", [TX]);
  if (!other) return;
  check((await listForYouEvents(clientFor(CAT), { ...page, universityId: other })).every((e) => e.university_id === other), "another campus's page holds this campus's events");
});
await expectOk("once an event without an end has run its two hours, or its day, it has left the lists, as its page says it is over", async () => {
  const later = iso(NOW + 2 * 3600_000);
  const list = await everyPage(CAT, false, { universityId: TX, from: later, to: iso(range.to) });
  check(!ids(list).includes(posted.running.id), "the event under way is still listed two hours on");
  const tomorrow = iso(startOfDay(NOW, TZ) + 24 * 3600_000);
  check(!ids(await everyPage(CAT, false, { universityId: TX, from: tomorrow, to: iso(range.to) })).includes(posted.allDay.id), "the event for today is still listed tomorrow");
});

done("EVENTS LISTING");
