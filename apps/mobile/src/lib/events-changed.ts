/*
 * Lets the screens that write an event (the form behind Create event and Edit event, an event's own page with its
 * Cancel, Restore and Delete) tell the Events tab's three lists, which stay mounted under them. A list read the
 * database when its page first opened and again only on a pull, so an event published a moment ago was in none of
 * them until the app was restarted (the owner found it, 2026-12-17). Hearing this, a list reads its first page again
 * at once, and is right by the time the person is back on it.
 */

const listeners = new Set<() => void>();

/** Hears every event published, saved, cancelled, restored or deleted in this app; returns the unsubscribe. */
export function onEventsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** An event was written and the database took it: the lists that are open read it again. */
export function emitEventsChanged(): void {
  for (const listener of [...listeners]) listener();
}
