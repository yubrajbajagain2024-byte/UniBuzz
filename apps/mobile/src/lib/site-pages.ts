import * as WebBrowser from "expo-web-browser";
import { SITE_URL } from "./supabase";

/**
 * A page of the website (Help & Support, the guidelines, the privacy policy, the terms) in the in-app browser. These
 * pages are open signed out too (SIGNED_OUT_PAGES in packages/shared/src/auth.ts), so the sign-in screens link to them.
 */
export function openSitePage(path: string) {
  void WebBrowser.openBrowserAsync(`${SITE_URL}${path}`, { dismissButtonStyle: "close" }).catch(() => {});
}
