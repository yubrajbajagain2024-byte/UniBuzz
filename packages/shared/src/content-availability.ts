/**
 * Content that stopped being available while a screen held it. An organization account that staff hide or unverify, or
 * whose owner goes, takes its posts, Reels, Stories and comments with it (migration 82): the database keeps them out of
 * the next query and refuses a like, comment, save, vote, follow, report or chat card aimed at them. Neither reaches a
 * feed already on a screen, so the apps keep this small record of what is gone and draw around it:
 *
 *   - the database announces a closing once, as it happens (`watchOrganizationVisibility()` in queries/), and the
 *     account's content leaves every open screen without one request;
 *   - a write the database refuses for this reason carries a hint (`isContentUnavailable()`), so the screen that sent
 *     it says so in words (`UNAVAILABLE_NOTICES`) and takes that one post off, for the screens the announcement missed.
 *
 * It is a convenience for open screens, never the protection: row-level security decides what anyone reads or writes.
 */

/** The hint on the database's refusal of a write aimed at content its writer may no longer read (migration 82). */
export const CONTENT_UNAVAILABLE_HINT = "content_unavailable";

/** What went: the words differ, the rule is one. */
export type UnavailableKind = "post" | "comment" | "story" | "account";

/**
 * What a screen says where something used to be: that it is gone, and why as far as anyone outside is told. A post that
 * staff removed, one its author deleted and one whose account closed all read the same.
 */
export const UNAVAILABLE_NOTICES: Record<UnavailableKind, { title: string; body: string }> = {
  post: { title: "This post is no longer available", body: "It was removed, or the account that posted it is closed." },
  comment: { title: "This comment is no longer available", body: "It was removed, or the account that wrote it is closed." },
  story: { title: "This story is no longer available", body: "It was removed, or the account that shared it is closed." },
  account: { title: "This account is no longer available", body: "It was closed or removed." },
};

/** Said after the reason when a tap was refused, so nobody wonders whether their like or comment went through. */
export const UNAVAILABLE_NOTHING_SENT = "Nothing was sent.";

/** The notice for a like, comment, save, vote, follow, report or share the database refused because its target is gone. */
export function refusedNotice(kind: UnavailableKind): { title: string; body: string } {
  const n = UNAVAILABLE_NOTICES[kind];
  return { title: n.title, body: `${n.body} ${UNAVAILABLE_NOTHING_SENT}` };
}

/** The same in one sentence, for a place with room for one (a line under a form, a bar at the foot of a page). */
export function unavailableSentence(kind: UnavailableKind): string {
  const n = refusedNotice(kind);
  return `${n.title}. ${n.body}`;
}

const TS_NOT_FOUND = /^(ts|buzz):not_found:/;

/**
 * Whether an error is the database saying that what the write was aimed at is no longer there for this person: the
 * hint of migration 82's write rule, or Trust & Safety's own code for a report of something its reporter cannot read.
 * Never guessed from the sentence or the error code, which other rules share (a suspended account's refused like has
 * the same code and must not be told its post went).
 */
export function isContentUnavailable(e: unknown): boolean {
  if (isClosedAccountRefusal(e)) return true;
  if (typeof e !== "object" || e === null) return false;
  const { message } = e as { message?: unknown };
  return typeof message === "string" && TS_NOT_FOUND.test(message);
}

/**
 * Whether the refusal says more than "this one thing is gone": the write rule's hint is given for a closed
 * organization's content alone, so everything that account posted is gone with it. Trust & Safety's "not found" says
 * it of one post, comment or profile, whose author may be anyone and may be reading as usual.
 */
export function isClosedAccountRefusal(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { hint?: unknown }).hint === CONTENT_UNAVAILABLE_HINT;
}

/** The notice for a refused write, from what it was aimed at: a like's or a report's target type, or a follow. */
export function unavailableKindOf(target: string | null | undefined): UnavailableKind {
  if (target === "comment") return "comment";
  if (target === "story" || target === "story_reply") return "story";
  if (target === "user" || target === "profile" || target === "account") return "account";
  return "post";
}

/** A post (a Reel is one), a comment or a Story, by the id its screens hold. */
export type ContentRef = { type: "post" | "comment" | "story"; id: string };

/** What is gone, as one value that changes only when something goes or comes back (so a screen can follow it). */
export type AvailabilitySnapshot = {
  /** Accounts whose content is off every screen. */
  authors: ReadonlySet<string>;
  /** Single posts, comments and Stories, as `type:id`. */
  content: ReadonlySet<string>;
};

export type AvailabilityStore = {
  getSnapshot(): AvailabilitySnapshot;
  subscribe(listener: () => void): () => void;
  /** Everything an account posted leaves the screens. */
  hideAuthor(id: string): void;
  /** The account is open again: what a screen still holds of it shows, and the next query brings the rest. */
  showAuthor(id: string): void;
  /** One post, comment or Story a write found gone. */
  hideContent(ref: ContentRef): void;
  /** A new session: nothing is known to be gone. */
  reset(): void;
};

const NOTHING: AvailabilitySnapshot = { authors: new Set(), content: new Set() };

/** `type:id`, the key of one post, comment or Story in a snapshot. */
export function contentKey(ref: ContentRef): string {
  return `${ref.type}:${ref.id}`;
}

export function createAvailabilityStore(): AvailabilityStore {
  let snapshot = NOTHING;
  const listeners = new Set<() => void>();
  const publish = (next: AvailabilitySnapshot) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hideAuthor(id) {
      if (!id || snapshot.authors.has(id)) return;
      publish({ authors: new Set(snapshot.authors).add(id), content: snapshot.content });
    },
    showAuthor(id) {
      if (!snapshot.authors.has(id)) return;
      const authors = new Set(snapshot.authors);
      authors.delete(id);
      publish({ authors, content: snapshot.content });
    },
    hideContent(ref) {
      const key = contentKey(ref);
      if (!ref.id || snapshot.content.has(key)) return;
      publish({ authors: snapshot.authors, content: new Set(snapshot.content).add(key) });
    },
    reset() {
      if (snapshot !== NOTHING) publish(NOTHING);
    },
  };
}

/** The one record each app keeps for the signed-in session. */
export const contentAvailability: AvailabilityStore = createAvailabilityStore();

/** Whether something is off the screens: its author's account closed, or a write found it gone. */
export function isUnavailable(snapshot: AvailabilitySnapshot, item: { authorId?: string | null; ref?: ContentRef | null }): boolean {
  if (item.authorId && snapshot.authors.has(item.authorId)) return true;
  return Boolean(item.ref && snapshot.content.has(contentKey(item.ref)));
}

/** A list without what is gone; the same array when nothing is, so a screen that memoizes on it does not redraw. */
export function withoutUnavailable<T>(items: readonly T[], snapshot: AvailabilitySnapshot, describe: (item: T) => { authorId?: string | null; ref?: ContentRef | null }): readonly T[] {
  if (snapshot.authors.size === 0 && snapshot.content.size === 0) return items;
  const kept = items.filter((item) => !isUnavailable(snapshot, describe(item)));
  return kept.length === items.length ? items : kept;
}

/** The database's announcement that an organization account closed or opened again (migration 82). */
export type OrganizationVisibility = { accountId: string; ownerId: string | null; open: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The announcement as the database sends it, or null for anything else that arrives on the topic. */
export function organizationVisibilityOf(payload: unknown): OrganizationVisibility | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { account_id, owner_id, open } = payload as { account_id?: unknown; owner_id?: unknown; open?: unknown };
  if (typeof account_id !== "string" || !UUID.test(account_id) || typeof open !== "boolean") return null;
  return { accountId: account_id, ownerId: typeof owner_id === "string" && UUID.test(owner_id) ? owner_id : null, open };
}

/**
 * Take an announcement into the record. The account itself and the person who answers for it still read everything it
 * posted, so their screens keep it: for them nothing changes. Says what was done.
 */
export function applyOrganizationVisibility(store: AvailabilityStore, me: string, change: OrganizationVisibility): "hidden" | "shown" | "ignored" {
  if (change.accountId === me || change.ownerId === me) return "ignored";
  if (change.open) {
    store.showAuthor(change.accountId);
    return "shown";
  }
  store.hideAuthor(change.accountId);
  return "hidden";
}

/**
 * A refused write taken into the record. When the database said the account is closed and the screen knows whose the
 * content was, the account goes, so that all of it leaves together and comes back together when the account opens
 * again. Otherwise the one post, comment or Story goes: its author is unknown here, or is not the reason.
 */
export function hideRefused(store: AvailabilityStore, gone: { ref?: ContentRef | null; authorId?: string | null }, accountClosed: boolean): void {
  if (accountClosed && gone.authorId) store.hideAuthor(gone.authorId);
  else if (gone.ref) store.hideContent(gone.ref);
}

/** How a post or Reel is looked up in the record: by its author and by its own id. */
export function postAvailability(post: { id: string; author_id?: string | null; author?: { id: string } | null }): { authorId: string | null; ref: ContentRef } {
  return { authorId: post.author?.id ?? post.author_id ?? null, ref: { type: "post", id: post.id } };
}

/** The same for a comment (its writer is `user_id`). */
export function commentAvailability(comment: { id: string; user_id?: string | null; author?: { id: string } | null }): { authorId: string | null; ref: ContentRef } {
  return { authorId: comment.user_id ?? comment.author?.id ?? null, ref: { type: "comment", id: comment.id } };
}

/** …and for a square of a profile or search grid: a post or a Reel by its author and id; a listing is never this rule's. */
export function tileAvailability(tile: { type: string; id: string; authorId?: string | null }): { authorId: string | null; ref: ContentRef | null } {
  const post = tile.type === "post" || tile.type === "reel";
  return { authorId: post ? (tile.authorId ?? null) : null, ref: post ? { type: "post", id: tile.id } : null };
}

/** …and for a Reel in a feed of them: a posted Reel is a post; a listing's video tour is never this rule's. */
export function reelAvailability(reel: { sourceType: string; sourceId: string; author: { id: string } }): { authorId: string | null; ref: ContentRef | null } {
  const post = reel.sourceType === "post";
  return { authorId: post ? reel.author.id : null, ref: post ? { type: "post", id: reel.sourceId } : null };
}
