// Unit tests for organization accounts and students' events (migration 82): who an event is from, the sign-up and
// details schemas, the metadata the database's sign-up trigger reads, and the event form without an organization.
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

const { eventHost, handoverWaitsFor, isOfficialEvent } = await import("../src/events.ts");
const { eventFormSchema, organizationDetailsSchema, organizationSignUpSchema, organizationSignUpMetadata } = await import("../src/schemas/events.ts");
const { EVENT_SECTIONS, ORGANIZATION_KINDS, organizationKindLabel } = await import("../src/constants.ts");
const { isOrganizationRole, isBusinessRole, USER_ROLES } = await import("../src/business.ts");
// The whole schema module loads (the hours schema moved to its own file so events.ts can use it without a cycle).
const schemas = await import("../src/schemas/index.ts");

const UNI = "0b0e1c1e-58a5-4a0a-9f3a-0c0c0c0c0c0c";
const ANN = { id: "a1", full_name: "Ann Owner", username: "ann", avatar_url: null };
const ORG = { id: "o1", name: "Robotics Club", kind: "club", avatar_url: null, verified: true };

test("an organization account is its own role, neither a student nor a business", () => {
  assert.ok(USER_ROLES.includes("organization"));
  assert.equal(isOrganizationRole("organization"), true);
  assert.equal(isOrganizationRole("student"), false);
  assert.equal(isOrganizationRole(null), false);
  assert.equal(isBusinessRole("organization"), false);
});

test("the Events tabs are For you, Official and Unofficial; a university is a kind of organization", () => {
  assert.deepEqual(EVENT_SECTIONS.map((s) => s.value), ["foryou", "official", "unofficial"]);
  assert.ok(ORGANIZATION_KINDS.some((k) => k.value === "university"));
  assert.equal(organizationKindLabel("department"), "University department");
  assert.equal(organizationKindLabel("something new"), "Organization");
});

test("official means a calendar's or an organization's event; a student's is unofficial", () => {
  assert.equal(isOfficialEvent({ source: "feed" }), true);
  assert.equal(isOfficialEvent({ source: "organization" }), true);
  assert.equal(isOfficialEvent({ source: "student" }), false);
});

test("an organization's event names the organization and who runs its account, once they accepted", () => {
  const accepted = eventHost({ source: "organization", organization: { ...ORG, account_id: "acc1", owner_status: "accepted", owner: ANN }, author: null });
  assert.deepEqual(accepted, { kind: "organization", name: "Robotics Club", verified: true, avatar_url: null, path: "/profile/acc1", runBy: ANN });
  // Naming someone is not their agreement: an invited or declined owner is never shown.
  for (const owner_status of ["invited", "declined", "none"]) {
    assert.equal(eventHost({ source: "organization", organization: { ...ORG, account_id: "acc1", owner_status, owner: ANN }, author: null }).runBy, null);
  }
});

test("an organization students made themselves leads to its page, not to an account's profile", () => {
  const host = eventHost({ source: "organization", organization: { ...ORG, account_id: null, owner_status: "accepted", owner: ANN }, author: null });
  assert.equal(host.path, "/organizations/o1");
  assert.equal(host.runBy, ANN);
  // A row read before migration 82 carries no owner columns: nothing to show, nothing to break.
  assert.equal(eventHost({ source: "organization", organization: ORG, author: null }).runBy, null);
});

test("a student's event names the student; a calendar's names the calendar", () => {
  assert.deepEqual(eventHost({ source: "student", organization: null, author: ANN }), { kind: "student", name: "Ann Owner", avatar_url: null, path: "/profile/a1", person: ANN });
  assert.equal(eventHost({ source: "student", organization: null, author: { ...ANN, full_name: "" } }).name, "@ann");
  assert.deepEqual(eventHost({ source: "feed", organization: null, author: null }), { kind: "calendar", name: "Campus calendar" });
  // An author the reader may not see (a deleted account) falls back instead of throwing.
  assert.deepEqual(eventHost({ source: "student", organization: null, author: null }), { kind: "calendar", name: "Student event" });
});

const SIGNUP = { name: " Robotics Club ", kind: "club", universityId: UNI, email: " TXST.Robotics@Gmail.com ", password: "correct horse", owner: "@ann", website: "https://robotics.example", phone: "512 555 0100", address: "LBJ 3-1", description: "We build robots.", services: "Workshops\n\n Tutoring \nWorkshops" };

test("the organization sign-up takes any address, tidies it, and needs a campus and an owner", () => {
  const ok = organizationSignUpSchema.parse(SIGNUP);
  assert.equal(ok.email, "txst.robotics@gmail.com");
  assert.equal(ok.name, "Robotics Club");
  assert.equal(ok.owner, "ann");
  assert.deepEqual(ok.services, ["Workshops", "Tutoring"]);
  assert.equal(organizationSignUpSchema.safeParse({ ...SIGNUP, email: "club@outlook.com" }).success, true);
  for (const bad of [{ universityId: "" }, { owner: "" }, { owner: "@" }, { password: "short" }, { kind: "business" }, { name: "x" }, { website: "http://plain.example" }, { email: "not an address" }]) {
    assert.equal(organizationSignUpSchema.safeParse({ ...SIGNUP, ...bad }).success, false, JSON.stringify(bad));
  }
});

test("the sign-up's metadata is what the database's trigger reads, and never the password", () => {
  const meta = organizationSignUpMetadata(organizationSignUpSchema.parse(SIGNUP));
  assert.deepEqual(meta, {
    full_name: "Robotics Club",
    account_type: "organization",
    organization_name: "Robotics Club",
    organization_kind: "club",
    organization_about: "We build robots.",
    organization_website: "https://robotics.example",
    organization_phone: "512 555 0100",
    organization_address: "LBJ 3-1",
    organization_services: ["Workshops", "Tutoring"],
    organization_owner: "ann",
    organization_university_id: UNI,
  });
  assert.equal(JSON.stringify(meta).includes("correct horse"), false);
  const bare = organizationSignUpMetadata(organizationSignUpSchema.parse({ name: "Chess", kind: "club", universityId: UNI, email: "c@x.org", password: "12345678", owner: "bob" }));
  assert.equal(bare.organization_website, "");
  assert.deepEqual(bare.organization_services, []);
});

test("an organization's details: services capped and trimmed, hours optional and checked", () => {
  const many = Array.from({ length: 30 }, (_, i) => `Service ${i} ${"x".repeat(200)}`);
  const parsed = organizationDetailsSchema.parse({ name: "Robotics Club", kind: "club", services: many, contactEmail: "", phone: "" });
  assert.equal(parsed.services.length, 20);
  assert.ok(parsed.services.every((s) => s.length <= 80));
  assert.equal(parsed.contactEmail, undefined);
  assert.equal(parsed.hours, undefined);
  assert.equal(organizationDetailsSchema.parse({ name: "Robotics Club", kind: "club", hours: null }).hours, null);
  const week = { mon: [{ open: "09:00", close: "17:00" }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
  assert.equal(organizationDetailsSchema.safeParse({ name: "Robotics Club", kind: "club", hours: { timezone: "America/Chicago", week, special: [] } }).success, true);
  assert.equal(organizationDetailsSchema.safeParse({ name: "Robotics Club", kind: "club", hours: { timezone: "Mars/Olympus", week, special: [] } }).success, false);
  assert.equal(organizationDetailsSchema.safeParse({ name: "Robotics Club", kind: "club", contactEmail: "nope" }).success, false);
  assert.equal(typeof schemas.businessHoursSchema.parse, "function");
});

test("an event needs no organization: a student's own, or an organization account's", () => {
  const base = { title: "Board games", startsAt: "2026-12-20T18:00:00.000Z", category: "social", allDay: "" };
  assert.equal(eventFormSchema.parse(base).organizationId, undefined);
  assert.equal(eventFormSchema.parse({ ...base, organizationId: "" }).organizationId, undefined);
  assert.equal(eventFormSchema.parse({ ...base, organizationId: UNI }).organizationId, UNI);
  assert.equal(eventFormSchema.safeParse({ ...base, organizationId: "not-a-uuid" }).success, false);
});

test("Buzz is students' own: no organization and no business account uses it", async () => {
  const { usesBuzz } = await import("../src/business.ts");
  assert.equal(usesBuzz("student"), true);
  assert.equal(usesBuzz("admin"), true);
  assert.equal(usesBuzz(undefined), true);
  assert.equal(usesBuzz("organization"), false);
  assert.equal(usesBuzz("business_owner"), false);
  assert.equal(usesBuzz("business_staff"), false);
});

test("Buzz is students' own: a member who signed up as a professor has none, and only Buzz is taken away", async () => {
  const { usesBuzz } = await import("../src/business.ts");
  const access = await import("../src/account-access.ts");
  assert.equal(usesBuzz("student", "professor"), false);
  assert.equal(usesBuzz("admin", "professor"), false);
  // A student, and anyone whose answer is not known (a profile from before migration 84, one not loaded yet).
  for (const said of ["student", null, undefined, "something-new"]) assert.equal(usesBuzz("student", said), true);
  // The other kinds of account are refused whatever the column holds; the label opens nothing.
  for (const role of ["organization", "business_owner", "business_staff"]) for (const said of ["student", "professor", null]) assert.equal(usesBuzz(role, said), false);
  const student = access.accountAccess("student", undefined, "student");
  assert.deepEqual(student, { buzz: true, explore: true, startsChats: true, orbit: true, events: true });
  assert.deepEqual(access.accountAccess("student", undefined, "professor"), { ...student, buzz: false });
  assert.deepEqual(access.accountAccess("admin", null, "professor"), { ...student, buzz: false });
  assert.deepEqual(access.accountAccess("student", undefined, undefined), student);
  // An organization's and a business's answers do not move with it.
  assert.deepEqual(access.accountAccess("organization", true, "professor"), access.accountAccess("organization", true));
  assert.deepEqual(access.accountAccess("business_owner", true, "professor"), access.accountAccess("business_owner", true));
});

test("the Buzz notice: a professor's own words, the general ones for any other account kept out", async () => {
  const access = await import("../src/account-access.ts");
  const general = access.ACCESS_NOTICES.buzz.body;
  // The general words are true of every account they can meet, a professor included (the Buzz pages' own fallback).
  for (const kind of ["professor", "organization", "business"]) assert.ok(general.includes(kind), `the general notice does not name ${kind} accounts`);
  for (const said of ["student", null, undefined]) assert.equal(access.buzzNoticeBody(said), general);
  const professor = access.buzzNoticeBody("professor");
  assert.equal(professor, access.BUZZ_PROFESSOR_NOTICE_BODY);
  assert.match(professor, /professors do not open it/);
  assert.match(professor, /Everything else on UniBuzz is yours/);
  // The answer was the person's own and is fixed after sign-up: a student who chose Professor by mistake is told who changes it.
  assert.match(professor, /chose Professor by mistake/);
  assert.match(professor, /support/);
  // A notice, never a fault, and never a claim that anyone was verified.
  assert.doesNotMatch(professor, /verified|error|wrong with/i);
  // The database says the same sentence to a professor as to the others: migration 85 narrows who passes
  // buzz_v2_account_ok() and raises nothing of its own, so isBuzzStudentsOnly() knows its refusal already.
  const migration = (await import("node:fs")).readFileSync(new URL("../../../supabase/migrations/20261219000000_buzz_professors.sql", import.meta.url), "utf8");
  assert.ok(migration.includes("p.academic_role = 'professor'"), "migration 85 does not ask about a professor");
  assert.ok(!/raise exception/.test(migration), "migration 85 raises a refusal of its own: teach isBuzzStudentsOnly() its words");
});

test("what a reading organization is told is the database's own sentence", async () => {
  const { ORGANIZATION_ORBIT_READ_ONLY } = await import("../src/business.ts");
  const fs = await import("node:fs");
  const migration = fs.readFileSync(new URL("../../../supabase/migrations/20261216000000_organization_accounts.sql", import.meta.url), "utf8");
  assert.ok(migration.includes(`raise exception '${ORGANIZATION_ORBIT_READ_ONLY}'`), "the migration says something else");
});

test("a change of address: a wrong or stale code is answered in the person's words, before and after Supabase", async () => {
  const { authErrorMessage, CODE_REFUSED } = await import("../src/auth.ts");
  const { confirmEmailChange } = await import("../src/queries/auth.ts");
  assert.equal(authErrorMessage("Token has expired or is invalid"), CODE_REFUSED);
  assert.equal(authErrorMessage("A user with this email address has already been registered"), "That address already has a UniBuzz account.");
  // A code that is not digits never reaches Supabase.
  const never = { auth: { verifyOtp: () => { throw new Error("asked Supabase"); } } };
  await assert.rejects(() => confirmEmailChange(never, "club@txstate.edu", "abc"), { message: CODE_REFUSED });
  // One side confirmed: the new address is still owed. Both: it is in force.
  const calls = [];
  const client = (user) => ({ auth: {
    verifyOtp: async (args) => { calls.push(args); return { error: null }; },
    refreshSession: async () => ({}),
    getUser: async () => ({ data: { user }, error: null }),
  } });
  assert.deepEqual(await confirmEmailChange(client({ email: "club@gmail.com", new_email: "club@txstate.edu" }), " Club@TXSTATE.edu ", "1234 5678"), { email: "club@gmail.com", pending: "club@txstate.edu" });
  assert.deepEqual(calls[0], { email: "club@txstate.edu", token: "12345678", type: "email_change" });
  assert.deepEqual(await confirmEmailChange(client({ email: "club@txstate.edu" }), "club@gmail.com", "87654321"), { email: "club@txstate.edu", pending: null });
});

test("a hand-over waits for two people: the person asked and the owner in place, in either order", () => {
  assert.equal(handoverWaitsFor({ accepted: false, released: false }), "both");
  assert.equal(handoverWaitsFor({ accepted: true, released: false }), "current");
  assert.equal(handoverWaitsFor({ accepted: false, released: true }), "incoming");
  assert.equal(handoverWaitsFor({ accepted: true, released: true }), "nobody");
});

test("the database's refusal of an organization leaving its university address is answered in the person's words", async () => {
  const { authErrorMessage, ORGANIZATION_EMAIL_REFUSED } = await import("../src/auth.ts");
  assert.match(ORGANIZATION_EMAIL_REFUSED, /university's domain/);
  assert.equal(authErrorMessage("An organization's university email can only change to another address at its own university."), ORGANIZATION_EMAIL_REFUSED);
  // Supabase's general report of a failure is not about an address: it stays what it was.
  assert.equal(authErrorMessage("Error updating user"), "Error updating user");
});

// --- What an account may open, and the words for it (packages/shared/src/account-access.ts) --------------------------
// Each test below holds one finding of the look at the screens on staging (2026-12-16) in place.
const access = await import("../src/account-access.ts");
const { ORGANIZATION_ORBIT_READ_ONLY } = await import("../src/business.ts");

test("one answer for what each kind of account opens", () => {
  const student = access.accountAccess("student");
  assert.deepEqual(student, { buzz: true, explore: true, startsChats: true, orbit: true, events: true });
  // Nothing changes for students, staff, or a profile from before the roles.
  for (const role of ["admin", null, undefined, "something-new"]) assert.deepEqual(access.accountAccess(role), student);
  assert.deepEqual(access.accountAccess("student", false), student, "a student is never 'reading'");
  const posting = access.accountAccess("organization", true);
  assert.deepEqual(posting, { buzz: false, explore: false, startsChats: false, orbit: true, events: true });
  const reading = access.accountAccess("organization", false);
  assert.deepEqual(reading, { buzz: false, explore: false, startsChats: false, orbit: false, events: true });
  // Not known yet counts as reading: a screen that has not heard never offers the camera.
  assert.deepEqual(access.accountAccess("organization"), reading);
  assert.deepEqual(access.accountAccess("organization", null), reading);
  for (const role of ["business_owner", "business_staff"]) {
    assert.deepEqual(access.accountAccess(role, true), { buzz: false, explore: false, startsChats: false, orbit: false, events: false });
  }
  // Every role the database knows is answered for.
  for (const role of USER_ROLES) assert.equal(typeof access.accountAccess(role).buzz, "boolean");
});

test("a refusal on purpose is told apart from a failure, and has a notice of its own", async () => {
  // Buzz (migration 83): the database's sentence, however it arrives.
  assert.equal(access.isBuzzStudentsOnly("Buzz is for students."), true);
  assert.equal(access.isBuzzStudentsOnly(new Error("buzz:forbidden:Buzz is for students.")), true);
  assert.equal(access.isBuzzStudentsOnly({ message: "Buzz is for students.", code: "forbidden" }), true);
  for (const other of ["Buzz didn't load. That's on us.", "That buzz isn't available.", new Error("Network request failed"), null, undefined, 42, {}]) {
    assert.equal(access.isBuzzStudentsOnly(other), false);
  }
  const buzzMigration = (await import("node:fs")).readFileSync(new URL("../../../supabase/migrations/20261217000000_buzz_students.sql", import.meta.url), "utf8");
  assert.ok(buzzMigration.includes(`raise exception 'buzz:forbidden:${access.BUZZ_STUDENTS_ONLY_REFUSAL}'`), "migration 83 says something else");
  // Orbit for an organization that reads: the same sentence the database raises.
  assert.equal(access.isOrbitReadOnlyRefusal(new Error(ORGANIZATION_ORBIT_READ_ONLY)), true);
  assert.equal(access.isOrbitReadOnlyRefusal("Could not update your like."), false);
  // A conversation an organization may not start: the migration's sentence, titled as the rule it is.
  const migration = (await import("node:fs")).readFileSync(new URL("../../../supabase/migrations/20261216000000_organization_accounts.sql", import.meta.url), "utf8");
  assert.ok(migration.includes(`raise exception '${access.ORGANIZATION_REPLIES_ONLY_REFUSAL}'`), "the migration says something else");
  const refused = new Error(access.ORGANIZATION_REPLIES_ONLY_REFUSAL);
  assert.equal(access.isRepliesOnlyRefusal(refused), true);
  assert.equal(access.chatRefusalTitle(refused, "Couldn't open the chat"), "Organizations reply first");
  assert.doesNotMatch(access.chatRefusalTitle(refused, "Couldn't open the chat"), /couldn.t|fail|error|try again/i);
  for (const failure of [new Error("Network request failed"), "Could not open the chat", null, undefined]) {
    assert.equal(access.isRepliesOnlyRefusal(failure), false);
    assert.equal(access.chatRefusalTitle(failure, "Couldn't open the chat"), "Couldn't open the chat");
  }
  // The notices blame nothing and nobody: no "didn't load", no "on us", no "try again", no "error".
  for (const key of ["buzz", "explore", "orbit"]) {
    const n = access.ACCESS_NOTICES[key];
    assert.ok(n.title.length > 0 && n.body.length > 0);
    assert.doesNotMatch(`${n.title} ${n.body}`, /didn.t load|on us|try again|error|went wrong/i);
    assert.equal(access.accessNoticeKey(key), key);
  }
  assert.equal(access.ACCESS_NOTICES.orbit.body, ORGANIZATION_ORBIT_READ_ONLY);
  for (const other of ["", "Buzz", "listings", null, undefined, ["buzz"]]) assert.equal(access.accessNoticeKey(other), null);
});

test("an organization that only reads Orbit is not told to post or share Stories", () => {
  assert.match(access.exploreNoticeBody(true), /Post, share Stories and publish events/);
  const reading = access.exploreNoticeBody(false);
  assert.match(reading, /Publish events instead/);
  assert.doesNotMatch(reading, /^.*\bPost, share Stories\b/);
  assert.match(reading, /with a university email/);
  for (const body of [access.exploreNoticeBody(true), reading]) assert.ok(body.startsWith(access.ACCESS_NOTICES.explore.body));
});

test("the staff views say which of the two an organization is in the same words", () => {
  assert.equal(access.organizationOrbitLabel(true), "university email: posts on Orbit");
  assert.equal(access.organizationOrbitLabel(false), "other email: reads Orbit");
});

test("a staff view says whose move an organization's registration waits for", () => {
  const step = access.organizationReviewStep;
  const waiting = { verified: false, status: "active", account_id: "acc", account_confirmed: true, owner_username: "ann" };
  // Staff decide only once the address is confirmed and the owner accepted: the database refuses Verify before that.
  assert.equal(step({ ...waiting, owner_status: "accepted" }).state, "decide");
  assert.match(step({ ...waiting, owner_status: "accepted" }).detail, /^@ann accepted\. Verify approves it/);
  for (const owner_status of ["invited", "declined", "none", undefined]) assert.equal(step({ ...waiting, owner_status }).state, "waiting", String(owner_status));
  assert.equal(step({ ...waiting, owner_status: "invited" }).title, "Waiting for @ann to accept");
  assert.equal(step({ ...waiting, owner_status: "declined" }).title, "@ann declined to be its owner");
  assert.equal(step({ ...waiting, owner_status: "none", owner_username: null }).title, "Waiting for the organization to name an owner");
  // An unconfirmed address comes first, whatever the owner answered: the account cannot log in yet.
  for (const owner_status of ["accepted", "invited", "none"]) assert.equal(step({ ...waiting, account_confirmed: false, owner_status }).short, "email not confirmed");
  // An organization a student made has no owner to wait for; neither has a database from before the accounts.
  assert.equal(step({ verified: false, status: "active" }).state, "decide");
  assert.equal(step({ verified: false, status: "active", account_id: null, owner_status: "none" }).state, "decide");
  // Decided: approved, hidden (whatever else is true), and verified with nobody answering for it.
  assert.equal(step({ ...waiting, verified: true, owner_status: "accepted" }).state, "approved");
  assert.equal(step({ verified: true, status: "active" }).state, "approved");
  assert.equal(step({ ...waiting, status: "hidden", owner_status: "accepted" }).state, "hidden");
  assert.equal(step({ ...waiting, verified: true, status: "hidden", owner_status: "accepted" }).state, "hidden");
  assert.equal(step({ ...waiting, verified: true, owner_status: "declined" }).state, "waiting");
  assert.match(step({ ...waiting, verified: true, owner_status: "declined" }).detail, /^Its account is closed until an owner has accepted\. Unverify it/);
  // Every answer has its words, and only "decide" tells staff to press a button now.
  for (const o of [waiting, { ...waiting, owner_status: "accepted" }, { ...waiting, account_confirmed: false }, { ...waiting, status: "hidden" }, { verified: true, status: "active" }]) {
    const s = step(o);
    assert.ok(s.short && s.title && s.detail);
    assert.equal(/^Ready for your decision$/.test(s.title), s.state === "decide");
  }
});

test("an empty list of conversations never tells an organization to write first", () => {
  const organization = access.messagesEmptyText("organization");
  assert.doesNotMatch(organization, /listing owner|start a new chat/i);
  assert.match(organization, /reply/);
  for (const role of ["student", "admin", null, undefined]) assert.match(access.messagesEmptyText(role), /start a new chat/);
});

test("Log in and Forgot password do not call the address a university email", () => {
  assert.equal(access.SIGN_IN_COPY.emailLabel, "Email");
  for (const words of Object.values(access.SIGN_IN_COPY)) assert.doesNotMatch(words, /university/i);
  // The line under the field on the website: a student's domain is named, and an organization is not told to use it.
  assert.equal(access.signInEmailHint([]), "The email you signed up with.");
  assert.equal(access.signInEmailHint(["txstate.edu"]), "Students use their @txstate.edu email; organizations, the email they signed up with.");
  assert.match(access.signInEmailHint(["txstate.edu", "utexas.edu"]), /^Students use their university email; organizations, /);
  for (const domains of [[], ["txstate.edu"], ["a.edu", "b.edu"]]) assert.doesNotMatch(access.signInEmailHint(domains), /^Use your/);
});

test("the owner field never offers again the person who said no", () => {
  assert.equal(access.ownerFieldValue("ann", "invited"), "ann");
  assert.equal(access.ownerFieldValue("ann", "accepted"), "ann");
  assert.equal(access.ownerFieldValue("ann", "declined"), "");
  assert.equal(access.ownerFieldValue("ann", "none"), "");
  for (const status of ["invited", "accepted", "declined", "none", null, undefined]) {
    assert.equal(access.ownerFieldValue(null, status), "");
    assert.equal(access.ownerFieldValue("", status), "");
  }
  assert.equal(access.ownerFieldValue("ann", null), "");
});

test("the profile's contact email and the sign-in email are two things, told apart by name", () => {
  const copy = access.ORGANIZATION_EMAIL_COPY;
  assert.notEqual(copy.signInTitle, copy.contactLabel);
  assert.match(copy.signInNote, /not shown on your profile/);
  assert.match(copy.contactHint, /Shown on your profile/);
  assert.match(copy.contactHint, /separate from your sign-in email/);
  assert.equal(access.contactEmailStanding(null, "club@txstate.edu"), "none");
  assert.equal(access.contactEmailStanding("  ", "club@txstate.edu"), "none");
  assert.equal(access.contactEmailStanding("Club@TXState.edu ", "club@txstate.edu"), "same");
  assert.equal(access.contactEmailStanding("hello@club.org", "club@txstate.edu"), "different");
  assert.equal(access.contactEmailLine(null, "club@txstate.edu"), "Your profile shows no contact email.");
  assert.match(access.contactEmailLine("club@txstate.edu", "club@txstate.edu"), /this address/);
  assert.equal(access.contactEmailLine("hello@club.org", "club@txstate.edu"), "Your profile shows hello@club.org as its contact email.");
});

test("after the sign-in email changes, only a profile left showing the old one is offered the new one", () => {
  // The finding: registered with an outside address, shown on the profile; changed to the university's; the profile kept the old one.
  assert.equal(access.contactEmailIsStale("club@gmail.com", "club@gmail.com", "club@txstate.edu"), true);
  assert.equal(access.contactEmailIsStale("Club@Gmail.com", "club@gmail.com ", "club@txstate.edu"), true);
  // An address chosen apart from the sign-in email is the organization's own choice, and none shown stays none.
  assert.equal(access.contactEmailIsStale("hello@club.org", "club@gmail.com", "club@txstate.edu"), false);
  assert.equal(access.contactEmailIsStale(null, "club@gmail.com", "club@txstate.edu"), false);
  assert.equal(access.contactEmailIsStale("", "club@gmail.com", "club@txstate.edu"), false);
  // Nothing changed, or it already shows the new one.
  assert.equal(access.contactEmailIsStale("club@txstate.edu", "club@gmail.com", "club@txstate.edu"), false);
  assert.equal(access.contactEmailIsStale("club@gmail.com", "club@gmail.com", "club@gmail.com"), false);
});

test("a post or a comment is read with its author, or not at all", async () => {
  // A closed organization's profile is hidden from students (migration 82). The database hides what it posted too; the
  // queries ask for the author as a condition, so a row that slips past never reaches a screen without one.
  const { FEED_POST_SELECT } = await import("../src/queries/feed-select.ts");
  const { COMMENT_SELECT } = await import("../src/queries/engagement.ts");
  assert.match(FEED_POST_SELECT, /author:profiles!feed_posts_author_id_fkey!inner\(/);
  assert.match(COMMENT_SELECT, /author:profiles!post_comments_user_id_fkey!inner\(/);
  const migration = (await import("node:fs")).readFileSync(new URL("../../../supabase/migrations/20261216000000_organization_accounts.sql", import.meta.url), "utf8");
  for (const [table, column] of [["feed_posts", "author_id"], ["post_comments", "user_id"], ["stories", "author_id"]]) {
    assert.ok(migration.includes(`['${table}', '${column}']`), `${table} is not hidden with a closed organization's profile`);
  }
});
