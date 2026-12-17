"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";

/** Put away, the prompt stays away this long, then asks once more while something is still empty. */
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
const EVENT = "unibuzz:finish-profile";

function keyFor(userId: string): string {
  return `unibuzz:finish-profile:${userId}`;
}

/** Whether this browser put the prompt away recently. Storage that cannot be read counts as "not put away". */
function snoozed(userId: string): boolean {
  try {
    const until = Number(window.localStorage.getItem(keyFor(userId)) ?? 0);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Home's "Finish your profile" prompt for someone who skipped a step of the sign-up flow: what is still empty and a
 * link to the first such step. The server decides whether there is anything to ask (onboarding_state()); this only
 * remembers, on this browser, that the person put it away. Nothing is drawn on the server, so a put-away prompt never
 * flashes.
 */
export function FinishProfilePrompt({ userId, title, body, href }: { userId: string; title: string; body: string; href: string }) {
  const hidden = useSyncExternalStore(
    subscribe,
    () => snoozed(userId),
    () => true,
  );
  if (hidden) return null;

  function putAway() {
    try {
      window.localStorage.setItem(keyFor(userId), String(Date.now() + SNOOZE_MS));
    } catch {
      // Private browsing: the prompt comes back on the next visit.
    }
    window.dispatchEvent(new Event(EVENT));
  }

  return (
    <aside className="mx-auto flex w-full max-w-[500px] items-start gap-3 rounded-xl border border-brand-100 bg-brand-50 px-3 py-2.5" aria-label={title} data-testid="finish-profile">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-gray-900">{title}</p>
        <p className="mt-0.5 text-sm text-gray-700">{body}</p>
        <Link href={href} className="mt-1.5 inline-block text-sm font-semibold text-brand-700 hover:underline" data-testid="finish-profile-open">
          Continue
        </Link>
      </div>
      <button type="button" onClick={putAway} aria-label="Not now" title="Not now" className="-mr-1 rounded-full p-1 text-gray-500 hover:bg-white hover:text-gray-900" data-testid="finish-profile-dismiss">
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
