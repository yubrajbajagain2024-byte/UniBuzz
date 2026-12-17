// Unit tests for the Events tab's pure parts (src/events.ts): the category guessed from a calendar's words, the date
// pills' ranges on the campus's clock, the one-line "when", the day groups, the For you ranking, and what the lists ask
// the database for (src/queries/events.ts, against a client that records the request). Run: npm run test:shared
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      const relative = specifier.startsWith("./") || specifier.startsWith("../");
      const bare = !/\\\\.[cm]?[jt]sx?$/.test(specifier);
      if (relative && bare && context.parentURL?.includes("/packages/shared/src/")) {
        try { return await next(specifier + ".ts", context); } catch { return next(specifier + "/index.ts", context); }
      }
      return next(specifier, context);
    }
  `)}`,
  import.meta.url,
);

const { categoryFromText, eventDateRange, eventWhen, groupEventsByDay, rankEvents, forYouEvents, unendedEventStarts, eventScore, affinityFrom, isEventOver, dayLabel } = await import("../src/events.ts");
const { FOR_YOU_EVENTS_POOL } = await import("../src/constants.ts");

const TZ = "America/Chicago";
const T = (iso) => Date.parse(iso);
// Thursday 2026-11-05, 10:00 Chicago.
const NOW = T("2026-11-05T16:00:00Z");
let n = 0;
const ev = (startsAt, extra = {}) => ({ id: `e${++n}`, university_id: "tx", organization_id: null, organization: null, feed_id: null, title: "Event", description: null, starts_at: startsAt, ends_at: null, all_day: false, location: null, category: "other", image_url: null, registration_url: null, source: "feed", status: "scheduled", save_count: 0, click_count: 0, created_by: null, created_at: startsAt, ...extra });

test("categoryFromText: the calendar's own category word first, then its words, then the title, then the feed's default", () => {
  assert.equal(categoryFromText(["Tech"], "Anything", "other"), "tech");
  assert.equal(categoryFromText(["Technology, Student Life"], "Robot races", "other"), "tech");
  assert.equal(categoryFromText([], "Career & Internship Fair", "academic"), "career");
  assert.equal(categoryFromText([], "Guest lecture: the Texas aquifer", "other"), "academic");
  assert.equal(categoryFromText([], "Bobcats vs. Lobos (football)", "other"), "sports");
  assert.equal(categoryFromText([], "Diwali celebration", "other"), "cultural");
  assert.equal(categoryFromText([], "Board meeting", "academic"), "academic");
  assert.equal(categoryFromText([], "Career workshop", "other"), "career");
});

test("eventDateRange: today to midnight, the week through Sunday, the coming weekend, upcoming a year out, on the campus's clock", () => {
  const today = eventDateRange("today", NOW, TZ);
  assert.deepEqual([today.from, today.to], [NOW, T("2026-11-06T06:00:00Z")]);
  const week = eventDateRange("week", NOW, TZ);
  assert.deepEqual([week.from, week.to], [NOW, T("2026-11-09T06:00:00Z")]);
  const weekend = eventDateRange("weekend", NOW, TZ);
  assert.deepEqual([weekend.from, weekend.to], [T("2026-11-07T06:00:00Z"), T("2026-11-09T06:00:00Z")]);
  // On Saturday afternoon the weekend is this one, from now.
  const sat = T("2026-11-07T20:00:00Z");
  assert.deepEqual(eventDateRange("weekend", sat, TZ), { from: sat, to: T("2026-11-09T06:00:00Z") });
  // On Sunday, "this week" runs to the next Sunday night.
  const sun = T("2026-11-08T20:00:00Z");
  assert.equal(eventDateRange("week", sun, TZ).to, T("2026-11-16T06:00:00Z"));
  assert.equal(eventDateRange("any", NOW, TZ).to - NOW, 366 * 86400_000);
});

test("eventWhen and dayLabel: today, tomorrow, a date, a range of hours, all day, several days", () => {
  assert.equal(eventWhen(ev("2026-11-06T01:00:00Z", { ends_at: "2026-11-06T03:00:00Z" }), TZ, NOW), "Today · 7 – 9 PM");
  assert.equal(eventWhen(ev("2026-11-06T19:30:00Z"), TZ, NOW), "Tomorrow · 1:30 PM");
  assert.equal(eventWhen(ev("2026-11-12T17:00:00Z", { ends_at: "2026-11-12T18:30:00Z" }), TZ, NOW), "Thu, Nov 12 · 11 AM – 12:30 PM");
  assert.equal(eventWhen(ev("2026-11-12T18:00:00Z"), TZ, NOW), "Thu, Nov 12 · Noon");
  assert.equal(eventWhen(ev("2026-12-11T06:00:00Z", { all_day: true, ends_at: "2026-12-12T06:00:00Z" }), TZ, NOW), "Fri, Dec 11 · All day");
  assert.equal(eventWhen(ev("2026-12-11T06:00:00Z", { all_day: true, ends_at: "2026-12-14T06:00:00Z" }), TZ, NOW), "Dec 11 – Dec 13");
  assert.equal(eventWhen(ev("2026-11-06T01:00:00Z", { ends_at: "2026-11-06T03:00:00Z" }), TZ, NOW, { withDay: false }), "7 – 9 PM");
  assert.equal(dayLabel(T("2027-01-05T18:00:00Z"), TZ, NOW), "Tue, Jan 5, 2027");
});

test("isEventOver: two hours after a start without an end; the end of the day for all-day; the end when there is one", () => {
  assert.equal(isEventOver(ev("2026-11-05T13:00:00Z"), NOW), true);
  assert.equal(isEventOver(ev("2026-11-05T15:00:00Z"), NOW), false);
  assert.equal(isEventOver(ev("2026-11-05T06:00:00Z", { all_day: true }), NOW), false);
  assert.equal(isEventOver(ev("2026-11-05T13:00:00Z", { ends_at: "2026-11-05T17:00:00Z" }), NOW), false);
});

test("groupEventsByDay: one group per campus day, in order, labelled Today and Tomorrow first", () => {
  const groups = groupEventsByDay([ev("2026-11-07T01:00:00Z"), ev("2026-11-06T01:00:00Z"), ev("2026-11-05T23:00:00Z"), ev("2026-11-06T18:00:00Z")], TZ, NOW);
  assert.deepEqual(groups.map((g) => [g.key, g.label, g.events.length]), [["2026-11-05", "Today", 2], ["2026-11-06", "Tomorrow", 2]]);
});

test("rankEvents: an interest, a followed organization and saves lift an event; sooner beats later; what is over is gone; cancelled sinks; deterministic", () => {
  const club = { id: "club", name: "Robotics", kind: "club", avatar_url: null, verified: true };
  const soonPlain = ev("2026-11-06T01:00:00Z", { title: "soon" });
  const laterInterest = ev("2026-11-20T01:00:00Z", { title: "interest", category: "music" });
  const laterFollowed = ev("2026-11-21T01:00:00Z", { title: "followed", organization: club, organization_id: "club" });
  const popular = ev("2026-11-22T01:00:00Z", { title: "popular", save_count: 40, click_count: 80 });
  const over = ev("2026-11-05T12:00:00Z", { title: "over" });
  const cancelled = ev("2026-11-06T02:00:00Z", { title: "cancelled", status: "cancelled" });
  const ctx = { interests: ["music"], followedOrganizationIds: ["club"], affinity: affinityFrom(["music", "music", "tech"]) };
  const ranked = rankEvents([cancelled, over, popular, laterFollowed, laterInterest, soonPlain], ctx, NOW).map((e) => e.title);
  // A picked interest the reader keeps saving outweighs a follow; both outweigh popularity, which outweighs being soon.
  assert.deepEqual(ranked, ["interest", "followed", "popular", "soon", "cancelled"]);
  assert.ok(eventScore(laterInterest, ctx, NOW) > eventScore(laterInterest, {}, NOW));
  assert.deepEqual(affinityFrom(["music", "music", "tech"]), { music: 1, tech: 0.5 });
  // Signed out: time and popularity alone, the same every time.
  const plain = rankEvents([popular, soonPlain, laterInterest], {}, NOW).map((e) => e.title);
  assert.deepEqual(plain, ["popular", "soon", "interest"]);
  assert.deepEqual(rankEvents([popular, soonPlain, laterInterest], {}, NOW).map((e) => e.title), plain);
});

test("rankEvents: an event a calendar repeats (a daily exhibit) shows once, at its best occurrence; another calendar's event of the same name still shows", () => {
  const daily = [1, 2, 3, 4].map((d) => ev(`2026-11-0${5 + d}T15:00:00Z`, { title: "Wellspring", feed_id: "f1", category: "arts" }));
  const other = ev("2026-11-08T01:00:00Z", { title: "Wellspring", feed_id: "f2" });
  const play = ev("2026-11-07T01:00:00Z", { title: "Mean Girls", feed_id: "f1" });
  const ranked = rankEvents([...daily, other, play], {}, NOW);
  assert.equal(ranked.filter((e) => e.title === "Wellspring" && e.feed_id === "f1").length, 1);
  assert.equal(ranked.find((e) => e.title === "Wellspring" && e.feed_id === "f1").id, daily[0].id);
  assert.equal(ranked.length, 3);
});

test("rankEvents: one organization does not take the first rows in a row when something else scores nearly as well", () => {
  const club = { id: "club", name: "Robotics", kind: "club", avatar_url: null, verified: true };
  const theirs = [1, 2, 3, 4].map((d) => ev(`2026-11-0${5 + d}T01:00:00Z`, { title: `club ${d}`, organization: club, organization_id: "club" }));
  // Scores a little under the club's third event (within a point), which is the rule's margin.
  const other = ev("2026-11-10T01:00:00Z", { title: "other", category: "music", save_count: 5 });
  const ranked = rankEvents([...theirs, other], { followedOrganizationIds: ["club"], interests: ["music"] }, NOW).map((e) => e.title);
  // The club's first two lead; the third row goes to the other event rather than a third club row in a row.
  assert.deepEqual(ranked.slice(0, 3), ["club 1", "club 2", "other"]);
});

test("an Events write on a database without migration 61 says so plainly; any other error goes on as it is", async () => {
  const { setEventInterests, EVENTS_NOT_READY } = await import("../src/queries/events.ts");
  const clientFailingWith = (error) => ({ from: () => ({ delete: () => ({ eq: async () => ({ error }) }) }) });
  const missing = { code: "PGRST205", message: "Could not find the table 'public.event_interests' in the schema cache" };
  await assert.rejects(setEventInterests(clientFailingWith(missing), "u1", ["career"]), (e) => e instanceof Error && e.message === EVENTS_NOT_READY);
  const denied = { code: "42501", message: "permission denied for table event_interests" };
  await assert.rejects(setEventInterests(clientFailingWith(denied), "u1", ["career"]), (e) => e === denied);
});

// --- What the lists ask the database for ----------------------------------------------------------------------------

/**
 * A Supabase client that records each list request (the filters, in order) and answers it with `answer(request)`.
 * Only what listEvents uses: from().select() and the chain of filters, awaited at the end.
 */
function recordingClient(answer = () => []) {
  const requests = [];
  const client = {
    from(table) {
      const request = { table, calls: [] };
      requests.push(request);
      const chain = new Proxy(
        {},
        {
          get(_t, method) {
            if (method === "then") return (resolve, reject) => Promise.resolve({ data: answer(request), error: null }).then(resolve, reject);
            return (...args) => {
              request.calls.push([method, ...args]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  };
  return { client, requests };
}
const callsOf = (request, method) => request.calls.filter(([m]) => m === method).map(([, ...args]) => args);

/**
 * PostgREST's reading of an `or=(…)` filter, for the part listEvents writes: conditions `column.operator.value`
 * separated by commas, and `and(…)` groups of them. Returns whether a row passes.
 */
function passesOr(filter, row) {
  const split = (text) => {
    const parts = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "(") depth++;
      else if (text[i] === ")") depth--;
      else if (text[i] === "," && depth === 0) {
        parts.push(text.slice(from, i));
        from = i + 1;
      }
    }
    parts.push(text.slice(from));
    return parts;
  };
  const one = (term) => {
    if (term.startsWith("and(") && term.endsWith(")")) return split(term.slice(4, -1)).every(one);
    const [, column, operator, value] = /^([a-z_]+)\.([a-z]+)\.(.*)$/.exec(term);
    const cell = row[column];
    if (operator === "is") return value === "null" ? cell === null : cell === (value === "true");
    if (cell === null) return false;
    if (operator === "gte") return Date.parse(cell) >= Date.parse(value);
    if (operator === "gt") return Date.parse(cell) > Date.parse(value);
    throw new Error(`unexpected operator ${operator}`);
  };
  return split(filter).some(one);
}

test("unendedEventStarts: the lists' rule for an event without an end is isEventOver's, to the millisecond", () => {
  const { timed, allDay } = unendedEventStarts(NOW);
  const at = (ms, extra) => ev(new Date(ms).toISOString(), extra);
  assert.equal(isEventOver(at(timed), NOW), true);
  assert.equal(isEventOver(at(timed + 1), NOW), false);
  assert.equal(isEventOver(at(allDay, { all_day: true }), NOW), true);
  assert.equal(isEventOver(at(allDay + 1, { all_day: true }), NOW), false);
});

test("listEvents: from now on means everything not over, an event without an end included while it is on (an all-day one its whole day)", async () => {
  const { listEvents } = await import("../src/queries/events.ts");
  const { client, requests } = recordingClient();
  const from = new Date(NOW).toISOString();
  await listEvents(client, { universityId: "tx", from, to: new Date(NOW + 366 * 86400_000).toISOString() });
  const [[filter]] = callsOf(requests[0], "or");
  // The two conditions the lists always had come first, unchanged.
  assert.ok(filter.startsWith(`starts_at.gte.${from},ends_at.gte.${from},`), filter);
  const hours = (h) => new Date(NOW + h * 3600_000).toISOString();
  const rows = [
    // [what, row, listed]
    ["starts in an hour, no end", { starts_at: hours(1), ends_at: null, all_day: false }, true],
    ["started an hour ago, no end: on for two hours", { starts_at: hours(-1), ends_at: null, all_day: false }, true],
    ["started three hours ago, no end", { starts_at: hours(-3), ends_at: null, all_day: false }, false],
    ["all day today, posted without an end (midnight on the campus's clock, ten hours ago)", { starts_at: hours(-10), ends_at: null, all_day: true }, true],
    ["all day yesterday, no end", { starts_at: hours(-34), ends_at: null, all_day: true }, false],
    ["started yesterday, ends tonight", { starts_at: hours(-20), ends_at: hours(8), all_day: false }, true],
    ["ended an hour ago", { starts_at: hours(-3), ends_at: hours(-1), all_day: false }, false],
    ["all day today with its end, the morning after", { starts_at: hours(-10), ends_at: hours(14), all_day: true }, true],
    ["all day, three days, ended yesterday", { starts_at: hours(-90), ends_at: hours(-18), all_day: true }, false],
  ];
  for (const [what, row, listed] of rows) {
    assert.equal(passesOr(filter, row), listed, what);
    // …which is exactly what the pages call over (isEventOver), so no page drops a row the database sent, or misses one.
    assert.equal(!isEventOver(row, NOW), listed, `${what}: isEventOver`);
  }
});

test("listEvents: official, unofficial and posted pick by source; without a date no date is asked", async () => {
  const { listEvents } = await import("../src/queries/events.ts");
  const { client, requests } = recordingClient();
  await listEvents(client, { official: true });
  await listEvents(client, { official: false });
  await listEvents(client, { posted: true });
  await listEvents(client, {});
  assert.deepEqual(callsOf(requests[0], "neq"), [["source", "student"]]);
  assert.deepEqual(callsOf(requests[1], "eq"), [["source", "student"]]);
  assert.deepEqual(callsOf(requests[2], "neq"), [["source", "feed"]]);
  assert.deepEqual([callsOf(requests[3], "neq"), callsOf(requests[3], "eq"), callsOf(requests[3], "or")], [[], [], []]);
});

test("listForYouEvents: the soonest official events and, asked on their own, what people posted, each event once, with the page's filters", async () => {
  const { listForYouEvents } = await import("../src/queries/events.ts");
  const row = (id, source) => ({ ...ev("2026-11-06T01:00:00Z"), id, source });
  // 200 calendar events fill the official list; the organization's and the student's events start after them.
  const calendar = Array.from({ length: FOR_YOU_EVENTS_POOL }, (_, i) => row(`feed-${i}`, "feed"));
  const club = row("club-late", "organization");
  const student = row("student-late", "student");
  const { client, requests } = recordingClient((request) => (callsOf(request, "neq").some(([, value]) => value === "feed") ? [club, student] : calendar));
  const pool = await listForYouEvents(client, { universityId: "tx", from: new Date(NOW).toISOString(), categories: ["music"], q: "jazz" });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map((r) => callsOf(r, "neq")), [[["source", "student"]], [["source", "feed"]]]);
  for (const r of requests) {
    assert.deepEqual(callsOf(r, "eq"), [["university_id", "tx"]]);
    assert.deepEqual(callsOf(r, "in"), [["category", ["music"]]]);
    assert.equal(callsOf(r, "textSearch")[0][1], "jazz");
    assert.deepEqual(callsOf(r, "range"), [[0, FOR_YOU_EVENTS_POOL - 1]]);
    assert.equal(callsOf(r, "or").length, 1);
  }
  assert.equal(pool.length, FOR_YOU_EVENTS_POOL + 2);
  assert.ok(pool.some((e) => e.id === "club-late") && pool.some((e) => e.id === "student-late"));
  // An organization's event that is in both answers (it is official, and it was posted) is in the pool once.
  const both = recordingClient(() => [club]);
  assert.deepEqual((await listForYouEvents(both.client, {})).map((e) => e.id), ["club-late"]);
});

test("For you: a student's event and a followed organization's event are ranked with the calendars'; two students' events of one name both show; the page stops at the pool's size", () => {
  const club = { id: "club", name: "Geology Club", kind: "club", avatar_url: null, verified: true };
  const calendar = Array.from({ length: FOR_YOU_EVENTS_POOL }, (_, i) => ev(new Date(NOW + (i + 1) * 3600_000).toISOString(), { title: `calendar ${i}`, feed_id: "f1" }));
  // Three weeks out: past the calendars' first 200 by time, which is why it is asked for on its own.
  const clubEvent = ev("2026-11-26T01:00:00Z", { title: "Field trip", source: "organization", organization: club, organization_id: "club" });
  const mine = ev("2026-11-06T01:00:00Z", { title: "Study group", source: "student", author_id: "u1", category: "academic" });
  const theirs = ev("2026-11-06T02:00:00Z", { title: "Study group", source: "student", author_id: "u2", category: "academic" });
  const mineAgain = ev("2026-11-07T01:00:00Z", { title: "Study group", source: "student", author_id: "u1", category: "academic" });
  const page = forYouEvents([...calendar, clubEvent, mine, theirs, mineAgain], { followedOrganizationIds: ["club"], interests: ["academic"] }, NOW);
  assert.equal(page.length, FOR_YOU_EVENTS_POOL);
  // The picked interest lifts the two students' events (one student's repeat shows once); following the club puts its
  // event next, above every calendar event, three weeks out or not.
  assert.deepEqual(page.slice(0, 3).map((e) => e.id), [mine.id, theirs.id, clubEvent.id]);
  assert.deepEqual(page.filter((e) => e.source === "student").map((e) => e.id), [mine.id, theirs.id]);
  // With nothing known about the reader they are still on the page, among the calendars' events by time.
  const plain = forYouEvents([...calendar, clubEvent, mine, theirs], {}, NOW);
  assert.ok(plain.some((e) => e.id === mine.id) && plain.some((e) => e.id === theirs.id));
});
