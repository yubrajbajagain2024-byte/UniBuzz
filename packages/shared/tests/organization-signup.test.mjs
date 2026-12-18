// Unit tests for an organization's sign-up in steps: the steps and their words, where a sign-up left off, what keeps
// it from being submitted, the screen that waits for approval, services as a list, the hours editor's rules, the
// schemas of the first steps, and the calls (the owner search of migration 87, the progress kept, the account made).
// Run: npm run test:shared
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

const S = await import("../src/organization-signup.ts");
const H = await import("../src/business-hours.ts");
const { organizationNameStepSchema, organizationEmailStepSchema, organizationStartSchema, organizationStartMetadata, organizationProfileStepSchema, organizationSignUpSchema } = await import("../src/schemas/events.ts");
const { businessHoursSchema } = await import("../src/schemas/hours.ts");
const { searchOrganizationOwners, isOwnerSearchLimit, saveOrganizationProgress, OWNER_SEARCH_MIN } = await import("../src/queries/events.ts");
const { signUpOrganization, ACCOUNT_EXISTS, ORGANIZATION_SIGN_UP_REFUSED } = await import("../src/queries/onboarding.ts");
const { ORGANIZATION_SERVICES_MAX, ORGANIZATION_SERVICE_MAX } = await import("../src/constants.ts");

const UNI = "0b0e1c1e-58a5-4a0a-9f3a-0c0c0c0c0c0c";
const MAYA = { id: "m1", full_name: "Maya Torres", username: "mayatorres", avatar_url: null };

test("the steps: six, in the order asked for, each with its number, its neighbours and its words", () => {
  assert.deepEqual([...S.ORGANIZATION_STEPS], ["name", "email", "owner", "details", "photo", "review"]);
  assert.equal(S.ORGANIZATION_STEP_COUNT, 6);
  assert.deepEqual(S.ORGANIZATION_STEPS.map(S.organizationStepNumber), [1, 2, 3, 4, 5, 6]);
  assert.equal(S.previousOrganizationStep("name"), null);
  assert.equal(S.nextOrganizationStep("name"), "email");
  assert.equal(S.previousOrganizationStep("owner"), "email");
  assert.equal(S.nextOrganizationStep("photo"), "review");
  assert.equal(S.nextOrganizationStep("review"), null);
  assert.ok(S.isOrganizationStep("details") && !S.isOrganizationStep("services") && !S.isOrganizationStep(3));
  for (const step of S.ORGANIZATION_STEPS) {
    const copy = S.organizationStepCopy(step);
    assert.ok(copy.title.length > 3 && copy.title.length <= 24, `${step}: a short title`);
    assert.ok(copy.body.endsWith("."), `${step}: a sentence under it`);
  }
  assert.equal(new Set(S.ORGANIZATION_STEPS.map((s) => S.organizationStepCopy(s).title)).size, 6);
  // The owner is told at Submit, and the step that picks them says so.
  assert.match(S.organizationStepCopy("owner").body, /asked to accept once you submit/);
  assert.match(S.organizationStepCopy("review").body, /your owner is asked to accept, then UniBuzz staff review/);
  // Signed in, the email step asks nothing: the address is confirmed.
  assert.match(S.organizationStepCopy("email", { confirmed: true }).body, /^Confirmed\./);
  assert.match(S.organizationStepCopy("email").body, /confirm it with a code/);
});

test("where a sign-up left off is kept in the account's metadata: the step and the owner picked", () => {
  assert.deepEqual(S.organizationProgressOf(null), { step: null, owner: "" });
  assert.deepEqual(S.organizationProgressOf({ organization_step: "photo", organization_owner: " @mayatorres " }), { step: "photo", owner: "mayatorres" });
  assert.deepEqual(S.organizationProgressOf({ organization_step: "nonsense", organization_owner: 7 }), { step: null, owner: "" });
  assert.deepEqual(S.organizationProgressMetadata({ step: "details" }), { organization_step: "details" });
  assert.deepEqual(S.organizationProgressMetadata({ owner: "@@mayatorres" }), { organization_owner: "mayatorres" });
  // Clearing the pick writes an empty name; leaving it out writes nothing.
  assert.deepEqual(S.organizationProgressMetadata({ owner: null }), { organization_owner: "" });
  assert.deepEqual(S.organizationProgressMetadata({}), {});
  assert.deepEqual(S.organizationProgressOf(S.organizationProgressMetadata({ step: "review", owner: "maxm" })), { step: "review", owner: "maxm" });
});

test("submitted means the owner was asked; until then the sign-up opens where it stopped", () => {
  const org = (owner_status) => ({ organization: { name: "Robotics Club", owner_status, verified: false, status: "active" }, owner: MAYA });
  assert.equal(S.organizationSubmitted(null), false);
  assert.equal(S.organizationSubmitted({ organization: null }), false);
  assert.equal(S.organizationSubmitted(org("none")), false);
  for (const status of ["invited", "accepted", "declined"]) assert.equal(S.organizationSubmitted(org(status)), true, status);
  // No organization (a name already taken on the campus): the name again, whatever was reached.
  assert.equal(S.organizationResumeStep({ organization: null }, "photo"), "name");
  assert.equal(S.organizationResumeStep(null, null), "name");
  // An account that has just confirmed its address goes on to the owner.
  assert.equal(S.organizationResumeStep(org("none"), null), "owner");
  assert.equal(S.organizationResumeStep(org("none"), "email"), "owner");
  assert.equal(S.organizationResumeStep(org("none"), "name"), "owner");
  for (const step of ["owner", "details", "photo", "review"]) assert.equal(S.organizationResumeStep(org("none"), step), step);
});

test("what keeps a sign-up from being submitted names the step that settles it", () => {
  assert.deepEqual(S.organizationSubmitProblems({ hasOrganization: true, owner: "mayatorres" }), []);
  assert.deepEqual(S.organizationSubmitProblems({ hasOrganization: true, owner: " @ " }).map((p) => p.step), ["owner"]);
  assert.deepEqual(S.organizationSubmitProblems({ hasOrganization: false, owner: "" }).map((p) => p.step), ["name", "owner"]);
});

test("the waiting screen says what it waits for, in the order things happen", () => {
  const state = (owner_status, verified = false, status = "active", owner = MAYA) => ({ organization: { name: "Robotics Club", owner_status, verified, status }, owner });
  const invited = S.organizationPending(state("invited"));
  assert.equal(invited.title, "Waiting for Maya Torres");
  assert.match(invited.body, /Robotics Club opens once Maya Torres has accepted and UniBuzz staff have approved it\. Until then nobody sees its profile\./);
  assert.deepEqual(invited.rows.map((r) => [r.key, r.state]), [["submitted", "done"], ["owner", "waiting"], ["staff", "todo"]]);
  assert.equal(invited.needsOwner, false);
  // An owner named on the website's form is asked only once the address is confirmed.
  assert.match(S.organizationPending(state("invited"), false).rows[1].body, /once you confirm your email address/);

  const accepted = S.organizationPending(state("accepted"));
  assert.equal(accepted.title, "With staff for review");
  assert.deepEqual(accepted.rows.map((r) => r.state), ["done", "done", "waiting"]);

  const declined = S.organizationPending(state("declined"));
  assert.equal(declined.title, "Maya Torres declined");
  assert.equal(declined.needsOwner, true);
  assert.deepEqual(declined.rows.map((r) => r.state), ["done", "todo", "todo"]);
  assert.match(declined.rows[1].body, /Choose someone else/);

  // Approved and accepted, yet closed: staff hid it. Never "waiting" with nothing left to wait for.
  const hidden = S.organizationPending(state("accepted", true, "hidden"));
  assert.equal(hidden.title, "Robotics Club is not shown");
  assert.deepEqual(hidden.rows.map((r) => r.state), ["done", "done", "done"]);
  assert.equal(S.organizationPending(state("accepted", true)).title, "Robotics Club is open");
  // A person without a name is called by their username; nobody at all, "your owner".
  assert.equal(S.organizationPending(state("invited", false, "active", { full_name: "", username: "maxm" })).title, "Waiting for @maxm");
  assert.equal(S.organizationPending(state("invited", false, "active", null)).title, "Waiting for your owner");
});

test("services are a list: added one or several at a time, without repeats, within the database's limits", () => {
  let r = S.addOrganizationServices([], "  Tutoring ");
  assert.deepEqual(r, { services: ["Tutoring"], problem: null });
  r = S.addOrganizationServices(r.services, "tutoring, Equipment   loans\nMentoring,,");
  assert.deepEqual(r.services, ["Tutoring", "Equipment loans", "Mentoring"]);
  assert.equal(S.addOrganizationServices(["A"], "   ").services.length, 1);
  assert.equal(S.addOrganizationServices([], "x".repeat(200)).services[0].length, ORGANIZATION_SERVICE_MAX);
  const full = Array.from({ length: ORGANIZATION_SERVICES_MAX }, (_, i) => `Service ${i}`);
  const over = S.addOrganizationServices(full, "One more");
  assert.equal(over.services.length, ORGANIZATION_SERVICES_MAX);
  assert.match(over.problem, /Up to 20 services/);
  // One already there is no problem, even when the list is full.
  assert.equal(S.addOrganizationServices(full, "service 3").problem, null);
  assert.deepEqual(S.removeOrganizationService(["Tutoring", "Mentoring"], "TUTORING"), ["Mentoring"]);
  assert.ok(!S.organizationServiceSuggestions(["tutoring"]).includes("Tutoring"));
  assert.equal(S.organizationServiceSuggestions([]).length, S.ORGANIZATION_SERVICE_SUGGESTIONS.length);
  // What the list holds is what the details schema keeps.
  const parsed = organizationProfileStepSchema.parse({ description: "", website: "", contactEmail: "", phone: "", address: "", services: r.services });
  assert.deepEqual(parsed.services, ["Tutoring", "Equipment loans", "Mentoring"]);
  assert.equal(parsed.description, undefined);
});

test("a website typed without https:// gets it; one typed with a scheme is left for the schema to judge", () => {
  assert.equal(S.withHttps(" robotics.txstate.edu "), "https://robotics.txstate.edu");
  assert.equal(S.withHttps("https://robots.example.edu/join"), "https://robots.example.edu/join");
  assert.equal(S.withHttps("http://robots.example.edu"), "http://robots.example.edu");
  assert.equal(S.withHttps("   "), "");
  assert.equal(organizationProfileStepSchema.safeParse({ website: S.withHttps("robots.example.edu") }).success, true);
  assert.match(organizationProfileStepSchema.safeParse({ website: S.withHttps("http://robots.example.edu") }).error.issues[0].message, /https/);
});

test("the hours editor's rules: a day's sets of hours, copying a day, the week in few lines, special dates", () => {
  const hours = H.defaultBusinessHours();
  assert.deepEqual(H.hoursSummary(hours), [{ days: "Mon – Fri", text: "9 AM – 5 PM" }, { days: "Sat – Sun", text: "Closed" }]);
  const late = H.withHoursDay(hours, "wed", [{ open: "09:00", close: "12:00" }, { open: "13:00", close: "17:00" }]);
  assert.deepEqual(H.hoursSummary(late).map((l) => l.days), ["Mon – Tue", "Wed", "Thu – Fri", "Sat – Sun"]);
  assert.equal(hours.week.wed.length, 1, "the hours given were not changed");
  assert.deepEqual(H.hoursSummary(H.copyHoursDay(late, "wed", H.HOURS_WEEKDAYS))[0], { days: "Mon – Fri", text: "9 AM – 12 PM, 1 PM – 5 PM" });
  assert.deepEqual(H.hoursSummary(H.withHoursDay(hours, "sat", H.ALL_DAY_HOURS)).at(-2), { days: "Sat", text: "Open 24 hours" });

  assert.deepEqual(H.addHoursRange([]), [{ open: "09:00", close: "17:00" }]);
  assert.deepEqual(H.addHoursRange(H.DEFAULT_DAY_HOURS).at(-1), { open: "17:00", close: "21:00" });
  assert.deepEqual(H.addHoursRange([{ open: "09:00", close: "24:00" }]).at(-1), { open: "18:00", close: "21:00" });
  // A third set after one that closes at 9 PM runs to midnight: never one that opens and closes at the same time.
  const three = H.addHoursRange(H.addHoursRange(H.DEFAULT_DAY_HOURS));
  assert.deepEqual(three.at(-1), { open: "21:00", close: "24:00" });
  assert.deepEqual(H.addHoursRange([{ open: "20:30", close: "22:15" }]).at(-1), { open: "22:15", close: "24:00" });
  assert.equal(H.addHoursRange(three).length, H.MAX_HOURS_RANGES);
  assert.ok(H.isAllDayHours(H.ALL_DAY_HOURS) && !H.isAllDayHours(H.DEFAULT_DAY_HOURS) && !H.isAllDayHours([]));
  assert.equal(H.closesAfterMidnight({ open: "22:00", close: "02:00" }), true);
  assert.equal(H.closesAfterMidnight({ open: "09:00", close: "17:00" }), false);
  assert.equal(H.closesAfterMidnight({ open: "18:00", close: "24:00" }), false);

  // A special date starts closed, on the first free day from today where the hours are kept (Central: still the 24th).
  const now = new Date("2026-12-25T03:00:00Z");
  const one = H.addSpecialHoursDate(hours, now);
  assert.deepEqual(one.special, [{ date: "2026-12-24", label: null, closed: true, hours: [] }]);
  assert.deepEqual(H.addSpecialHoursDate(one, now).special.map((s) => s.date), ["2026-12-24", "2026-12-25"]);
  // Whatever the editor makes passes the schema the database's check mirrors.
  for (const h of [hours, late, H.copyHoursDay(late, "wed", H.HOURS_WEEKDAYS), H.addSpecialHoursDate(one, now), H.withHoursDay(hours, "sun", three)]) {
    assert.equal(businessHoursSchema.safeParse(h).success, true, JSON.stringify(h));
  }
});

test("the first two steps make the account: name, kind and campus, then the address and a password, and no owner", () => {
  assert.equal(organizationNameStepSchema.safeParse({ name: " Robotics Club ", kind: "club", universityId: UNI }).data.name, "Robotics Club");
  assert.match(organizationNameStepSchema.safeParse({ name: "R", kind: "club", universityId: UNI }).error.issues[0].message, /its name/);
  assert.match(organizationNameStepSchema.safeParse({ name: "Robotics Club", kind: "club", universityId: "" }).error.issues[0].message, /campus/);
  assert.match(organizationNameStepSchema.safeParse({ name: "Robotics Club", kind: "team", universityId: UNI }).error.issues[0].message, /kind/);
  // Any address the organization uses, a university's or not.
  assert.equal(organizationEmailStepSchema.safeParse({ email: " TXST.Robotics@Gmail.com ", password: "long-enough-1" }).data.email, "txst.robotics@gmail.com");
  assert.match(organizationEmailStepSchema.safeParse({ email: "robotics", password: "long-enough-1" }).error.issues[0].message, /email address/);
  assert.match(organizationEmailStepSchema.safeParse({ email: "club@txstate.edu", password: "short" }).error.issues[0].message, /at least 8/);

  const input = organizationStartSchema.parse({ name: "Robotics Club", kind: "club", universityId: UNI, email: "club@txstate.edu", password: "long-enough-1" });
  const meta = organizationStartMetadata(input);
  assert.deepEqual(meta, { full_name: "Robotics Club", account_type: "organization", organization_name: "Robotics Club", organization_kind: "club", organization_university_id: UNI });
  // No owner travels with the account: nobody is asked until the sign-up is submitted.
  assert.ok(!("organization_owner" in meta) && !("password" in meta) && !("email" in meta));
  // The website's one-page form still asks for the owner with the account.
  assert.equal(organizationSignUpSchema.safeParse({ ...input, owner: "" }).success, false);
});

test("the owner search: nothing sent for under two characters, the @ dropped, no search read as null, the limit told apart", async () => {
  const calls = [];
  const client = (answer) => ({ rpc: async (name, args) => { calls.push([name, args]); return answer; } });
  assert.equal(OWNER_SEARCH_MIN, 2);
  assert.deepEqual(await searchOrganizationOwners(client({ data: [MAYA], error: null }), " @m "), []);
  assert.equal(calls.length, 0);
  assert.deepEqual(await searchOrganizationOwners(client({ data: [MAYA], error: null }), " @Maya "), [MAYA]);
  assert.deepEqual(calls[0], ["organization_owner_search", { p_query: "Maya" }]);
  assert.deepEqual(await searchOrganizationOwners(client({ data: null, error: null }), "maya"), []);
  // A database from before migration 87 has no such function: the form then takes the username as typed.
  for (const code of ["PGRST202", "42883"]) assert.equal(await searchOrganizationOwners(client({ data: null, error: { code, message: "missing" } }), "maya"), null);
  const limit = { code: "22023", hint: "owner_search_limit", message: "You have searched many times. Try again in a while." };
  await assert.rejects(() => searchOrganizationOwners(client({ data: null, error: limit }), "maya"), (e) => isOwnerSearchLimit(e) && /many times/.test(e.message));
  assert.equal(isOwnerSearchLimit({ code: "22023", message: "other" }), false);
  assert.equal(isOwnerSearchLimit(null), false);
});

test("progress is written to the account's own metadata, only the keys given", async () => {
  const sent = [];
  const client = (error = null) => ({ auth: { updateUser: async (attrs) => { sent.push(attrs); return { data: {}, error }; } } });
  await saveOrganizationProgress(client(), { step: "details" });
  await saveOrganizationProgress(client(), { owner: "@mayatorres", step: "owner" });
  assert.deepEqual(sent, [{ data: { organization_step: "details" } }, { data: { organization_step: "owner", organization_owner: "mayatorres" } }]);
  await assert.rejects(() => saveOrganizationProgress(client(new Error("offline")), { step: "photo" }), /offline/);
});

test("making the account: a code to confirm, an address already registered, a refusal in plain words", async () => {
  const input = { name: "Robotics Club", kind: "club", universityId: UNI, email: "club@gmail.com", password: "long-enough-1" };
  const sent = [];
  const client = (answer) => ({ auth: { signUp: async (args) => { sent.push(args); return answer; } } });
  assert.deepEqual(await signUpOrganization(client({ data: { user: { identities: [{}] }, session: null }, error: null }), input, "https://x/cb"), { status: "confirm", email: "club@gmail.com" });
  assert.equal(sent[0].options.emailRedirectTo, "https://x/cb");
  assert.equal(sent[0].options.data.account_type, "organization");
  assert.ok(!("organization_owner" in sent[0].options.data));
  assert.deepEqual(await signUpOrganization(client({ data: { user: { identities: [{}] }, session: {} }, error: null }), input, "x"), { status: "signed-in" });
  await assert.rejects(() => signUpOrganization(client({ data: { user: { identities: [] }, session: null }, error: null }), input, "x"), new RegExp(ACCOUNT_EXISTS.slice(0, 30)));
  await assert.rejects(() => signUpOrganization(client({ data: {}, error: { message: "Database error saving new user" } }), input, "x"), new RegExp(ORGANIZATION_SIGN_UP_REFUSED.slice(0, 30)));
});
