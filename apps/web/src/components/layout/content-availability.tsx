"use client";

import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  contentAvailability,
  isUnavailable,
  UNAVAILABLE_NOTICES,
  watchOrganizationVisibility,
  withoutUnavailable,
  type AvailabilitySnapshot,
  type ContentRef,
  type UnavailableKind,
} from "@apartment-book/shared";
import { createClient, ensureRealtimeAuth } from "@/lib/supabase/client";

/**
 * What is off the pages that are open (packages/shared/src/content-availability.ts): the organization accounts that
 * closed while a page was open, and the single posts a refused like, comment or save found gone. A feed, a post page
 * or a profile reads it here and leaves those out; nothing is asked of the database for it.
 */
export function useAvailability(): AvailabilitySnapshot {
  return useSyncExternalStore(contentAvailability.subscribe, contentAvailability.getSnapshot, contentAvailability.getSnapshot);
}

/** Whether one post, comment or account is off the pages. */
export function useIsUnavailable(authorId: string | null | undefined, ref?: ContentRef | null): boolean {
  return isUnavailable(useAvailability(), { authorId, ref });
}

/** A list without what is gone: the same array while nothing of it is. */
export function useAvailable<T>(items: readonly T[], describe: (item: T) => { authorId?: string | null; ref?: ContentRef | null }): T[] {
  const snapshot = useAvailability();
  // `describe` only reads its row; leaving it out keeps callers from memoizing it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => withoutUnavailable(items, snapshot, describe) as T[], [items, snapshot]);
}

// One listener per signed-in user for the life of the page, kept outside React so Strict Mode's double effects and
// route changes never leave and join the channel again.
let watch: { userId: string; stop: () => void } | null = null;

/**
 * While signed in: hear the database say that an organization account closed or opened again, once, as it happens
 * (one private Realtime channel on the socket the page already has; no polling, no request). Mounted by the signed-in
 * layout. Another account signing in forgets what was hidden: it was the last account's to know.
 */
export function ContentAvailabilityWatch({ userId }: { userId: string | null }) {
  useEffect(() => {
    if (watch && watch.userId === userId) return;
    watch?.stop();
    watch = null;
    contentAvailability.reset();
    if (!userId) return;
    const supabase = createClient();
    let stopped = false;
    let stop = () => {
      stopped = true;
    };
    watch = { userId, stop: () => stop() };
    // The channel is private, so the realtime socket has to carry the user's token before it joins.
    void ensureRealtimeAuth(supabase).then((authed) => {
      if (!authed || stopped) return;
      stop = watchOrganizationVisibility(supabase, userId);
    });
  }, [userId]);
  return null;
}

/** What stands where a post, a comment thread or a profile was, on its own page. */
export function UnavailableNote({ kind, className }: { kind: UnavailableKind; className?: string }) {
  const notice = UNAVAILABLE_NOTICES[kind];
  return (
    <div role="status" data-testid="content-unavailable" className={className ?? "mx-auto max-w-[500px] rounded-xl border border-gray-200 bg-white px-6 py-10 text-center"}>
      <p className="text-base font-semibold text-gray-900">{notice.title}</p>
      <p className="mt-1 text-sm text-gray-600">{notice.body}</p>
    </div>
  );
}

/**
 * A part of a page the server drew (a profile, a list of saved posts) that goes when its account closes while the page
 * is open: the children, or `fallback` (nothing, by default) once the account or the post is off the pages.
 */
export function WhileAvailable({ authorId, content, fallback = null, children }: { authorId?: string | null; content?: ContentRef | null; fallback?: ReactNode; children: ReactNode }) {
  return useIsUnavailable(authorId, content) ? fallback : children;
}
