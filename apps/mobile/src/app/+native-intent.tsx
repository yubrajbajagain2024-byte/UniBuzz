import { rememberLinkTarget } from "@/lib/link-target";

/**
 * Every link that opens the app passes through here first (Expo Router's native intent), on a cold start and while it
 * runs. The link itself is left as it is; it is only remembered, so that someone who is signed out, and so lands on Log
 * in (app/_layout.tsx), is taken to the linked screen once they log in (lib/link-target.ts). Never throws: a link must
 * always open.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    rememberLinkTarget(path);
  } catch {
    // Remembering is a convenience: the link opens either way.
  }
  return path;
}
