// Unit tests for content that went while a screen held it (migration 82): which refusals mean "this is gone", the
// words said, the record of what is off the screens, the database's announcement and the watcher that hears it,
// against a stand-in Realtime client. Run: npm run test:shared
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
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

const {
  CONTENT_UNAVAILABLE_HINT, UNAVAILABLE_NOTICES, refusedNotice, unavailableSentence, isContentUnavailable, unavailableKindOf, createAvailabilityStore, contentAvailability,
  isUnavailable, withoutUnavailable, contentKey, organizationVisibilityOf, applyOrganizationVisibility, postAvailability, commentAvailability, tileAvailability, reelAvailability,
  isClosedAccountRefusal, hideRefused,
} = await import("../src/content-availability.ts");
const { watchOrganizationVisibility, ORGANIZATION_VISIBILITY_TOPIC, ORGANIZATION_VISIBILITY_EVENT } = await import("../src/queries/organization-visibility.ts");
const { shareFailureOf } = await import("../src/share.ts");
const { sendStoryReply } = await import("../src/queries/stories.ts");

const ORG = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const ME = "33333333-3333-4333-8333-333333333333";
const POST = "44444444-4444-4444-8444-444444444444";
const MIGRATION = new URL("../../../supabase/migrations/20261216000000_organization_accounts.sql", import.meta.url);

test("the database's hint is the one the apps look for, and the topic and event are the ones it sends on", () => {
  const sql = fs.readFileSync(MIGRATION, "utf8");
  assert.ok(sql.includes(`hint = '${CONTENT_UNAVAILABLE_HINT}'`), "migration 82's refusal does not carry the hint");
  assert.ok(sql.includes(`raise exception 'User not found' using hint = '${CONTENT_UNAVAILABLE_HINT}'`), "a chat with a closed account is refused without the hint");
  assert.ok(sql.includes(`'${ORGANIZATION_VISIBILITY_EVENT}', '${ORGANIZATION_VISIBILITY_TOPIC}'`), "migration 82 announces on another topic or event");
  assert.ok(sql.includes(`(select realtime.topic()) = '${ORGANIZATION_VISIBILITY_TOPIC}'`), "the listening rule names another topic");
});

test("a refusal means 'gone' by its hint or Trust & Safety's code, never by its sentence or error code", () => {
  assert.equal(isContentUnavailable({ code: "42501", message: "This post is not available.", hint: "content_unavailable" }), true);
  assert.equal(isContentUnavailable({ code: "P0001", message: "ts:not_found:That content isn't available." }), true);
  assert.equal(isContentUnavailable({ code: "P0001", message: "buzz:not_found:That content isn't available." }), true);
  // The same sentence and code from a rule that is not this one: a suspended account, a blocked author, row-level security.
  assert.equal(isContentUnavailable({ code: "42501", message: "This post is not available." }), false);
  assert.equal(isContentUnavailable({ code: "42501", message: 'new row violates row-level security policy for table "post_likes"' }), false);
  assert.equal(isContentUnavailable({ code: "P0001", message: "ts:rate_limited:Slow down." }), false);
  assert.equal(isContentUnavailable({ code: "23505", message: "duplicate key value" }), false);
  assert.equal(isContentUnavailable(new Error("Network request failed")), false);
  for (const nothing of [null, undefined, "", "content_unavailable", 42]) assert.equal(isContentUnavailable(nothing), false);
});

test("only the write rule's hint says the account is closed: then all of it goes and comes back with the account; a report's 'not found' takes the one post", () => {
  const closed = { code: "42501", message: "This post is not available.", hint: "content_unavailable" };
  const notFound = { code: "P0001", message: "ts:not_found:That content isn't available." };
  assert.equal(isClosedAccountRefusal(closed), true);
  assert.equal(isClosedAccountRefusal(notFound), false);
  assert.equal(isClosedAccountRefusal({ code: "42501", message: "This post is not available." }), false);
  for (const nothing of [null, undefined, "content_unavailable", 42]) assert.equal(isClosedAccountRefusal(nothing), false);

  const other = "55555555-5555-4555-8555-555555555555";
  const post = { type: "post", id: POST };
  // The account closed and the screen knows whose post it was: the account goes, and its other posts with it.
  let store = createAvailabilityStore();
  hideRefused(store, { ref: post, authorId: ORG }, isClosedAccountRefusal(closed));
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ORG, ref: { type: "post", id: other } }), true);
  assert.equal(store.getSnapshot().content.size, 0);
  // …so when the account opens again nothing of it stays off the screen, the post the write was aimed at included.
  assert.equal(applyOrganizationVisibility(store, ME, { accountId: ORG, ownerId: OWNER, open: true }), "shown");
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ORG, ref: post }), false);

  // A report of one post its reporter cannot read: that post alone, whoever wrote it.
  store = createAvailabilityStore();
  hideRefused(store, { ref: post, authorId: ORG }, isClosedAccountRefusal(notFound));
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ORG, ref: post }), true);
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ORG, ref: { type: "post", id: other } }), false);
  // The account closed but the screen does not know whose the comment was: the one comment.
  store = createAvailabilityStore();
  hideRefused(store, { ref: { type: "comment", id: other } }, true);
  assert.deepEqual([...store.getSnapshot().content], [`comment:${other}`]);
  assert.equal(store.getSnapshot().authors.size, 0);
  // Nothing named: nothing recorded (a profile that could not be reported).
  store = createAvailabilityStore();
  const before = store.getSnapshot();
  hideRefused(store, {}, false);
  assert.equal(store.getSnapshot(), before);
});

test("a Reel in a feed is looked up as the post it is; a listing's video tour never", () => {
  assert.deepEqual(reelAvailability({ sourceType: "post", sourceId: POST, author: { id: ORG } }), { authorId: ORG, ref: { type: "post", id: POST } });
  assert.deepEqual(reelAvailability({ sourceType: "apartment", sourceId: POST, author: { id: ORG } }), { authorId: null, ref: null });
});

test("a reply to a Story keeps the closed account's mark on its reworded refusal, and gives an expired Story's none", async () => {
  // The two calls a reply makes: the chat with the author, then the message with the Story as its card.
  const client = (error) => ({
    rpc: async () => ({ data: "66666666-6666-4666-8666-666666666666", error: null }),
    from: () => ({ insert: () => ({ select: () => ({ single: async () => ({ data: null, error }) }) }) }),
  });
  const story = { id: POST, author: { id: ORG, full_name: "Robotics", username: "robotics", avatar_url: null }, photo: null, video: null };
  const reply = (error) => sendStoryReply(client(error), { senderId: ME, story, text: "Still on?" }).then(() => null, (e) => e);

  const closed = await reply({ code: "42501", message: "This story is no longer available.", hint: "content_unavailable" });
  assert.equal(closed.message, "This story is no longer available.");
  assert.equal(isClosedAccountRefusal(closed), true);
  assert.equal(isContentUnavailable(closed), true);
  // The same sentence from the older check (the Story expired, or its audience changed): gone, but nobody's account closed.
  const expired = await reply({ code: "P0001", message: "This story is no longer available." });
  assert.equal(expired.message, "This story is no longer available.");
  assert.equal(isClosedAccountRefusal(expired), false);
  // Anything else is thrown as it came.
  const other = await reply({ code: "08006", message: "connection failure" });
  assert.equal(other.code, "08006");
  assert.equal(isContentUnavailable(other), false);

  // A first reply has no chat yet, and a closed account is in no new one: the chat is refused before the card is
  // tried. Said as the Story going, with the mark; a chat refused for any other reason is thrown as it came.
  let sent = 0;
  const noChat = (error) => ({ rpc: async () => ({ data: null, error }), from: () => ({ insert: () => { sent += 1; throw new Error("the card was tried"); } }) });
  const first = (error) => sendStoryReply(noChat(error), { senderId: ME, story, text: "Still on?" }).then(() => null, (e) => e);
  const refusedChat = await first({ code: "P0001", message: "User not found", hint: "content_unavailable" });
  assert.equal(refusedChat.message, "This story is no longer available.");
  assert.equal(isClosedAccountRefusal(refusedChat), true);
  const nobody = await first({ code: "P0001", message: "User not found" });
  assert.equal(nobody.message, "User not found");
  assert.equal(isContentUnavailable(nobody), false);
  assert.equal(sent, 0);
});

test("a card that cannot be sent because its post went is 'gone', in the share sheet's words", () => {
  const refused = { code: "42501", message: "This post is not available.", hint: "content_unavailable" };
  assert.equal(shareFailureOf(refused, { target_type: "post" }).kind, "gone");
  assert.equal(shareFailureOf({ code: "42501", message: "This story is no longer available.", hint: "content_unavailable" }, { target_type: "story" }).kind, "gone");
  assert.equal(shareFailureOf({ code: "42501", message: "This post is not available." }, { target_type: "post" }).kind, "other", "without the hint the sentence is another rule's");
});

test("every kind says it is gone and why; a refused tap is also told nothing was sent; the sentence joins them", () => {
  for (const kind of ["post", "comment", "story", "account"]) {
    const n = UNAVAILABLE_NOTICES[kind];
    assert.match(n.title, /no longer available$/);
    assert.doesNotMatch(n.body, /Nothing was sent/, "a place that only shows what went would say a tap failed");
    const refused = refusedNotice(kind);
    assert.equal(refused.title, n.title);
    assert.equal(refused.body, `${n.body} Nothing was sent.`);
    assert.equal(unavailableSentence(kind), `${n.title}. ${n.body} Nothing was sent.`);
  }
  assert.equal(unavailableKindOf("post"), "post");
  assert.equal(unavailableKindOf("comment"), "comment");
  assert.equal(unavailableKindOf("story"), "story");
  assert.equal(unavailableKindOf("story_reply"), "story");
  assert.equal(unavailableKindOf("user"), "account");
  assert.equal(unavailableKindOf(undefined), "post");
});

test("the record: an account or one post goes, the snapshot changes only when something does, and listeners hear it", () => {
  const store = createAvailabilityStore();
  let heard = 0;
  const off = store.subscribe(() => heard++);
  const empty = store.getSnapshot();
  assert.equal(isUnavailable(empty, { authorId: ORG, ref: { type: "post", id: POST } }), false);

  store.hideAuthor(ORG);
  const hidden = store.getSnapshot();
  assert.notEqual(hidden, empty);
  assert.equal(heard, 1);
  assert.equal(isUnavailable(hidden, { authorId: ORG }), true);
  assert.equal(isUnavailable(hidden, { authorId: ME }), false);
  store.hideAuthor(ORG);
  assert.equal(store.getSnapshot(), hidden, "hiding it twice made a new snapshot");
  assert.equal(heard, 1);

  store.hideContent({ type: "post", id: POST });
  assert.equal(heard, 2);
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ME, ref: { type: "post", id: POST } }), true);
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ME, ref: { type: "comment", id: POST } }), false, "a comment with a post's id went too");
  assert.equal(contentKey({ type: "story", id: "s1" }), "story:s1");

  store.showAuthor(ORG);
  assert.equal(heard, 3);
  assert.equal(isUnavailable(store.getSnapshot(), { authorId: ORG }), false);
  store.showAuthor(ORG);
  assert.equal(heard, 3, "showing an account that was not hidden told the listeners");
  // The one post a write found gone stays gone: only its own query can say otherwise.
  assert.equal(isUnavailable(store.getSnapshot(), { ref: { type: "post", id: POST } }), true);

  store.reset();
  assert.equal(heard, 4);
  assert.equal(store.getSnapshot().authors.size + store.getSnapshot().content.size, 0);
  store.reset();
  assert.equal(heard, 4);
  off();
  store.hideAuthor(ORG);
  assert.equal(heard, 4, "an unsubscribed listener heard");
  store.hideAuthor("");
  store.hideContent({ type: "post", id: "" });
  assert.equal(store.getSnapshot().authors.size, 1);
  assert.equal(store.getSnapshot().content.size, 0);
  assert.equal(typeof contentAvailability.hideAuthor, "function");
});

test("a post, a comment and a grid's square are looked up by their author and their own id; a listing never", () => {
  assert.deepEqual(postAvailability({ id: POST, author_id: ORG }), { authorId: ORG, ref: { type: "post", id: POST } });
  assert.deepEqual(postAvailability({ id: POST, author_id: "x", author: { id: ORG } }), { authorId: ORG, ref: { type: "post", id: POST } });
  assert.deepEqual(commentAvailability({ id: "c1", user_id: ORG }), { authorId: ORG, ref: { type: "comment", id: "c1" } });
  assert.deepEqual(tileAvailability({ type: "reel", id: POST, authorId: ORG }), { authorId: ORG, ref: { type: "post", id: POST } });
  assert.deepEqual(tileAvailability({ type: "post", id: POST }), { authorId: null, ref: { type: "post", id: POST } });
  assert.deepEqual(tileAvailability({ type: "apartment", id: POST, authorId: ORG }), { authorId: null, ref: null });
  const store = createAvailabilityStore();
  store.hideAuthor(ORG);
  assert.equal(isUnavailable(store.getSnapshot(), tileAvailability({ type: "reel", id: POST, authorId: ORG })), true);
  assert.equal(isUnavailable(store.getSnapshot(), tileAvailability({ type: "item", id: POST, authorId: ORG })), false);
});

test("a list loses what is gone and is the same array when nothing is", () => {
  const store = createAvailabilityStore();
  const posts = [{ id: "a", author: ORG }, { id: "b", author: ME }, { id: "c", author: ME }];
  const describe = (p) => ({ authorId: p.author, ref: { type: "post", id: p.id } });
  assert.equal(withoutUnavailable(posts, store.getSnapshot(), describe), posts);
  store.hideAuthor(OWNER);
  assert.equal(withoutUnavailable(posts, store.getSnapshot(), describe), posts, "nothing of this list went, yet it was copied");
  store.hideAuthor(ORG);
  assert.deepEqual(withoutUnavailable(posts, store.getSnapshot(), describe).map((p) => p.id), ["b", "c"]);
  store.hideContent({ type: "post", id: "c" });
  assert.deepEqual(withoutUnavailable(posts, store.getSnapshot(), describe).map((p) => p.id), ["b"]);
  store.showAuthor(ORG);
  assert.deepEqual(withoutUnavailable(posts, store.getSnapshot(), describe).map((p) => p.id), ["a", "b"]);
});

test("the announcement is read as sent, and anything else on the topic is nothing", () => {
  assert.deepEqual(organizationVisibilityOf({ account_id: ORG, owner_id: OWNER, open: false, id: "x" }), { accountId: ORG, ownerId: OWNER, open: false });
  assert.deepEqual(organizationVisibilityOf({ account_id: ORG, owner_id: null, open: true }), { accountId: ORG, ownerId: null, open: true });
  for (const bad of [null, "closed", {}, { account_id: ORG }, { account_id: "not-an-id", open: false }, { account_id: ORG, open: "false" }, { account_id: 7, open: false }]) {
    assert.equal(organizationVisibilityOf(bad), null, JSON.stringify(bad));
  }
});

test("a closing hides the account for a student; the account itself and its owner keep their screens; an opening shows it", () => {
  const store = createAvailabilityStore();
  assert.equal(applyOrganizationVisibility(store, ME, { accountId: ORG, ownerId: OWNER, open: false }), "hidden");
  assert.equal(store.getSnapshot().authors.has(ORG), true);
  assert.equal(applyOrganizationVisibility(store, ME, { accountId: ORG, ownerId: OWNER, open: true }), "shown");
  assert.equal(store.getSnapshot().authors.has(ORG), false);
  assert.equal(applyOrganizationVisibility(store, OWNER, { accountId: ORG, ownerId: OWNER, open: false }), "ignored");
  assert.equal(applyOrganizationVisibility(store, ORG, { accountId: ORG, ownerId: OWNER, open: false }), "ignored");
  assert.equal(store.getSnapshot().authors.size, 0);
});

/** A stand-in for supabase-js's Realtime: it records what was asked and lets a test answer as the server would. */
function fakeClient() {
  const made = [];
  const removed = [];
  const client = {
    channel(topic, params) {
      const c = { topic, params, handlers: [], status: null, on(type, filter, fn) { c.handlers.push({ type, filter, fn }); return c; }, subscribe(cb) { c.status = cb; return c; } };
      made.push(c);
      return c;
    },
    removeChannel(c) { removed.push(c); return Promise.resolve("ok"); },
  };
  return { client, made, removed };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
/** An error as realtime-js gives one for a join the server answered "no". */
const refused = () => Object.assign(new Error("refused"), { cause: { reason: "Unauthorized: You do not have permissions to read from this Channel topic: organizations:visibility" } });
/** …and for a socket that closed. */
const dropped = () => Object.assign(new Error("closed"), { cause: { reason: "", code: 1006 } });

test("the watcher joins one private channel, hides and shows by what it hears, and stops", async () => {
  const { client, made, removed } = fakeClient();
  const store = createAvailabilityStore();
  const heard = [];
  const stop = watchOrganizationVisibility(client, ME, { store, onChange: (change, did) => heard.push(`${did}:${change.accountId}`) });
  await tick();
  assert.equal(made.length, 1);
  assert.equal(made[0].topic, "organizations:visibility");
  assert.deepEqual(made[0].params, { config: { private: true } });
  assert.deepEqual(made[0].handlers.map((h) => `${h.type}:${h.filter.event}`), ["broadcast:visibility"]);
  made[0].status("SUBSCRIBED");

  made[0].handlers[0].fn({ type: "broadcast", event: "visibility", payload: { account_id: ORG, owner_id: OWNER, open: false, id: "m1" } });
  assert.equal(store.getSnapshot().authors.has(ORG), true);
  made[0].handlers[0].fn({ type: "broadcast", event: "visibility", payload: { nonsense: true } });
  made[0].handlers[0].fn({ type: "broadcast", event: "visibility", payload: { account_id: ORG, owner_id: OWNER, open: true } });
  assert.equal(store.getSnapshot().authors.has(ORG), false);
  assert.deepEqual(heard, [`hidden:${ORG}`, `shown:${ORG}`]);

  stop();
  stop();
  assert.equal(removed.length, 1, "the channel was not left once");
  made[0].handlers[0].fn({ type: "broadcast", event: "visibility", payload: { account_id: ORG, owner_id: OWNER, open: false } });
  assert.equal(store.getSnapshot().authors.has(ORG), false, "a stopped watcher still listens");
  await tick();
  assert.equal(made.length, 1, "a stopped watcher joined again");
});

test("a refused join is left and never asked again; a dropped connection is left to realtime-js", async () => {
  const { client, made, removed } = fakeClient();
  const stop = watchOrganizationVisibility(client, ME, { store: createAvailabilityStore() });
  await tick();
  made[0].status("CHANNEL_ERROR", dropped());
  made[0].status("TIMED_OUT");
  assert.equal(removed.length, 0, "a dropped connection made it leave");
  made[0].status("CHANNEL_ERROR", refused());
  assert.equal(removed.length, 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(made.length, 1, "it asked again after a refusal");
  stop();
  assert.equal(removed.length, 1);
});

test("a channel the server ends is joined again, a few times only; a watcher started while another leaves waits its turn", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { client, made, removed } = fakeClient();
  const stop = watchOrganizationVisibility(client, ME, { store: createAvailabilityStore() });
  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  await settle();
  assert.equal(made.length, 1);
  // The server ends it again and again without ever letting it in.
  for (let i = 0; i < 6; i++) {
    made.at(-1).status("CLOSED");
    await settle();
    t.mock.timers.tick(60000);
    await settle();
  }
  assert.equal(made.length, 5, `it joined ${made.length} times`);
  assert.equal(removed.length, 5);
  stop();
  // A join that succeeds starts the count again.
  const again = fakeClient();
  const stop2 = watchOrganizationVisibility(again.client, ME, { store: createAvailabilityStore() });
  await settle();
  for (let i = 0; i < 8; i++) {
    again.made.at(-1).status("SUBSCRIBED");
    again.made.at(-1).status("CLOSED");
    await settle();
    t.mock.timers.tick(60000);
    await settle();
  }
  assert.equal(again.made.length, 9);
  stop2();
  await settle();
  assert.equal(again.removed.length, 9);
});
