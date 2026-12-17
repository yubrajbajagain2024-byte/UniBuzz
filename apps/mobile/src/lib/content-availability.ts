import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  contentAvailability,
  hideRefused,
  isClosedAccountRefusal,
  isContentUnavailable,
  isUnavailable,
  refusedNotice,
  watchOrganizationVisibility,
  withoutUnavailable,
  type AvailabilitySnapshot,
  type ContentRef,
  type UnavailableKind,
} from "@apartment-book/shared";
import { alertWithHaptic } from "./haptics";
import { supabase } from "./supabase";

/**
 * What is off the screens (packages/shared/src/content-availability.ts): the accounts that closed while the app was
 * open, and the single posts a refused write found gone. A screen that draws other people's content reads it here and
 * leaves those out; nothing is asked of the database for it.
 */
export function useAvailability(): AvailabilitySnapshot {
  return useSyncExternalStore(contentAvailability.subscribe, contentAvailability.getSnapshot, contentAvailability.getSnapshot);
}

/** How a row that is an account (a person in a list) is looked up. */
export const accountAvailability = (account: { id: string }) => ({ authorId: account.id });

/** Whether one post, comment, Story or account is off the screens. */
export function useIsUnavailable(authorId: string | null | undefined, ref?: ContentRef | null): boolean {
  const snapshot = useAvailability();
  return isUnavailable(snapshot, { authorId, ref });
}

/** A list without what is gone: the same array while nothing of it is, so a list that memoizes on it does not redraw. */
export function useAvailable<T>(items: readonly T[], describe: (item: T) => { authorId?: string | null; ref?: ContentRef | null }): T[] {
  const snapshot = useAvailability();
  // `describe` is a property reader that never changes what it reads; leaving it out keeps callers from memoizing it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => withoutUnavailable(items, snapshot, describe) as T[], [items, snapshot]);
}

/**
 * While signed in: hear the database say that an organization account closed or opened again, once, as it happens
 * (one private Realtime channel on the socket the app already has; no polling). Mounted by the session provider.
 * Signing out, or another account signing in, forgets what was hidden: it was the last account's to know.
 */
export function useOrganizationVisibilityWatch(userId: string | null): void {
  useEffect(() => {
    if (!userId) return;
    const stop = watchOrganizationVisibility(supabase, userId);
    return () => {
      stop();
      contentAvailability.reset();
    };
  }, [userId]);
}

/** The last notice said for each thing, so two writes refused together (a double tap) say it once. */
const said = new Map<string, number>();
const SAY_AGAIN_AFTER_MS = 4000;

/**
 * A write the database refused. When it refused because what the write was aimed at is no longer there for this
 * person (a closed organization's post, comment, Story or account), say so in the shared words and take it off every
 * screen, and answer true: the caller then shows no error of its own. Anything else is the caller's to report.
 *
 * It leaves the screens once the notice is acknowledged, not before: a screen that closes when its content goes (a
 * Story's viewer on its last page) would take the notice down with it, and nobody would be told why the Story shut.
 */
export function noteRefusedWrite(e: unknown, gone: { kind: UnavailableKind; ref?: ContentRef | null; authorId?: string | null }): boolean {
  if (!isContentUnavailable(e)) return false;
  const closed = isClosedAccountRefusal(e);
  // Safe to run twice (the button, then Android's dismissal): the record ignores what it already holds.
  const hide = () => hideRefused(contentAvailability, gone, closed);
  const key = gone.ref ? `${gone.ref.type}:${gone.ref.id}` : `account:${gone.authorId ?? ""}`;
  const now = Date.now();
  if (now - (said.get(key) ?? 0) > SAY_AGAIN_AFTER_MS) {
    said.set(key, now);
    const notice = refusedNotice(gone.kind);
    alertWithHaptic("warning", notice.title, notice.body, [{ text: "OK", onPress: hide }], { cancelable: true, onDismiss: hide });
  } else {
    // The notice for this very thing is on the screen already (a double tap): its button does the rest.
    hide();
  }
  return true;
}
