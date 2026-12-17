"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { ACCESS_NOTICES, contentAvailability, hideRefused, refusedNotice, type AccessNoticeKey, type ContentRef, type UnavailableKind } from "@apartment-book/shared";

/**
 * What the signed-in account may do on Orbit, for the buttons that send a like or a comment, and the one place they
 * say so. An organization registered with an address outside its university reads Orbit (the database refuses its
 * like or comment): its tap shows the notice below instead of a heart that goes out again, or an error. Students,
 * and organizations with a university address, never see it. `tell` shows a notice by its key; it stays until it is
 * closed or another page opens.
 *
 * The same bar says when a like, comment, save, vote, follow, report or share was refused because what it was aimed
 * at is gone (its account closed while the page was open): `gone` shows the shared words for it and takes the post,
 * the comment or the whole account off the pages (components/layout/content-availability.tsx), so the heart that
 * went out again is explained and the card it sat on leaves.
 */
type Gone = { ref?: ContentRef | null; authorId?: string | null };
type ViewerAccess = { orbit: boolean; tell: (notice: AccessNoticeKey) => void; gone: (kind: UnavailableKind, what?: Gone) => void };

const ViewerAccessContext = createContext<ViewerAccess>({ orbit: true, tell: () => {}, gone: () => {} });

export function useViewerAccess(): ViewerAccess {
  return useContext(ViewerAccessContext);
}

export function ViewerAccessProvider({ orbit, children }: { orbit: boolean; children: ReactNode }) {
  const [notice, setNotice] = useState<AccessNoticeKey | null>(null);
  const [unavailable, setUnavailable] = useState<UnavailableKind | null>(null);
  const tell = useCallback((key: AccessNoticeKey) => {
    setUnavailable(null);
    setNotice(key);
  }, []);
  const gone = useCallback((kind: UnavailableKind, what?: Gone) => {
    setNotice(null);
    setUnavailable(kind);
    if (what) hideRefused(contentAvailability, what, true);
  }, []);
  const value = useMemo(() => ({ orbit, tell, gone }), [orbit, tell, gone]);
  return (
    <ViewerAccessContext.Provider value={value}>
      {children}
      {notice ? (
        <div role="status" data-testid="access-notice-bar" className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-[500px] items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-lg md:bottom-6">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{ACCESS_NOTICES[notice].title}.</span> {ACCESS_NOTICES[notice].body}{" "}
            {notice === "orbit" ? (
              <Link href="/organization#email" className="font-semibold underline" onClick={() => setNotice(null)}>
                Change email
              </Link>
            ) : null}
          </p>
          <button type="button" onClick={() => setNotice(null)} aria-label="Close" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-amber-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
      {unavailable ? (
        <div role="status" data-testid="content-unavailable-bar" className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-[500px] items-start gap-3 rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 shadow-lg md:bottom-6">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{refusedNotice(unavailable).title}.</span> {refusedNotice(unavailable).body}
          </p>
          <button type="button" onClick={() => setUnavailable(null)} aria-label="Close" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-gray-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </ViewerAccessContext.Provider>
  );
}
