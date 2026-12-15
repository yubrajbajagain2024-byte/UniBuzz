import { useEffect, useState } from "react";
import { Image as ExpoImage } from "expo-image";
import { createUploadSigner, uploadPathOf } from "@apartment-book/shared";
import { supabase } from "@/lib/supabase";

/*
 * Signed links for uploaded photos (migration 80: the uploads bucket is private, so a stored address opens nothing by
 * itself). Every photo the app shows goes through components/image.tsx, which asks here: one request signs a screen's
 * photos, as the signed-in person, and Storage signs only what the database lets them see. A link is handed out again
 * until shortly before its hour runs out; photos are cached on the device by their path, so a fresh link for the same
 * file is not downloaded again.
 */
export const uploadLinks = createUploadSigner(supabase);

/**
 * The links belong to the person they were signed for: signing out, or another account signing in, forgets them and
 * empties the image caches, so nothing seen in one account can be shown in the next. The listener only touches local
 * state: auth calls inside it would wait on themselves.
 */
let owner: string | null = null;
supabase.auth.onAuthStateChange((event, session) => {
  const id = session?.user.id ?? null;
  if (event === "SIGNED_OUT" || (owner !== null && id !== null && id !== owner)) {
    uploadLinks.clear();
    void ExpoImage.clearMemoryCache().catch(() => false);
    void ExpoImage.clearDiskCache().catch(() => false);
  }
  if (event === "SIGNED_OUT") owner = null;
  else if (id) owner = id;
});

/**
 * What to load for an address: itself for anything but an upload; for an upload its signed link, null when it may not be
 * shown, and undefined while it is being signed (usually one short request for the whole screen).
 */
export function useSignedUpload(url: string | null | undefined): string | null | undefined {
  const [answer, setAnswer] = useState<{ url: string | null | undefined; link: string | null | undefined }>(() => ({ url, link: url ? uploadLinks.peek(url) : url }));
  const link = answer.url === url ? answer.link : url ? uploadLinks.peek(url) : url;
  useEffect(() => {
    if (!url || uploadPathOf(url) === null) return;
    const known = uploadLinks.peek(url);
    if (known !== undefined) {
      setAnswer((was) => (was.url === url && was.link === known ? was : { url, link: known }));
      return;
    }
    let live = true;
    void uploadLinks.sign(url).then((signed) => {
      if (live) setAnswer({ url, link: signed });
    });
    return () => {
      live = false;
    };
  }, [url]);
  return link;
}

/**
 * Image.prefetch for addresses that may be uploads: each upload is signed and loaded into the cache under its path (the
 * key components/image.tsx shows it by), the rest go to expo-image's prefetch. True once all are in; false as soon as
 * one fails, as Image.prefetch answers.
 */
export async function prefetchImages(urls: string | string[], cachePolicy?: "memory-disk" | "memory" | "disk"): Promise<boolean> {
  const list = Array.isArray(urls) ? urls : [urls];
  const plain = list.filter((u) => uploadPathOf(u) === null);
  const uploads = list.filter((u) => uploadPathOf(u) !== null);
  const loads: Promise<boolean>[] = [];
  if (plain.length > 0) loads.push(ExpoImage.prefetch(plain, cachePolicy));
  for (const url of uploads) {
    loads.push(
      uploadLinks.sign(url).then(async (signed) => {
        if (!signed) return false;
        const image = await ExpoImage.loadAsync({ uri: signed, cacheKey: uploadPathOf(url) ?? undefined });
        image.release();
        return true;
      }),
    );
  }
  const results = await Promise.all(loads.map((p) => p.catch(() => false)));
  return results.every(Boolean);
}
