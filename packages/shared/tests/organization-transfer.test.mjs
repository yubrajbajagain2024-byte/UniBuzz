// Unit tests for changing an organization's owner (migration 89): the order of the three confirmations as every
// screen draws it, the words for each answer, what each of the two people may do on their card, when staff may
// approve, and the queries that ask for the password again and for the emailed code.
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

const t = await import("../src/organization-transfer.ts");
const { PASSWORD_AGAIN_REFUSED, ORGANIZATION_EMAIL_HELD, authErrorMessage } = await import("../src/auth.ts");
const { confirmPasswordAgain } = await import("../src/queries/auth.ts");
const { requestOwnershipTransferCode, confirmOwnershipTransferCode, acceptOwnershipTransfer } = await import("../src/queries/events.ts");

test("the three confirmations come in one order: the owner, the code, the new owner", () => {
  assert.deepEqual(t.OWNERSHIP_TRANSFER_STEPS.map((s) => s.step), ["owner", "code", "new_owner"]);
  assert.deepEqual(["owner", "code", "new_owner"].map((s) => t.ownershipStepState("owner", s)), ["now", "later", "later"]);
  assert.deepEqual(["owner", "code", "new_owner"].map((s) => t.ownershipStepState("code", s)), ["done", "now", "later"]);
  assert.deepEqual(["owner", "code", "new_owner"].map((s) => t.ownershipStepState("new_owner", s)), ["done", "done", "now"]);
  // A request read from a database that does not say its step waits for the first one: nothing is shown as done.
  assert.deepEqual(["owner", "code", "new_owner"].map((s) => t.ownershipStepState(undefined, s)), ["now", "later", "later"]);
});

test("the account reads who each step waits for, and that staff step in only for an owner who cannot approve", () => {
  const people = { owner: "@ann", newOwner: "@bob" };
  assert.match(t.ownershipStepNote("owner", { step: "owner" }, people), /Waiting for @ann to approve .* with their password/);
  for (const cause of ["deleted", "deactivated", "unverified"]) {
    const line = t.ownershipStepNote("owner", { step: "owner", owner_unable: cause }, people);
    assert.match(line, /staff can approve in their place/);
    assert.doesNotMatch(line, /Waiting for @ann/);
  }
  assert.match(t.ownerUnableLine("deleted"), /is gone/);
  assert.match(t.ownerUnableLine("deactivated"), /deactivated/);
  assert.match(t.ownerUnableLine("unverified"), /no longer a verified/);
  assert.equal(t.ownershipStepNote("owner", { step: "code", approved_as: "owner" }, people), "@ann approved.");
  assert.match(t.ownershipStepNote("owner", { step: "code", approved_as: "staff" }, people), /staff approved in your owner's place/);
  assert.match(t.ownershipStepNote("code", { step: "owner" }, people), /After the approval/);
  assert.match(t.ownershipStepNote("code", { step: "code" }, people), /Enter it here/);
  assert.equal(t.ownershipStepNote("code", { step: "new_owner" }, people), "Confirmed.");
  assert.match(t.ownershipStepNote("new_owner", { step: "new_owner" }, people), /Waiting for @bob to accept/);
  assert.match(t.ownershipStepNote("new_owner", { step: "owner" }, people), /@bob accepts last/);
});

test("the owner's card offers Approve only at their step and only when their account can; the new owner's offers Accept only last", () => {
  const owner = (request) => t.ownershipCardForOwner("Robotics Club", request, "@bob");
  assert.deepEqual([owner({ step: "owner", can_act: true }).action, owner({ step: "owner", can_act: true }).canCancel], ["approve", true]);
  assert.match(owner({ step: "owner", can_act: true }).body, /Enter your password/);
  const unable = owner({ step: "owner", can_act: false });
  assert.deepEqual([unable.action, unable.canCancel], [null, false]);
  assert.match(unable.body, /staff decide in your place/);
  for (const step of ["code", "new_owner"]) assert.deepEqual([owner({ step, can_act: true }).action, owner({ step, can_act: true }).canCancel], [null, true]);
  assert.equal(owner({ step: "new_owner", can_act: false }).canCancel, false);

  const asked = (request) => t.ownershipCardForNewOwner("Robotics Club", request);
  for (const step of ["owner", "code"]) assert.deepEqual([asked({ step, can_act: true }).action, asked({ step, can_act: true }).canCancel], [null, true]);
  assert.equal(asked({ step: "new_owner", can_act: true }).action, "accept");
  const lapsed = asked({ step: "new_owner", can_act: false });
  assert.deepEqual([lapsed.action, lapsed.canCancel], [null, true]);
  assert.match(lapsed.body, /cannot accept right now/);
  // An older database's row, without a step: nothing to do yet, never Accept.
  assert.equal(asked({}).action, null);
});

test("every answer has its words, and only what happened reads as done", () => {
  const ok = ["started", "approved", "send", "confirmed", "completed", "cancelled"];
  const not = ["wait", "no_more", "wrong", "no_code", "not_ready", "not_eligible", "none", "expired", "voided"];
  for (const status of ok) assert.equal(t.ownershipTransferMessage({ status }).ok, true, status);
  for (const status of not) assert.equal(t.ownershipTransferMessage({ status }).ok, false, status);
  for (const status of [...ok, ...not]) assert.ok(t.ownershipTransferMessage({ status }).text.length > 10, status);
  assert.match(t.ownershipTransferMessage({ status: "wrong", left: 1 }).text, /1 try left/);
  assert.match(t.ownershipTransferMessage({ status: "wrong", left: 3 }).text, /3 tries left/);
  assert.match(t.ownershipTransferMessage({ status: "send", left: 0 }).text, /last one/);
  assert.match(t.ownershipTransferMessage({ status: "send", left: 2 }).text, /2 more codes/);
  assert.match(t.ownershipTransferMessage({ status: "wait", seconds: 42 }).text, /42 seconds/);
  assert.match(t.ownershipTransferMessage({ status: "not_ready", step: "owner" }).text, /owner has not approved/);
  assert.match(t.ownershipTransferMessage({ status: "not_ready", step: "code" }).text, /not confirmed its code/);
  assert.match(t.ownershipTransferMessage({ status: "started", step: "code" }).text, /approved by you/);
  assert.match(t.ownershipTransferMessage({ status: "expired" }).text, /48 hours/);
});

test("a request says when it ends", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  assert.equal(t.ownershipEndsIn("2026-12-25T12:00:00Z", now), "Ends in 48 hours.");
  assert.equal(t.ownershipEndsIn("2026-12-23T13:00:00Z", now), "Ends in 1 hour.");
  assert.equal(t.ownershipEndsIn("2026-12-23T12:35:10Z", now), "Ends in 35 minutes.");
  assert.equal(t.ownershipEndsIn("2026-12-23T12:00:20Z", now), "Ends in less than a minute.");
  assert.equal(t.ownershipEndsIn("2026-12-23T11:59:00Z", now), "This request has run out.");
  assert.equal(t.ownershipEndsIn(null, now), null);
  assert.equal(t.ownershipEndsIn("not a date", now), null);
});

test("staff may approve only at the first step, and only for an owner who cannot", () => {
  assert.equal(t.ownershipStaffLine({ next_owner_username: null }), null);
  const can = t.ownershipStaffLine({ next_owner_username: "bob", handover_step: "owner", handover_owner_unable: null });
  assert.equal(can.mayApprove, false);
  assert.match(can.text, /staff do not/);
  for (const cause of ["deleted", "deactivated", "unverified"]) {
    const line = t.ownershipStaffLine({ next_owner_username: "bob", handover_step: "owner", handover_owner_unable: cause });
    assert.equal(line.mayApprove, true, cause);
    assert.match(line.text, /with the reason/);
  }
  for (const step of ["code", "new_owner"]) {
    assert.equal(t.ownershipStaffLine({ next_owner_username: "bob", handover_step: step, handover_owner_unable: "deleted", handover_approved_as: "staff" }).mayApprove, false, step);
  }
  assert.match(t.ownershipStaffLine({ next_owner_username: "bob", handover_step: "code", handover_approved_as: "staff" }).text, /approved by staff in the owner's place/);
  assert.match(t.ownershipStaffLine({ next_owner_username: "bob", handover_step: "new_owner", handover_approved_as: "owner" }).text, /approved by the owner; waits for the new owner/);
});

test("a refusal that asks for the password again is told apart by its hint, never by its words", () => {
  assert.equal(t.isPasswordNeededAgain({ message: "Enter your password again to approve this.", hint: "reauthenticate" }), true);
  assert.equal(t.isPasswordNeededAgain({ message: "Enter your password again to approve this." }), false);
  assert.equal(t.isPasswordNeededAgain(new Error("reauthenticate")), false);
  assert.equal(t.isPasswordNeededAgain(null), false);
});

test("the password typed again signs in with the account's own address, and a wrong one is said plainly", async () => {
  const calls = [];
  const client = (answer, user = { email: "ann@txstate.edu" }) => ({ auth: {
    getUser: async () => ({ data: { user }, error: null }),
    signInWithPassword: async (args) => { calls.push(args); return answer; },
  } });
  await confirmPasswordAgain(client({ error: null }), "hunter2!");
  assert.deepEqual(calls[0], { email: "ann@txstate.edu", password: "hunter2!" });
  await assert.rejects(() => confirmPasswordAgain(client({ error: { message: "Invalid login credentials", code: "invalid_credentials" } }), "wrong"), { message: PASSWORD_AGAIN_REFUSED });
  await assert.rejects(() => confirmPasswordAgain(client({ error: { message: "Request rate limit reached" } }), "x"), /Too many tries/);
  const before = calls.length;
  await assert.rejects(() => confirmPasswordAgain(client({ error: null }), ""), { message: PASSWORD_AGAIN_REFUSED });
  await assert.rejects(() => confirmPasswordAgain(client({ error: null }, null), "hunter2!"), /Log in again/);
  assert.equal(calls.length, before, "a sign-in was tried with no password, or for nobody");
});

test("Auth is asked to email the code only after the database counted the request", async () => {
  const sent = [];
  const client = (answer, mail = { error: null }) => ({
    rpc: async (name, args) => { sent.push([name, args]); return { data: answer, error: null }; },
    auth: { reauthenticate: async () => { sent.push(["reauthenticate"]); return mail; } },
  });
  assert.deepEqual(await requestOwnershipTransferCode(client({ status: "send", left: 3 })), { status: "send", left: 3 });
  assert.deepEqual(sent.map((s) => s[0]), ["organization_transfer_code_request", "reauthenticate"]);
  for (const status of ["wait", "no_more", "not_ready", "none", "expired", "voided"]) {
    sent.length = 0;
    assert.equal((await requestOwnershipTransferCode(client({ status }))).status, status);
    assert.deepEqual(sent.map((s) => s[0]), ["organization_transfer_code_request"], `${status}: an email was asked for`);
  }
  await assert.rejects(() => requestOwnershipTransferCode(client({ status: "send", left: 2 }, { error: { message: "For security purposes, you can only request this after 40 seconds." } })), /Too many tries/);
  sent.length = 0;
  assert.deepEqual(await confirmOwnershipTransferCode(client({ status: "wrong", left: 4 }), " 1234 5678 "), { status: "wrong", left: 4 });
  assert.deepEqual(sent[0], ["organization_transfer_code_confirm", { p_code: "12345678" }]);
  // A database that answers nothing means no request waits.
  assert.deepEqual(await acceptOwnershipTransfer(client(null), "o1"), { status: "none" });
});

test("the database's refusal to move an organization's address during a change of owner is answered in the person's words", () => {
  assert.equal(authErrorMessage("Your organization's email address cannot change while a change of owner is waiting. Finish or cancel that first."), ORGANIZATION_EMAIL_HELD);
});
