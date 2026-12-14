import type { Ref } from "react";
import { Image as ExpoImage, type ImageProps, type ImageSource } from "expo-image";
import { uploadPathOf } from "@apartment-book/shared";
import { prefetchImages, useSignedUpload } from "@/lib/upload-links";

/*
 * expo-image's Image for every picture in the app: import this, not "expo-image" (scripts/check-image-imports.mjs, part
 * of `npm run typecheck`, fails otherwise). Uploaded photos are private (migration 80): a stored address opens nothing,
 * so an upload's address in `source` or `placeholder` is swapped for a link signed for the signed-in person
 * (lib/upload-links.ts), cached on the device under the file's path. Until it is signed (one short request for the
 * screen) nothing is drawn, as while a photo downloads; a photo they may not see is never drawn. Every other source
 * (a file on the device, a Mux poster, a chat file's signed link, a blurhash) is passed on unchanged.
 */

type AnySource = ImageProps["source"] | ImageProps["placeholder"];

/** The address of a source given as a string or as { uri }, or null. */
function uriOf(source: AnySource): string | null {
  if (typeof source === "string") return source;
  if (source && typeof source === "object" && !Array.isArray(source) && "uri" in source && typeof source.uri === "string") return source.uri;
  return null;
}

/** The source to draw: unchanged unless it is an upload, which becomes its signed link (null while signing or refused). */
function useSignedSource<S extends AnySource>(source: S): S | null {
  const uri = uriOf(source);
  const path = uploadPathOf(uri);
  const link = useSignedUpload(path === null ? null : uri);
  if (path === null) return source;
  if (!link) return null;
  const base: ImageSource = typeof source === "string" ? {} : (source as ImageSource);
  return { ...base, uri: link, cacheKey: base.cacheKey ?? path } as S;
}

function SignedImage({ source, placeholder, ref, ...props }: ImageProps & { ref?: Ref<ExpoImage> }) {
  const shown = useSignedSource(source);
  const standIn = useSignedSource(placeholder);
  return <ExpoImage ref={ref} {...props} source={shown} placeholder={standIn} />;
}

/** The app's Image: expo-image's, with uploads signed. `Image.prefetch` signs uploads too. */
export const Image = Object.assign(SignedImage, {
  prefetch: prefetchImages,
  clearMemoryCache: () => ExpoImage.clearMemoryCache(),
  clearDiskCache: () => ExpoImage.clearDiskCache(),
});
