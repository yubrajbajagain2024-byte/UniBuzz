import { APP_NAME } from "./constants";

/**
 * Changing an organization's owner (migration 89): what a request waits for, and the words the website, the app and
 * the staff screens show for each step and each answer. The database decides everything (the order of the three
 * confirmations, who may do which, the limits); this only names it, so every screen says the same thing.
 *
 * The three confirmations, in order: the owner in place approves from their own account with their password typed
 * again; the organization account confirms a code emailed to the address it is registered with; the person asked
 * accepts from their own account. Staff approve the first step only for an owner who cannot.
 */

/** Which confirmation a request waits for. */
export type OwnershipTransferStep = "owner" | "code" | "new_owner";

/** Why an owner cannot approve: the one case where staff approve in their place. */
export type OwnerUnableCause = "deleted" | "deactivated" | "unverified";

/** The limits the database holds, for the words that mention them (changing one here changes no rule). */
export const OWNERSHIP_TRANSFER_LIMITS = { hours: 48, codes: 4, tries: 5, passwordMinutes: 10, codeMinutes: 10, reasonMin: 10 } as const;

/** What a step answered. `none`, `expired` and `voided` all mean no request waits any more. */
export type OwnershipTransferStatus =
  | "started"
  | "approved"
  | "send"
  | "wait"
  | "no_more"
  | "confirmed"
  | "wrong"
  | "no_code"
  | "completed"
  | "cancelled"
  | "not_ready"
  | "not_eligible"
  | "none"
  | "expired"
  | "voided";

export type OwnershipTransferResult = {
  status: OwnershipTransferStatus;
  /** The step the request waits for now (or, for `not_ready`, the one still owed). */
  step?: OwnershipTransferStep;
  /** Codes left to ask for (`send`), or tries left (`wrong`). */
  left?: number;
  /** Seconds until another code may be asked for (`wait`). */
  seconds?: number;
  by?: "account" | "owner" | "new_owner";
  next_owner_id?: string;
  expires_at?: string;
  owner_id?: string;
};

const ORDER: OwnershipTransferStep[] = ["owner", "code", "new_owner"];

export const OWNERSHIP_TRANSFER_STEPS: readonly { step: OwnershipTransferStep; title: string }[] = [
  { step: "owner", title: "The owner approves" },
  { step: "code", title: "The organization confirms a code" },
  { step: "new_owner", title: "The new owner accepts" },
];

/** Where one step stands when the request waits for `waiting`. A request without a step (an older database) waits for the first. */
export function ownershipStepState(waiting: OwnershipTransferStep | null | undefined, step: OwnershipTransferStep): "done" | "now" | "later" {
  const at = ORDER.indexOf(waiting ?? "owner");
  const i = ORDER.indexOf(step);
  return i < at ? "done" : i === at ? "now" : "later";
}

/** What the organization account reads before it asks. */
export const OWNERSHIP_TRANSFER_INTRO = `Changing the owner takes three confirmations, in this order: your owner approves from their own ${APP_NAME} account with their password, you confirm a code we email to your organization's sign-in address, and the new owner accepts. Nothing changes until all three are done. One request at a time, one an hour, and a request ends by itself after ${OWNERSHIP_TRANSFER_LIMITS.hours} hours.`;

/** What an owner reads before they ask from their own account. */
export const OWNERSHIP_TRANSFER_OWNER_INTRO = `Hand this organization to another verified student or staff member. Asking with your password is your approval; the organization then confirms a code emailed to its sign-in address, and the new owner accepts. You are its owner until they do.`;

/** Why the owner cannot approve, as the organization account reads it. */
export function ownerUnableLine(cause: OwnerUnableCause): string {
  if (cause === "deleted") return `Your owner's ${APP_NAME} account is gone.`;
  if (cause === "deactivated") return `Your owner's ${APP_NAME} account is deactivated.`;
  return "Your owner is no longer a verified student or staff member.";
}

/** The same, as staff read it beside a request. */
export function ownerUnableLabel(cause: OwnerUnableCause): string {
  if (cause === "deleted") return "the owner's account is deleted";
  if (cause === "deactivated") return "the owner's account is deactivated";
  return "the owner is no longer verified";
}

/** What the organization account reads under each step of its request. `owner` and `newOwner` are "@username"s. */
export function ownershipStepNote(
  step: OwnershipTransferStep,
  request: { step?: OwnershipTransferStep | null; owner_unable?: OwnerUnableCause | null; approved_as?: "owner" | "staff" | null },
  people: { owner: string | null; newOwner: string },
): string {
  const state = ownershipStepState(request.step, step);
  if (step === "owner") {
    if (state === "done") return request.approved_as === "staff" ? `${APP_NAME} staff approved in your owner's place.` : `${people.owner ?? "Your owner"} approved.`;
    if (request.owner_unable) return `${ownerUnableLine(request.owner_unable)} ${APP_NAME} staff can approve in their place: write to ${APP_NAME} support and say why the owner is changing.`;
    return `Waiting for ${people.owner ?? "your owner"} to approve from their own ${APP_NAME} account, with their password.`;
  }
  if (step === "code") {
    if (state === "done") return "Confirmed.";
    if (state === "now") return "We email a code to your organization's sign-in address. Enter it here.";
    return "After the approval, we email a code to your organization's sign-in address.";
  }
  return state === "now" ? `Waiting for ${people.newOwner} to accept from their own ${APP_NAME} account.` : `${people.newOwner} accepts last.`;
}

/** What one of a request's two people reads on the organization's page, and what they can do there right now. */
export type OwnershipRequestCard = { title: string; body: string; action: "approve" | "accept" | null; canCancel: boolean };

/** For the owner in place. `newOwner` is an "@username". */
export function ownershipCardForOwner(name: string, request: { step?: OwnershipTransferStep | null; can_act?: boolean }, newOwner: string): OwnershipRequestCard {
  const title = `${name} asks to make ${newOwner} its owner`;
  const able = request.can_act !== false;
  const step = request.step ?? "owner";
  if (step === "owner") {
    if (!able) return { title, body: `Your account cannot approve this right now, so ${APP_NAME} staff decide in your place. Write to ${APP_NAME} support if this is wrong.`, action: null, canCancel: false };
    return {
      title,
      body: `Nothing changes unless you approve. Approve only if they now run this organization: once it confirms a code and they accept, their name replaces yours on its profile and events, and you are no longer among its people. Enter your password to approve.`,
      action: "approve",
      canCancel: true,
    };
  }
  return {
    title,
    body:
      step === "code"
        ? `Approved. The organization now confirms a code sent to its email address, and ${newOwner} accepts after that. You are its owner until then.`
        : `Approved, and the organization confirmed its code. It changes hands when ${newOwner} accepts. You are its owner until then.`,
    action: null,
    canCancel: able,
  };
}

/** For the person asked to become the owner. */
export function ownershipCardForNewOwner(name: string, request: { step?: OwnershipTransferStep | null; can_act?: boolean }): OwnershipRequestCard {
  const title = `${name} asks you to become its owner`;
  const step = request.step ?? "owner";
  if (step === "owner") return { title, body: "Nothing to do yet. Its owner approves first, then the organization confirms a code. We tell you when it is your turn.", action: null, canCancel: true };
  if (step === "code") return { title, body: "Its owner's side approved. The organization confirms a code next. We tell you when it is your turn.", action: null, canCancel: true };
  if (request.can_act === false) {
    return { title, body: "Only a verified student or staff account in good standing can own an organization, so you cannot accept right now.", action: null, canCancel: true };
  }
  return {
    title,
    body: `Its owner's side approved and the organization confirmed its code. Accept only if you now run this organization on ${APP_NAME}: your name replaces the owner's on its profile and events, and you answer for its account.`,
    action: "accept",
    canCancel: true,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A step's answer in words. `ok` is false when what was asked did not happen. */
export function ownershipTransferMessage(result: OwnershipTransferResult): { ok: boolean; text: string } {
  switch (result.status) {
    case "started":
      return { ok: true, text: result.step === "code" ? "Asked, and approved by you. The organization now confirms a code sent to its email address." : "Asked. Your owner approves first." };
    case "approved":
      return { ok: true, text: "Approved. The organization now confirms a code sent to its email address." };
    case "send":
      return { ok: true, text: `We emailed a code to your organization's sign-in address. ${(result.left ?? 0) > 0 ? `You can ask for ${plural(result.left ?? 0, "more code", "more codes")}.` : "That was the last one for this request."}` };
    case "wait":
      return { ok: false, text: `Wait ${plural(result.seconds ?? 60, "second", "seconds")} before asking for another code.` };
    case "no_more":
      return { ok: false, text: "No more codes for this request. Cancel it and ask again." };
    case "confirmed":
      return { ok: true, text: "Code confirmed. The new owner accepts next." };
    case "wrong":
      return { ok: false, text: `That code is not right. ${plural(result.left ?? 0, "try", "tries")} left before the request ends.` };
    case "no_code":
      return { ok: false, text: "That code has run out, or none was sent for this request. Send a new code." };
    case "completed":
      return { ok: true, text: "Done. The organization has its new owner. Its account is closed until you give it a new password and approve it on this page." };
    case "cancelled":
      return { ok: true, text: "The request was cancelled. Nothing changed." };
    case "not_ready":
      return { ok: false, text: result.step === "owner" ? "The owner has not approved yet." : "The organization has not confirmed its code yet." };
    case "not_eligible":
      return { ok: false, text: "Only a verified student or staff account in good standing can own an organization. The request has ended, and nothing changed." };
    case "expired":
      return { ok: false, text: `The request ran out after ${OWNERSHIP_TRANSFER_LIMITS.hours} hours. Nothing changed.` };
    case "voided":
      return { ok: false, text: "The request has ended. Nothing changed." };
    default:
      return { ok: false, text: "No change of owner is waiting any more." };
  }
}

/** "Ends in 47 hours", for a request's own line. */
export function ownershipEndsIn(expiresAt: string | null | undefined, nowMs: number): string | null {
  const at = expiresAt ? Date.parse(expiresAt) : NaN;
  if (Number.isNaN(at)) return null;
  const minutes = Math.floor((at - nowMs) / 60000);
  if (minutes < 0) return "This request has run out.";
  if (minutes < 1) return "Ends in less than a minute.";
  if (minutes < 60) return `Ends in ${plural(minutes, "minute", "minutes")}.`;
  return `Ends in ${plural(Math.floor(minutes / 60), "hour", "hours")}.`;
}

/** A refusal that asks for the password again (the database's hint): the screen shows the field, not an error. */
export function isPasswordNeededAgain(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { hint?: unknown }).hint === "reauthenticate";
}

/** What staff read beside a request, and whether they may approve it: only for an owner who cannot, at the first step. */
export function ownershipStaffLine(o: {
  next_owner_username?: string | null;
  handover_step?: OwnershipTransferStep | null;
  handover_started_as?: "account" | "owner" | null;
  handover_approved_as?: "owner" | "staff" | null;
  handover_owner_unable?: OwnerUnableCause | null;
}): { text: string; mayApprove: boolean } | null {
  if (!o.next_owner_username) return null;
  const to = `Change of owner to @${o.next_owner_username}`;
  const step = o.handover_step ?? "owner";
  if (step === "owner") {
    return o.handover_owner_unable
      ? { text: `${to}: waits for approval, and ${ownerUnableLabel(o.handover_owner_unable)}. Staff may approve in the owner's place, with the reason.`, mayApprove: true }
      : { text: `${to}: waits for the owner to approve with their password. The owner can approve, so staff do not.`, mayApprove: false };
  }
  const approved = o.handover_approved_as === "staff" ? "approved by staff in the owner's place" : "approved by the owner";
  return { text: `${to}: ${approved}; waits for ${step === "code" ? "the organization to confirm its code" : "the new owner to accept"}.`, mayApprove: false };
}

/*
 * The organization's account after its owner changed (migration 89). The change closes the account: it is signed out
 * everywhere and its password no longer opens it. It opens again with a password its owner approved, from the owner's
 * own account, with a code the account shows; from then on every new password needs that approval, and only a
 * session that typed the approved password is the account. So the person who held the account before, a session left
 * signed in, and a link sent to the organization's mailbox open nothing by themselves.
 */

/** Where the session of an organization account stands. Absent for an organization that never changed its owner. */
export type OrganizationAccountAccess = {
  /** This session is closed: it reads and changes nothing of the organization's. */
  shut: boolean;
  /** No password approved since the owner changed; the password is not the approved one; or it is, and this session did not type it since. */
  why: "owner_changed" | "password_changed" | "sign_in";
  has_password: boolean;
  since: string;
};

/** What asking for the code answered. */
export type OrganizationAccountCodeResult = { status: "code" | "no_password" | "sign_in" | "wait" | "open"; code?: string; minutes?: number; seconds?: number };

/** What the owner's approval answered. */
export type OrganizationAccountApproveResult = { status: "approved" | "wrong" | "no_code" | "open"; left?: number };

/** An organization whose account waits for its owner, as the owner's own account reads it. */
export type OrganizationAccountToOpen = { id: string; name: string; since: string; why: "owner_changed" | "password_changed"; has_password: boolean; code_waiting: boolean };

/** The limits the database holds for it, for the words that mention them. */
export const ORGANIZATION_ACCOUNT_CODE = { digits: 8, minutes: 10, tries: 5 } as const;

/** What a closed session of the account reads, and what it can do: nothing, type the password for a code, or type it to get in. */
export type OrganizationAccountClosedCopy = { title: string; body: string; steps: string[]; action: "code" | "open" | null; button: string | null };

export function organizationAccountClosed(access: Pick<OrganizationAccountAccess, "why" | "has_password">): OrganizationAccountClosedCopy {
  if (access.why === "sign_in") {
    return {
      title: "Enter this account's password",
      body: "Your owner approved this account's password. Enter it once more to open the account here.",
      steps: [],
      action: "open",
      button: "Open the account",
    };
  }
  const changed = access.why === "password_changed";
  const title = changed ? "This account is closed: its password changed" : "This account is closed: its owner changed";
  const lead = changed
    ? "Since this organization changed its owner, a new password opens the account only after the owner approves it."
    : "When an organization changes its owner, its account is signed out everywhere and the password it had stops working.";
  const approve = `Your owner enters the code on the organization's page, in their own ${APP_NAME} account, with their own password.`;
  if (!access.has_password) {
    return {
      title,
      body: `${lead} Nothing was lost: the profile, posts, followers and events are as they were.`,
      steps: ["Log out, choose Forgot password at log in, and set a new password with this account's sign-in address.", "Log in here with it: this page then shows a code.", approve],
      action: null,
      button: null,
    };
  }
  return {
    title,
    body: `${lead} Nothing was lost: the profile, posts, followers and events are as they were.`,
    steps: ["Enter this account's new password below: this page then shows a code.", approve, "Log in here once more with that password."],
    action: "code",
    button: "Show the code",
  };
}

/** "1234 5678": the code as the account shows it, easy to read across to another screen. */
export function formatAccountCode(code: string): string {
  const digits = code.replace(/\D/g, "");
  return digits.length === 8 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
}

/** Asking for the code, in words. `ok` is false when no code is shown. */
export function organizationAccountCodeMessage(result: OrganizationAccountCodeResult): { ok: boolean; text: string } {
  switch (result.status) {
    case "code":
      return { ok: true, text: `Give this code to your owner. It is good for ${plural(result.minutes ?? ORGANIZATION_ACCOUNT_CODE.minutes, "minute", "minutes")}, and approves this password alone.` };
    case "open":
      return { ok: true, text: "The account is open." };
    case "sign_in":
      return { ok: false, text: "Your owner approved this password. Log in again with it to open the account." };
    case "wait":
      return { ok: false, text: `Wait ${plural(result.seconds ?? 20, "second", "seconds")} before asking for another code.` };
    default:
      return { ok: false, text: "This account has no new password yet. Log out, choose Forgot password at log in, and set one." };
  }
}

/** What the owner reads on the organization's page while its account waits for them. */
export function organizationAccountToOpenCard(account: Pick<OrganizationAccountToOpen, "name" | "why">): { title: string; body: string; steps: string[] } {
  return {
    title: `${account.name}'s account is closed`,
    body:
      account.why === "password_changed"
        ? "Its password changed, and a new password opens the account only after you approve it here. If you did not change it, do nothing: the account stays closed, and nothing of the organization's is lost."
        : "It closed when you became the owner: it was signed out everywhere, and the password it had no longer works. It opens with a new password that you approve here. If someone else can still read the organization's mailbox, change that mailbox's password first.",
    steps: [
      "Set a new password for the account: Forgot password at log in, with the organization's sign-in address.",
      "Log in to the account with it. It shows a code.",
      "Enter the code here with your own password, then log in to the account once more.",
    ],
  };
}

/** The owner's approval, in words. Approve only a password you set yourself: the code is what ties the two together. */
export function organizationAccountApproveMessage(result: OrganizationAccountApproveResult): { ok: boolean; text: string } {
  switch (result.status) {
    case "approved":
      return { ok: true, text: "Approved. Log in to the organization's account with that password: it is open." };
    case "wrong":
      return { ok: false, text: `That code is not right. ${plural(result.left ?? 0, "try", "tries")} left before the code ends.` };
    case "open":
      return { ok: true, text: "The account is already open." };
    default:
      return { ok: false, text: "No code is waiting: it ran out, or the account's password changed since. Show a new code in the organization's account." };
  }
}
