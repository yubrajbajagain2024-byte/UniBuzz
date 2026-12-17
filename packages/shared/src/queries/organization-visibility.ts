import { applyOrganizationVisibility, contentAvailability, organizationVisibilityOf, type AvailabilityStore, type OrganizationVisibility } from "../content-availability";
import type { Client } from "../types/models";
import { refusedJoin } from "./presence";

/** The private Realtime topic the database announces on when an organization account closes or opens (migration 82). */
export const ORGANIZATION_VISIBILITY_TOPIC = "organizations:visibility";
/** The one event on it. */
export const ORGANIZATION_VISIBILITY_EVENT = "visibility";

type Channel = ReturnType<Client["channel"]>;

/** After the server ends the channel: a few tries, further and further apart, then none until the app starts again. */
const REJOIN_DELAYS_MS = [2000, 10000, 30000, 60000];

/**
 * The channels stopped watchers are still leaving. A watcher starting meanwhile waits for them: the client hands back
 * the existing channel for a topic, and a channel being left never joins again.
 */
let leaving: Promise<void> = Promise.resolve();

/**
 * Hear the database say that an organization account closed or opened again, and keep the record of what is off the
 * screens (`contentAvailability`) in step: one message per closing, pushed over the socket the app already has, and
 * no request to the database, then or on a timer. Call it once per signed-in session, after the client has its
 * session (the channel is private); it returns the stop.
 *
 * It is quiet where it is not wanted: an account the database's rule keeps off the topic (staff, a business, a closed
 * organization) or a database without migration 82 is refused once and does not ask again, and a channel the server
 * ends is joined again a few times only. A dropped connection is realtime-js's own to mend. What is announced while
 * the app is away is not replayed: the screens that missed it are caught by the refused write (`isContentUnavailable()`)
 * and by their next query, which row-level security answers.
 */
export function watchOrganizationVisibility(
  supabase: Client,
  me: string,
  opts: { store?: AvailabilityStore; onChange?: (change: OrganizationVisibility, did: "hidden" | "shown" | "ignored") => void } = {},
): () => void {
  const store = opts.store ?? contentAvailability;
  let stopped = false;
  let channel: Channel | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let rejoins = 0;

  const leave = (c: Channel) => {
    const left = supabase.removeChannel(c).then(
      () => {},
      () => {},
    );
    leaving = Promise.all([leaving, left]).then(() => {});
  };

  const join = () => {
    if (stopped || channel) return;
    const c = supabase.channel(ORGANIZATION_VISIBILITY_TOPIC, { config: { private: true } });
    channel = c;
    c.on("broadcast", { event: ORGANIZATION_VISIBILITY_EVENT }, (message: { payload?: unknown }) => {
      if (c !== channel) return;
      const change = organizationVisibilityOf(message.payload);
      if (!change) return;
      const did = applyOrganizationVisibility(store, me, change);
      opts.onChange?.(change, did);
    }).subscribe((state, err) => {
      if (c !== channel) return;
      if (state === "SUBSCRIBED") {
        rejoins = 0;
        return;
      }
      if (state === "CHANNEL_ERROR" && refusedJoin(err)) {
        // Refused by the rule, or the topic has no rule yet: realtime-js would ask again and again. Leave it.
        channel = null;
        leave(c);
        return;
      }
      if (state === "CLOSED") {
        // The server ended the channel (an expired token, say) and nothing joins it again by itself.
        channel = null;
        leave(c);
        if (rejoins >= REJOIN_DELAYS_MS.length || timer) return;
        timer = setTimeout(() => {
          timer = null;
          void leaving.then(join);
        }, REJOIN_DELAYS_MS[rejoins++]);
      }
      // CHANNEL_ERROR for a dropped connection, or TIMED_OUT: realtime-js joins again by itself.
    });
  };

  void leaving.then(join);

  return () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
    const c = channel;
    channel = null;
    if (c) leave(c);
  };
}
