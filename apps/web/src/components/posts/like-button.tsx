"use client";

import { useCallback, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ThumbsUp } from "lucide-react";
import type { PostTargetType } from "@apartment-book/shared";
import { toggleLikeAction } from "@/lib/actions/engagement";
import { useViewerAccess } from "@/components/layout/viewer-access";
import { cn } from "@/lib/utils";

export type LikeController = { liked: boolean; likes: number; pending: boolean; toggle: () => void };

/**
 * Optimistic like/unlike with a live count. A like the database refuses because the post went while the page was open
 * says so in the notice bar and takes the post off the page (`authorId`: whose post it is).
 */
export function useLikeToggle(targetType: PostTargetType, targetId: string, initial: { liked: boolean; likes: number }, signedIn: boolean, authorId?: string | null): LikeController {
  const [state, setState] = useState(initial);
  // Feeds load counts for later pages after the card is already on screen, so pick up fresh numbers when they arrive.
  const incoming = `${initial.liked}:${initial.likes}`;
  const [seen, setSeen] = useState(incoming);
  if (incoming !== seen) {
    setSeen(incoming);
    setState({ liked: initial.liked, likes: initial.likes });
  }
  const [optimistic, setOptimistic] = useOptimistic(state);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  // An organization that only reads Orbit: its like is refused by the database, so the tap says why and sends
  // nothing. (Nothing liked here is an event: those are liked in the app, where an event's like passes.)
  const viewer = useViewerAccess();
  const reading = !viewer.orbit;

  const toggle = useCallback(() => {
    if (!signedIn) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (reading) {
      viewer.tell("orbit");
      return;
    }
    const next = !optimistic.liked;
    if (next && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(12);
    startTransition(async () => {
      setOptimistic({ liked: next, likes: Math.max(0, optimistic.likes + (next ? 1 : -1)) });
      const result = await toggleLikeAction(targetType, targetId, next);
      if (!result.error) setState({ liked: result.liked, likes: result.likes });
      else if (result.gone && targetType === "post") viewer.gone("post", { ref: { type: "post", id: targetId }, authorId });
    });
  }, [signedIn, optimistic, setOptimistic, targetType, targetId, router, reading, viewer, authorId]);

  return { liked: optimistic.liked, likes: optimistic.likes, pending, toggle };
}

export const actionButtonClasses =
  "inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[13px] font-semibold text-gray-800 hover:bg-gray-100 sm:px-2 sm:text-sm";

export function LikeButton({ controller, className }: { controller: LikeController; className?: string }) {
  return (
    <button
      type="button"
      onClick={controller.toggle}
      disabled={controller.pending}
      aria-pressed={controller.liked}
      aria-label={controller.liked ? "Unlike" : "Like"}
      className={cn(actionButtonClasses, controller.liked && "text-brand-600", className)}
    >
      <ThumbsUp className={cn("h-5 w-5 shrink-0", controller.liked && "fill-current")} />
      <span>{controller.liked ? "Liked" : "Like"}</span>
      {controller.likes > 0 ? <span className="tabular-nums text-gray-500">{controller.likes}</span> : null}
    </button>
  );
}
