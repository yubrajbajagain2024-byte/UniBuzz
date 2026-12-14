import NextImage, { type ImageProps } from "next/image";
import { uploadSrc } from "@apartment-book/shared";

/**
 * next/image for every picture on the site: import this, not "next/image". An uploaded photo (private since migration
 * 80) loads from the site's /api/uploads/…, signed for whoever is signed in, and skips the optimizer: the optimizer
 * fetches a picture on its own and caches the result for everyone, which a photo only some people may see must not go
 * through (Next's own advice for images behind a sign-in). Every other picture is optimized as before.
 */
export default function Image({ src, unoptimized, ...props }: ImageProps) {
  if (typeof src === "string") {
    const local = uploadSrc(src);
    if (local !== src) return <NextImage {...props} src={local} unoptimized />;
  }
  return <NextImage {...props} src={src} unoptimized={unoptimized} />;
}
