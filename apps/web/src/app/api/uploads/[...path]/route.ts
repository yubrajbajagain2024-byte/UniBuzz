import { NextResponse } from "next/server";
import { signUpload, uploadPathFromRoute, UPLOAD_LINK_SECONDS } from "@apartment-book/shared";
import { createClient } from "@/lib/supabase/server";

/*
 * An uploaded photo, for whoever is signed in and may see it (migration 80: the uploads bucket is private). The site's
 * pages load an upload from here (uploadSrc() in @apartment-book/shared, components/ui/image.tsx): the visitor's own
 * session asks Storage for a link signed for an hour, which Storage gives only when the database lets them read the
 * file, and the answer redirects there. The browser keeps the redirect for itself (private) for fifty minutes, so a
 * page of photos asks again only after that; no shared cache ever holds it. Signed out, or not allowed: no photo.
 */

/** How long the browser may reuse the redirect: ten minutes inside the link's hour. */
const KEEP_SECONDS = UPLOAD_LINK_SECONDS - 10 * 60;

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = uploadPathFromRoute((await params).path);
  if (!path) return refuse(404);
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return refuse(401);
  const link = await signUpload(supabase, path).catch(() => null);
  if (!link) return refuse(404);
  return new NextResponse(null, {
    status: 302,
    headers: { Location: link, "Cache-Control": `private, max-age=${KEEP_SECONDS}`, Vary: "Cookie", "Referrer-Policy": "no-referrer" },
  });
}

function refuse(status: 401 | 404): NextResponse {
  return new NextResponse(null, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}
