import { NextResponse, type NextRequest } from "next/server";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

/**
 * Where a page sends a browser whose session Supabase Auth no longer knows while its token is still good for a while:
 * the session was ended on the server (an organization's account is signed out everywhere when its owner changes:
 * migration 89; an account was deleted; a log-out from every device). The proxy and the database go by the token, a
 * page goes by Auth, and a page cannot take the cookies away, so without this the two sent the browser back and
 * forth. Here the cookies can be written: Auth is asked once more, a session it does not know is forgotten in this
 * browser, and the login page follows. A session Auth does know goes back where it came from, untouched, so opening
 * this address logs nobody out.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const next = safeNextPath(searchParams.get("next"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return NextResponse.redirect(`${origin}${next}`);
  // Auth could not be asked (not: it answered no): the session is kept, and nothing is sent in a circle.
  if (error && !isAuthSessionMissingError(error) && error.status !== 401 && error.status !== 403) {
    return new NextResponse("UniBuzz could not check your session just now. Try again in a moment.", { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "10" } });
  }
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.redirect(`${origin}/login${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}`);
}
