import { STORAGE_BUCKET } from "./constants";
import type { Client } from "./types/models";

/*
 * Uploaded photos are private (migration 80; docs/decisions.md). The uploads bucket is not public, so the address every
 * row keeps (https://<project>.supabase.co/storage/v1/object/public/uploads/<path>) opens nothing by itself: it only
 * names the file. A photo is shown through a link Storage signs for an hour, and Storage signs one only for a signed-in
 * person the database lets read the file (its uploader, someone who can see a post, story, listing, event, profile or
 * chat that shows it, or staff with their second factor).
 *
 * - The website and the staff app point <img> at their own /api/uploads/<path> (uploadSrc()): that route checks the
 *   session, signs the file as the visitor and redirects to the signed link, which the browser keeps for under an hour.
 * - The app signs what it shows in batches (createUploadSigner()) and shows each photo with its path as the cache key,
 *   so a fresh link for the same file is not downloaded again.
 *
 * Anything that is not an upload's address (a Mux poster, a Google avatar, a picked file on the device, a chat file's
 * signed link) passes through unchanged.
 */

/** How long a signed link to an upload lasts, in seconds. */
export const UPLOAD_LINK_SECONDS = 60 * 60;

/** Where the website and the staff app serve an uploaded photo from, signed for the visitor. */
export const UPLOAD_ROUTE = "/api/uploads/";

/** The marker of an upload's stored address; migration 80's SQL (upload_visible()) reads the same form. */
const MARKER = `/storage/v1/object/public/${STORAGE_BUCKET}/`;

/**
 * The path in the uploads bucket that a stored address names ("posts/<uid>/1700000000-ab12.jpg"), or null for any other
 * address. The query and fragment are dropped; a path that could climb out of the bucket ("..", a leading "/") is not
 * one.
 */
export function uploadPathOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const index = url.indexOf(MARKER);
  if (index === -1) return null;
  const raw = url.slice(index + MARKER.length).split(/[?#]/)[0];
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    path = raw;
  }
  if (!path || path.length > 1024 || path.startsWith("/") || path.split("/").some((part) => part === "" || part === "." || part === "..")) return null;
  return path;
}

/** Is this the stored address of an uploaded photo (which only a signed link opens)? */
export function isUploadUrl(url: string | null | undefined): boolean {
  return uploadPathOf(url) !== null;
}

/**
 * What a web page's <img> or next/image should load: the site's own /api/uploads/<path> for an upload, which signs it for
 * whoever is signed in, and any other address unchanged.
 */
export function uploadSrc(url: string): string;
export function uploadSrc(url: string | null | undefined): string | null | undefined;
export function uploadSrc(url: string | null | undefined): string | null | undefined {
  const path = uploadPathOf(url);
  return path === null ? url : `${UPLOAD_ROUTE}${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** The upload path a request to /api/uploads/<path> asks for, from the route's segments; null when it is not one. */
export function uploadPathFromRoute(segments: readonly string[] | undefined): string | null {
  if (!segments || segments.length < 2) return null;
  const path = segments.join("/");
  return uploadPathOf(`${MARKER}${path}`) === path ? path : null;
}

/** Sign one upload as the client's user: the signed link, or null when they may not read it (or it does not exist). */
export async function signUpload(supabase: Client, path: string, seconds = UPLOAD_LINK_SECONDS): Promise<string | null> {
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, seconds);
  return error || !data?.signedUrl ? null : data.signedUrl;
}

export type UploadSigner = {
  /**
   * The signed link already at hand for an address: a string while it has more than a few minutes left, null when the
   * file was refused lately, undefined when it has to be asked for (sign()). Other addresses come back unchanged.
   */
  peek(url: string): string | null | undefined;
  /** The signed link for an address (any other address unchanged), or null when it cannot be shown. */
  sign(url: string): Promise<string | null>;
  /** sign() for many at once. */
  signAll(urls: readonly string[]): Promise<(string | null)[]>;
  /** Forget every link (on signing out: they were signed for that person). */
  clear(): void;
};

/** Sign again this long before a link runs out, so nothing starts loading on a dying link. */
const RENEW_BEFORE_MS = 5 * 60 * 1000;
/** A file refused (deleted, or no longer shown to this person) is asked about again after this long. */
const REFUSED_FOR_MS = 2 * 60 * 1000;
/** Storage signs at most this many paths in one request. */
const BATCH = 100;

/**
 * Signed links for uploads as the client's user, for the app. Everything asked for in the same moment (one screen's
 * photos) goes out as one request per hundred paths; a link is handed out again until five minutes before it runs out.
 * `wait` schedules the batch (setTimeout by default); `now` is the clock (tests replace both).
 */
export function createUploadSigner(
  supabase: Client,
  options: { seconds?: number; now?: () => number; wait?: (run: () => void) => void } = {},
): UploadSigner {
  const seconds = options.seconds ?? UPLOAD_LINK_SECONDS;
  const now = options.now ?? (() => Date.now());
  const wait = options.wait ?? ((run: () => void) => void setTimeout(run, 0));
  const known = new Map<string, { url: string | null; renewAt: number }>();
  /** Paths asked for and not answered yet: sign() hands out the same promise for them. */
  const asked = new Map<string, Promise<string | null>>();
  /** Paths waiting for the next batch, with whoever waits for each. */
  let queued = new Map<string, { promises: Promise<string | null>[]; resolvers: ((url: string | null) => void)[] }>();
  let scheduled = false;
  // Bumped by clear(): an answer to a request sent before it is handed to whoever asked, never kept or handed out again.
  let generation = 0;

  const cached = (path: string): string | null | undefined => {
    const hit = known.get(path);
    if (!hit) return undefined;
    if (hit.renewAt <= now()) {
      known.delete(path);
      return undefined;
    }
    return hit.url;
  };

  async function flush(): Promise<void> {
    scheduled = false;
    const batch = queued;
    queued = new Map();
    const mine = generation;
    const paths = [...batch.keys()];
    for (let i = 0; i < paths.length; i += BATCH) {
      const chunk = paths.slice(i, i + BATCH);
      const signed = new Map<string, string>();
      let failed = false;
      try {
        const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrls(chunk, seconds);
        if (error) failed = true;
        for (const item of data ?? []) if (item.path && item.signedUrl && !item.error) signed.set(item.path, item.signedUrl);
      } catch {
        failed = true;
      }
      const at = now();
      for (const path of chunk) {
        const url = signed.get(path) ?? null;
        const waiting = batch.get(path);
        // A request that failed as a whole (offline) is not remembered: the next screen asks again.
        if (mine === generation && !failed) known.set(path, { url, renewAt: at + (url ? seconds * 1000 - RENEW_BEFORE_MS : REFUSED_FOR_MS) });
        const pending = asked.get(path);
        if (pending && waiting?.promises.includes(pending)) asked.delete(path);
        for (const resolve of waiting?.resolvers ?? []) resolve(url);
      }
    }
  }

  function sign(url: string): Promise<string | null> {
    const path = uploadPathOf(url);
    if (path === null) return Promise.resolve(url);
    const hit = cached(path);
    if (hit !== undefined) return Promise.resolve(hit);
    const pending = asked.get(path);
    if (pending) return pending;
    const entry = queued.get(path) ?? { promises: [], resolvers: [] };
    const promise = new Promise<string | null>((resolve) => entry.resolvers.push(resolve));
    entry.promises.push(promise);
    queued.set(path, entry);
    asked.set(path, promise);
    if (!scheduled) {
      scheduled = true;
      wait(() => void flush());
    }
    return promise;
  }

  return {
    peek(url) {
      const path = uploadPathOf(url);
      return path === null ? url : cached(path);
    },
    sign,
    signAll: (urls) => Promise.all(urls.map(sign)),
    clear() {
      generation++;
      known.clear();
      asked.clear();
    },
  };
}
