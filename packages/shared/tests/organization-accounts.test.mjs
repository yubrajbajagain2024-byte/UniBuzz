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
