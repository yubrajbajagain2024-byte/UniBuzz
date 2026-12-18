import { APP_NAME, ORGANIZATION_SERVICE_MAX, ORGANIZATION_SERVICES_MAX } from "./constants";

/*
 * An organization's sign-up as steps (the app), beyond the screens: the steps and their order, what each says, where
 * a sign-up left off, what still keeps it from being submitted, the words of the screen that waits for approval, and
 * the services an organization lists. Pure, so it is tested offline (tests/organization-signup.test.mjs). The account
 * and its rules are migration 82's; the reads and writes are in queries/events.ts and queries/onboarding.ts.
 *
 * The flow, in order: the organization's name and kind (name), the address it signs in with and its code (email),
 * then, signed in: the person who answers for it (owner), what its profile says (details), its picture and hours
 * (photo), and a last look (review). Submitting is what asks the owner: until then nobody is told anything, and each
 * step's answers are kept, so the sign-up can be left and picked up again. After it, the account waits for its owner
 * and for staff on a screen of its own (organizationPending()).
 */

// -----------------------------------------------------------------------------
// The steps
// -----------------------------------------------------------------------------
export const ORGANIZATION_STEPS = ["name", "email", "owner", "details", "photo", "review"] as const;
export type OrganizationStep = (typeof ORGANIZATION_STEPS)[number];
export const ORGANIZATION_STEP_COUNT = ORGANIZATION_STEPS.length;

export function isOrganizationStep(value: unknown): value is OrganizationStep {
  return typeof value === "string" && (ORGANIZATION_STEPS as readonly string[]).includes(value);
}

/** 1 for the name, 6 for the review: the "Step 3 of 6" above each screen. */
export function organizationStepNumber(step: OrganizationStep): number {
  return ORGANIZATION_STEPS.indexOf(step) + 1;
}

/** The step after this one, or null after the review (which submits). */
export function nextOrganizationStep(step: OrganizationStep): OrganizationStep | null {
  return ORGANIZATION_STEPS[ORGANIZATION_STEPS.indexOf(step) + 1] ?? null;
}

/** The step before this one, or null for the first. */
export function previousOrganizationStep(step: OrganizationStep): OrganizationStep | null {
  return ORGANIZATION_STEPS[ORGANIZATION_STEPS.indexOf(step) - 1] ?? null;
}

const STEP_COPY: Record<OrganizationStep, { title: string; body: string }> = {
  name: { title: "Your organization", body: "Its name as people know it on campus, and what kind it is." },
  email: { title: "Sign-in email", body: "The address your organization signs in with. Any mailbox it uses works; we confirm it with a code." },
  owner: { title: "Account owner", body: "The verified student or staff member who answers for this account. They are asked to accept once you submit, and their name is shown on your profile and events." },
  details: { title: "Profile details", body: "What people read on your profile, and how they reach you. Everything here is optional." },
  photo: { title: "Photo and hours", body: "A picture for your profile, and when people can find you. Both are optional." },
  review: { title: "Review and submit", body: `Check what you entered. When you submit, your owner is asked to accept, then ${APP_NAME} staff review your organization.` },
};

/**
 * A step's heading and the line under it. `confirmed` is the email step once the account exists: the address is
 * confirmed and shown, no longer asked for. Whether the profile shows it is said beside it (contactEmailLine()): the
 * sign-up starts the public contact email as this same address, until the profile's details change it.
 */
export function organizationStepCopy(step: OrganizationStep, opts: { confirmed?: boolean } = {}): { title: string; body: string } {
  if (step === "email" && opts.confirmed) return { title: "Sign-in email", body: "Confirmed. Your organization signs in with this address." };
  return STEP_COPY[step];
}

// -----------------------------------------------------------------------------
// Where a sign-up left off
// -----------------------------------------------------------------------------
/*
 * Signed in, what a step saved is the organization's own row. Two things have no column there before the sign-up is
 * submitted: the step it reached, and the person picked as owner (naming them on the organization is what asks them,
 * and that waits for Submit). The account keeps both in its own metadata, where organization_account_open() already
 * reads the owner a sign-up typed.
 */
export const ORGANIZATION_STEP_KEY = "organization_step";
export const ORGANIZATION_OWNER_KEY = "organization_owner";

/** A username as it is kept: without the @, trimmed. */
export function ownerUsernameOf(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/^@+/, "") : "";
}

/** The step and the owner's username an account's metadata keeps (nothing kept reads as null and ""). */
export function organizationProgressOf(metadata: unknown): { step: OrganizationStep | null; owner: string } {
  const m = (typeof metadata === "object" && metadata !== null ? metadata : {}) as Record<string, unknown>;
  return { step: isOrganizationStep(m[ORGANIZATION_STEP_KEY]) ? (m[ORGANIZATION_STEP_KEY] as OrganizationStep) : null, owner: ownerUsernameOf(m[ORGANIZATION_OWNER_KEY]) };
}

/** The same two things as metadata to save; only the keys given are written (an owner of null or "" clears the pick). */
export function organizationProgressMetadata(progress: { step?: OrganizationStep; owner?: string | null }): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (progress.step !== undefined) data[ORGANIZATION_STEP_KEY] = progress.step;
  if (progress.owner !== undefined) data[ORGANIZATION_OWNER_KEY] = ownerUsernameOf(progress.owner);
  return data;
}

type OwnerLike = { full_name?: string | null; username?: string | null } | null | undefined;
type OrganizationLike = { name?: string | null; owner_status?: string | null; verified?: boolean | null; status?: string | null } | null | undefined;
type StateLike = { organization: OrganizationLike; owner?: OwnerLike; open?: boolean } | null | undefined;

/**
 * Whether the sign-up was submitted: its owner was asked. Anything but "none" says so (asked, accepted, or declined,
 * which is answered by choosing someone else, not by starting over). An organization registered on the website, whose
 * form names the owner at once, is submitted from its first sign-in.
 */
export function organizationSubmitted(state: StateLike): boolean {
  const status = state?.organization?.owner_status;
  return status === "invited" || status === "accepted" || status === "declined";
}

/**
 * The step a signed-in account's sign-up opens at. Without an organization (its name was taken on the campus, or it
 * named no campus) the name comes first again; otherwise the step it had reached, and the owner for an account that
 * has just confirmed its address.
 */
export function organizationResumeStep(state: StateLike, saved: OrganizationStep | null): OrganizationStep {
  if (!state?.organization) return "name";
  return saved && saved !== "name" && saved !== "email" ? saved : "owner";
}

/** What still keeps a sign-up from being submitted, each with the step that settles it. Empty when it can go. */
export function organizationSubmitProblems(input: { hasOrganization: boolean; owner: string }): { step: OrganizationStep; message: string }[] {
  const problems: { step: OrganizationStep; message: string }[] = [];
  if (!input.hasOrganization) problems.push({ step: "name", message: "Give your organization its name and kind." });
  if (!ownerUsernameOf(input.owner)) problems.push({ step: "owner", message: "Choose the person who answers for this account." });
  return problems;
}

// -----------------------------------------------------------------------------
// Waiting for approval
// -----------------------------------------------------------------------------
export type OrganizationWaitRow = { key: "submitted" | "owner" | "staff"; state: "done" | "waiting" | "todo"; title: string; body: string };
export type OrganizationPending = {
  /** What the screen is headed with, and the line under it. */
  title: string;
  body: string;
  /** What happens in order: submitted, the owner's answer, staff's approval. */
  rows: OrganizationWaitRow[];
  /** The owner said no (or stepped down): the one thing the account has to do is choose someone else. */
  needsOwner: boolean;
};

/**
 * The screen a submitted sign-up waits on, in words: what it is waiting for now, and the three things that open the
 * account in the order they happen. `confirmed` is whether the account's address is confirmed (an owner named on the
 * website's form is asked only then).
 */
export function organizationPending(state: StateLike, confirmed = true): OrganizationPending {
  const o = state?.organization ?? null;
  const name = o?.name?.trim() || "Your organization";
  const person = state?.owner ?? null;
  const who = person?.full_name?.trim() || (person?.username ? `@${person.username}` : "your owner");
  const status = o?.owner_status ?? "none";
  const verified = Boolean(o?.verified);
  const hidden = o?.status != null && o.status !== "active";

  const rows: OrganizationWaitRow[] = [
    { key: "submitted", state: "done", title: "Submitted", body: "Your details are saved. You can still change them." },
    {
      key: "owner",
      state: status === "accepted" ? "done" : status === "invited" ? "waiting" : "todo",
      title: "Your owner accepts",
      body:
        status === "accepted"
          ? `${who} answers for this account.`
          : status === "invited"
            ? confirmed
              ? `We asked ${who}. They find it in their ${APP_NAME} notifications.`
              : `${who} is asked once you confirm your email address.`
            : status === "declined"
              ? `${who} declined. Choose someone else.`
              : "Choose the person who answers for this account.",
    },
    {
      key: "staff",
      state: verified ? "done" : status === "accepted" ? "waiting" : "todo",
      title: `${APP_NAME} staff approve`,
      body: verified ? "Approved." : status === "accepted" ? "Staff are reviewing your organization. You are told here as soon as they decide." : "Staff review your organization once your owner has accepted.",
    },
  ];

  if (status === "declined" || status === "none") {
    return { title: status === "declined" ? `${who} declined` : "Choose your owner", body: `${name} needs a verified student or staff member to answer for it before staff can review it.`, rows, needsOwner: true };
  }
  if (status === "invited") {
    return { title: `Waiting for ${who}`, body: `${name} opens once ${who} has accepted and ${APP_NAME} staff have approved it. Until then nobody sees its profile.`, rows, needsOwner: false };
  }
  if (!verified) {
    return { title: "With staff for review", body: `${who} accepted. ${name} opens as soon as ${APP_NAME} staff approve it. Until then nobody sees its profile.`, rows, needsOwner: false };
  }
  if (hidden) {
    return { title: `${name} is not shown`, body: `${APP_NAME} staff took it off the app for now. Write to support from the website if you think this is a mistake.`, rows, needsOwner: false };
  }
  return { title: `${name} is open`, body: `Its profile shows to everyone on ${APP_NAME}, and its events appear in Official.`, rows, needsOwner: false };
}

// -----------------------------------------------------------------------------
// The website
// -----------------------------------------------------------------------------
/**
 * A website as people type it ("robotics.txstate.edu") made the link the profile needs: https:// is put in front when
 * no scheme was typed. One typed with http:// is left as it is, for the schema to say that only https is taken.
 */
export function withHttps(typed: string): string {
  const value = typed.trim();
  return value === "" || /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
}

// -----------------------------------------------------------------------------
// Services
// -----------------------------------------------------------------------------
/** What organizations most often offer: one tap adds one. Anything else is typed. */
export const ORGANIZATION_SERVICE_SUGGESTIONS = ["Tutoring", "Advising", "Mentoring", "Workshops", "Study groups", "Volunteering", "Career help", "Equipment loans", "Meeting space", "Wellness"] as const;

const sameService = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Adds what was typed to the services: one, or several separated by commas or lines (a pasted list). Each is trimmed,
 * cut at the longest a service may be, and left out when the list has it already, whatever its capitals. `problem`
 * says why something was not added (the list is full); the database keeps the same limits.
 */
export function addOrganizationServices(list: readonly string[], typed: string): { services: string[]; problem: string | null } {
  const services = [...list];
  let problem: string | null = null;
  for (const part of typed.split(/\r?\n|,/)) {
    const service = part.replace(/\s+/g, " ").trim().slice(0, ORGANIZATION_SERVICE_MAX).trim();
    if (!service || services.some((s) => sameService(s, service))) continue;
    if (services.length >= ORGANIZATION_SERVICES_MAX) {
      problem = `Up to ${ORGANIZATION_SERVICES_MAX} services.`;
      break;
    }
    services.push(service);
  }
  return { services, problem };
}

export function removeOrganizationService(list: readonly string[], service: string): string[] {
  return list.filter((s) => !sameService(s, service));
}

/** The suggestions the list does not have yet. */
export function organizationServiceSuggestions(list: readonly string[]): string[] {
  return ORGANIZATION_SERVICE_SUGGESTIONS.filter((s) => !list.some((x) => sameService(x, s)));
}
