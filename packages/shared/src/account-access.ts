import { isBusinessRole, isOrganizationRole, ORGANIZATION_ORBIT_READ_ONLY } from "./business";

/**
 * What an account may open on the student side, by its role and, for an organization, whether its address opens
 * Orbit to it (migrations 82 and 83). The database is the rule; this is the one answer the website, the app and the
 * staff views give about it, so that no screen offers what the database refuses and each says the same thing when it
 * does not.
 */
export type AccountAccess = {
  /** Buzz, students' own. */
  buzz: boolean;
  /** Explore: the listings, saved listings and classes. */
  explore: boolean;
  /** Starting a conversation. An organization answers the people who wrote first. */
  startsChats: boolean;
  /** A post, a Reel, a Story, a like or a comment on Orbit (an event's likes and comments are not Orbit: see `events`). */
  orbit: boolean;
  /** Publishing an event, and liking or commenting on one. */
  events: boolean;
};

/**
 * `orbit` is the organization account's own state (`OrganizationAccountState.orbit`): true once its address is a
 * confirmed one at its campus's domain. Anything else, "not known yet" included, counts as reading, so a screen that
 * has not heard yet never offers the camera. Students, staff and anyone from before the roles have everything.
 */
export function accountAccess(role: string | null | undefined, orbit?: boolean | null): AccountAccess {
  if (isBusinessRole(role)) return { buzz: false, explore: false, startsChats: false, orbit: false, events: false };
  if (isOrganizationRole(role)) return { buzz: false, explore: false, startsChats: false, orbit: orbit === true, events: true };
  return { buzz: true, explore: true, startsChats: true, orbit: true, events: true };
}

/** A place an account is kept out of on purpose, and what it is told there: a notice, never an error. */
export type AccessNoticeKey = "buzz" | "explore" | "orbit";

export const ACCESS_NOTICES: Record<AccessNoticeKey, { title: string; body: string }> = {
  buzz: {
    title: "Buzz is for students",
    body: "Buzz is students' own anonymous space, so organization and business accounts do not open it. Nothing is wrong with your account.",
  },
  explore: {
    title: "Explore is for students",
    body: "Organization accounts do not use listings, saved listings or classes.",
  },
  orbit: { title: "Your organization reads Orbit", body: ORGANIZATION_ORBIT_READ_ONLY },
};

/** The notice a link's `?notice=` names (the website sends an account there from a page it is kept out of), or null. */
export function accessNoticeKey(value: unknown): AccessNoticeKey | null {
  return value === "buzz" || value === "explore" || value === "orbit" ? value : null;
}

/**
 * What an organization is told where Explore would be: what it does not use, and what it can do instead. One that
 * only reads Orbit is not told to post or share Stories, which the database would refuse.
 */
export function exploreNoticeBody(orbit: boolean): string {
  return orbit
    ? `${ACCESS_NOTICES.explore.body} Post, share Stories and publish events instead.`
    : `${ACCESS_NOTICES.explore.body} Publish events instead; with a university email your organization also posts and shares Stories.`;
}

/** The database's and the write API's words for an account that is not a student's in Buzz (migration 83). */
export const BUZZ_STUDENTS_ONLY_REFUSAL = "Buzz is for students.";

function messageOf(e: unknown): string {
  if (typeof e === "string") return e;
  if (typeof e === "object" && e !== null && "message" in e) return String((e as { message: unknown }).message ?? "");
  return "";
}

/**
 * Whether an error, or the message kept from one, is Buzz's refusal of an account that is not a student's: said on
 * purpose, so it is shown as the notice (`ACCESS_NOTICES.buzz`) with no "Try again", never as a failed load.
 */
export function isBuzzStudentsOnly(e: unknown): boolean {
  return messageOf(e).includes(BUZZ_STUDENTS_ONLY_REFUSAL);
}

/** The same for the database's refusal of a post, like or comment by an organization that only reads Orbit. */
export function isOrbitReadOnlyRefusal(e: unknown): boolean {
  return messageOf(e).includes(ORGANIZATION_ORBIT_READ_ONLY);
}

/** The database's words when an organization opens a conversation nobody started with it (migration 82). */
export const ORGANIZATION_REPLIES_ONLY_REFUSAL = "Organizations reply to people who message them first.";

/** Whether an error is that refusal: a rule, said as one, and not a chat that failed to open. */
export function isRepliesOnlyRefusal(e: unknown): boolean {
  return messageOf(e).includes(ORGANIZATION_REPLIES_ONLY_REFUSAL);
}

/**
 * The title over a chat that did not open: the caller's own for a failure, and for an organization kept to replying
 * a title that blames nothing (the sentence itself is the body, from the database).
 */
export function chatRefusalTitle(e: unknown, failed: string): string {
  return isRepliesOnlyRefusal(e) ? "Organizations reply first" : failed;
}

/** How the staff views say which of the two an organization account is, by the address it is registered with. */
export function organizationOrbitLabel(orbit: boolean): string {
  return orbit ? "university email: posts on Orbit" : "other email: reads Orbit";
}

/**
 * What an empty list of conversations says. An organization is not told to message a listing's owner or to start a
 * chat: it does neither.
 */
export function messagesEmptyText(role: string | null | undefined): string {
  return isOrganizationRole(role)
    ? "No conversations yet. People who message your organization appear here; organizations reply, they do not write first."
    : "No conversations yet. Message a listing owner, or start a new chat.";
}

/**
 * The words of Log in and Forgot password. Students sign in with a university address; organizations and businesses
 * with any, so the field is never called a university email there (sign-up's student form still asks for one).
 */
export const SIGN_IN_COPY = {
  emailLabel: "Email",
  lead: "Log in with the email you signed up with.",
} as const;

/**
 * The line under that field where the universities' domains are known (the website). A student is reminded of
 * theirs; an organization is not told to use an address it never had.
 */
export function signInEmailHint(domains: readonly string[]): string {
  if (domains.length === 0) return "The email you signed up with.";
  const students = domains.length === 1 ? `their @${domains[0]} email` : "their university email";
  return `Students use ${students}; organizations, the email they signed up with.`;
}

/**
 * What the "owner's username" field starts with: the person named, while they are asked or have accepted. Once they
 * declined or stepped down, or when nobody is named, it is empty, so the form never offers again the person who said no.
 */
export function ownerFieldValue(username: string | null | undefined, status: string | null | undefined): string {
  return username && (status === "invited" || status === "accepted") ? username : "";
}

/**
 * An organization has two addresses, and they are told apart everywhere by these words: the one its account signs in
 * with (Supabase Auth's, never shown to anyone, and the one that decides whether it posts on Orbit), and the one its
 * profile shows for people to write to (`organizations.contact_email`, empty to show none). Changing one never
 * changes the other.
 */
export const ORGANIZATION_EMAIL_COPY = {
  signInTitle: "Sign-in email",
  signInNote: "The address your organization signs in with. It is not shown on your profile.",
  contactLabel: "Public contact email",
  contactHint: "Shown on your profile for people to write to. It is separate from your sign-in email: changing one does not change the other. Leave it empty to show none.",
} as const;

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/** How the profile's contact email stands next to the sign-in email: none shown, the same address, or another one. */
export function contactEmailStanding(contact: string | null | undefined, signIn: string | null | undefined): "none" | "same" | "different" {
  if (!(contact ?? "").trim()) return "none";
  return same(contact, signIn) ? "same" : "different";
}

/** One sentence saying which address the profile shows, for the sign-in email's section. */
export function contactEmailLine(contact: string | null | undefined, signIn: string | null | undefined): string {
  const standing = contactEmailStanding(contact, signIn);
  if (standing === "none") return "Your profile shows no contact email.";
  if (standing === "same") return "Your profile shows this address as its contact email too.";
  return `Your profile shows ${(contact ?? "").trim()} as its contact email.`;
}

/**
 * Whether the profile is left showing the address the account has just stopped signing in with: the moment to offer
 * the new one in its place. An address the organization chose apart from its sign-in email is left alone.
 */
export function contactEmailIsStale(contact: string | null | undefined, previousSignIn: string | null | undefined, signIn: string | null | undefined): boolean {
  return Boolean((contact ?? "").trim()) && same(contact, previousSignIn) && !same(contact, signIn);
}
