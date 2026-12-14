import { appPathOfLink } from "@apartment-book/shared";

/**
 * Where a link wanted to go while nobody was signed in, so logging in can still take the person there.
 *
 * UniBuzz is for signed-in students only (migration 79): signed out, every screen but the sign-in ones sends the person
 * to Log in (app/_layout.tsx), which would otherwise forget the post, chat or profile the link was for. app/+native-intent
 * hands every incoming link to rememberLinkTarget(); the root layout tells this module whether someone is signed in, and
 * after a login takes the remembered screen and opens it over Home. A link that arrives while someone is signed in opens
 * as usual and is not remembered. Kept in memory only, and for an hour, so a link from long ago never opens by surprise.
 */

const KEEP_MS = 60 * 60 * 1000;

let pending: { path: string; at: number } | null = null;
/** Whether someone is signed in, as the root layout last saw it; null until the stored session has been read. */
let signedIn: boolean | null = null;

/** Called for every incoming link (app/+native-intent): remembers it unless someone is signed in already. */
export function rememberLinkTarget(href: string): void {
  if (signedIn === true) return;
  const path = appPathOfLink(href);
  if (path) pending = { path, at: Date.now() };
}

/** The root layout's view of the session, once it is known. */
export function setLinkSession(isSignedIn: boolean): void {
  signedIn = isSignedIn;
}

/** The remembered screen, if one is still fresh; forgotten once taken. */
export function takeLinkTarget(now = Date.now()): string | null {
  const target = pending && now - pending.at <= KEEP_MS ? pending.path : null;
  pending = null;
  return target;
}
