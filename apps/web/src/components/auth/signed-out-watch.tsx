"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * On every signed-in page (the (app) layout): when the session ends while the page is open (it expired and could not
 * be refreshed, or was ended on the server) the page goes to the login screen at once, instead of staying on screen
 * with nothing left that it may load. A full page load, so nothing of the last session stays in memory. Signing out
 * with the menu already lands there (signOutAction).
 */
export function SignedOutWatch() {
  useEffect(() => {
    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      const here = `${window.location.pathname}${window.location.search}`;
      window.location.replace(here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
    });
    return () => subscription.unsubscribe();
  }, []);
  return null;
}
