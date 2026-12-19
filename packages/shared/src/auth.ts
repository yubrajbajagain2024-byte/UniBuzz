/*
 * Signing in and password recovery, beyond the screens: what a recovery link brings when it lands (its tokens, or why
 * it failed), the words the apps say for Supabase Auth's answers, and the texts both apps share. Tested offline
 * (tests/auth.test.mjs).
 *
 * How recovery works here: "Forgot password?" on the website or in the app asks Supabase for a recovery email. Its link
 * goes through Supabase, which checks the token and sends the browser on to the website's /reset-password page with a
 * short-lived session in the URL fragment (`#access_token=…&refresh_token=…&type=recovery`), or with an error there
 * when the link has expired or was used already. The page reads the fragment (recoveryFromUrl), enters the session and
 * lets the person choose a new password. Both apps ask for that kind of link (the "implicit" flow) on purpose: the
 * other kind (PKCE) is bound to the browser that asked, so a student who asked on a laptop could not open the email
 * on their phone. The app's own reset-password screen reads the same URL shape, for a link that opens the app.
 */

/** The address a recovery link lands on, on the website. */
export const RESET_PASSWORD_PATH = "/reset-password";
export function resetPasswordUrl(siteUrl: string): string {
  return `${siteUrl.replace(/\/$/, "")}${RESET_PASSWORD_PATH}`;
}

/** The website's help page: how to join, sign in and get help. Open to everyone, like the legal pages. */
export const SUPPORT_PATH = "/support";

/**
 * UniBuzz is for signed-in students only (migration 79; docs/decisions.md): these are the only website pages anyone may
 * open signed out. Every other page sends a signed-out visitor to /login (apps/web/src/proxy.ts), and the app shows
 * only its own sign-in screens until someone signs in. The business portal decides for itself (its login, sign-up and
 * invitation pages).
 */
export const SIGNED_OUT_PAGES = ["/login", "/signup", "/forgot-password", RESET_PASSWORD_PATH, "/privacy", "/terms", "/guidelines", SUPPORT_PATH] as const;

/**
 * Addresses that are not pages and answer signed out by their own rules: Supabase's links back (/auth/callback), the
 * API (each route checks the caller itself: a session, Mux's signature or the cron secret), and files other sites and
 * phones read (app links in /.well-known, the sitemap, robots.txt, the web manifest).
 */
const SIGNED_OUT_PREFIXES = ["/auth/", "/api/", "/.well-known/"];
const SIGNED_OUT_FILES = ["/sitemap.xml", "/robots.txt", "/manifest.webmanifest"];

/** May a signed-out visitor open this path on the website (outside the business portal)? */
export function isSignedOutPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (SIGNED_OUT_PREFIXES.some((p) => path.startsWith(p) || `${path}/` === p)) return true;
  if (SIGNED_OUT_FILES.includes(path)) return true;
  return (SIGNED_OUT_PAGES as readonly string[]).some((p) => path === p || path.startsWith(`${p}/`));
}

/** App screens a link never needs to be remembered for: the sign-in screens and the ones open signed out. */
const APP_SIGNED_OUT_SCREENS = new Set(["/", "/login", "/signup", "/forgot-password", RESET_PASSWORD_PATH, "/dev-login"]);

/**
 * The app path of a link that opened the app, so one that arrived signed out can be opened after logging in (the app's
 * lib/link-target.ts): `exp://host:port/--/posts/1` (Expo Go), `apartmentbook://posts/1` (the app's own scheme),
 * `https://<site>/posts/1` (a universal link) or `/posts/1` all give `/posts/1`, the query kept and a fragment dropped.
 * Null for a link that is not one of the app's signed-in screens (the sign-in screens, the project's bare address).
 */
export function appPathOfLink(href: string): string | null {
  let rest = href.trim().split("#")[0];
  const expo = rest.indexOf("/--/");
  if (expo >= 0) rest = rest.slice(expo + 3);
  else {
    const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(rest);
    if (scheme) {
      const afterScheme = rest.slice(scheme[0].length);
      if (/^https?$/i.test(scheme[1])) {
        const slash = afterScheme.indexOf("/");
        rest = slash >= 0 ? afterScheme.slice(slash) : "/";
      } else if (/^exps?$/i.test(scheme[1])) {
        rest = "/"; // Expo Go's address with no app path: the project itself.
      } else {
        rest = `/${afterScheme}`; // A custom scheme's first segment is the first part of the path.
      }
    }
  }
  if (!rest.startsWith("/")) rest = `/${rest}`;
  rest = rest.replace(/\/{2,}/g, "/");
  const route = rest.split("?")[0];
  const bare = route.length > 1 ? route.replace(/\/+$/, "") : route;
  if (APP_SIGNED_OUT_SCREENS.has(bare) || bare.startsWith("/(auth)") || bare.startsWith("/expo-development-client")) return null;
  return rest;
}

/** A new password: at least 8 characters (the sign-up rule), at most 72 (bcrypt's limit). */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

/** Said after a reset is asked for, whether or not an account exists: the email never gives that away. */
export const RESET_REQUESTED = "If there's an account for that email, we've sent it a link to choose a new password. Check your inbox, and the spam folder.";
/** A link is good for an hour and for one use (Supabase's "email OTP expiry"). */
export const RESET_LINK_EXPIRED = "This link has expired or was already used. Request a new one and open it within an hour.";
export const PASSWORD_CHANGED = "Your password is changed.";

/** What a wrong or stale code from an email is answered with. */
export const CODE_REFUSED = "That code is wrong or has expired. Check it, or ask for a new one.";
/** What a password typed again is refused with (confirmPasswordAgain): nothing changed, and the session in place stays. */
export const PASSWORD_AGAIN_REFUSED = "That password is not right. Nothing changed.";
/** What the database says while an organization's change of owner waits and its sign-in address is asked to change (migration 89). */
export const ORGANIZATION_EMAIL_HELD = "Your organization's email address cannot change while a change of owner is waiting. Finish or cancel that first.";
/** Migration 82's rule on auth.users: an organization registered with a university address keeps one. */
export const ORGANIZATION_EMAIL_REFUSED = "Your organization is registered with a university address, so the new one must be at your own university's domain too.";

/**
 * Supabase Auth's answers in the person's words. Never says whether an account exists: "Invalid login credentials" is
 * what Supabase answers for a wrong password and for an unknown email alike, and the words here keep it that way.
 */
export function authErrorMessage(message: string): string {
  if (/invalid login credentials/i.test(message)) return "That email and password don't match. Check them, or reset your password.";
  if (/email not confirmed/i.test(message)) return "Confirm your email first: open the link we sent when you signed up, then log in.";
  if (/rate limit|too many requests|security purposes/i.test(message)) return "Too many tries in a row. Wait a few minutes, then try again.";
  // A suspension from CampConnect Admin sets auth.users.banned_until (its migration 15, live), and Supabase Auth refuses
  // the sign-in with "User is banned": say what it means instead of echoing that.
  if (/banned/i.test(message)) return "This account is suspended. Check the notice in your profile or contact support.";
  if (/different from the old password/i.test(message)) return "Choose a password you haven't used before.";
  if (/already been registered|already registered|email.*exists/i.test(message)) return "That address already has a UniBuzz account.";
  if (/token has expired or is invalid|otp.*(expired|invalid)/i.test(message)) return CODE_REFUSED;
  if (/university email can only change/i.test(message)) return ORGANIZATION_EMAIL_REFUSED;
  if (/change of owner is waiting/i.test(message)) return ORGANIZATION_EMAIL_HELD;
  if (/auth session missing|session.*(expired|missing)|not authenticated|invalid.*token/i.test(message)) return RESET_LINK_EXPIRED;
  return message;
}

/**
 * What a recovery link brought the page or the app to: a session to enter (the tokens Supabase put in the URL), an
 * expired or used link, another error Supabase named, or nothing about recovery at all (the page was opened by hand).
 */
export type RecoveryLanding = { kind: "session"; accessToken: string; refreshToken: string; type: string } | { kind: "expired" } | { kind: "error"; message: string } | { kind: "none" };

/** The URL's query and fragment together, the fragment winning (Supabase writes the tokens and the errors there). */
function paramsOf(url: string): URLSearchParams {
  const hashAt = url.indexOf("#");
  const fragment = hashAt >= 0 ? url.slice(hashAt + 1) : "";
  const head = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = head.indexOf("?");
  const merged = new URLSearchParams(queryAt >= 0 ? head.slice(queryAt + 1) : "");
  for (const [key, value] of new URLSearchParams(fragment)) merged.set(key, value);
  return merged;
}

export function recoveryFromUrl(url: string | null | undefined): RecoveryLanding {
  if (!url) return { kind: "none" };
  const p = paramsOf(url);
  const code = p.get("error_code");
  const error = p.get("error");
  const description = p.get("error_description") ?? "";
  if (code || error || description) {
    // Supabase sends `error=access_denied&error_code=otp_expired` for a link past its hour or used already.
    if (code === "otp_expired" || error === "access_denied" || /expired|invalid/i.test(description)) return { kind: "expired" };
    return { kind: "error", message: description || "That link didn't work. Request a new one." };
  }
  const accessToken = p.get("access_token");
  const refreshToken = p.get("refresh_token");
  if (accessToken && refreshToken) return { kind: "session", accessToken, refreshToken, type: p.get("type") ?? "recovery" };
  return { kind: "none" };
}
