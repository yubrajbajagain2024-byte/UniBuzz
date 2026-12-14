// Every screen of the app is for signed-in students only (migration 79), except the sign-in screens and the two open to
// both. Expo Router guards only the screens a Stack.Protected group declares: a screen file left out of the root layout
// is added unguarded, so it would open signed out from a link. This fails `npm run typecheck` when a screen file under
// src/app is neither declared in the signed-in group nor one of the screens meant to be open.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "app");
/** Open whether signed in or not: a recovery link's landing (and Change password), and the development-only sign-in. */
const OPEN = ["reset-password", "dev-login"];

const layout = fs.readFileSync(path.join(APP, "_layout.tsx"), "utf8");
const group = (guard) => {
  const start = layout.indexOf(`<Stack.Protected guard={${guard}}`);
  if (start < 0) throw new Error(`app/_layout.tsx has no <Stack.Protected guard={${guard}}> group`);
  const end = layout.indexOf("</Stack.Protected>", start);
  return [...layout.slice(start, end).matchAll(/<Stack\.Screen name="([^"]+)"/g)].map((m) => m[1]);
};
const signedIn = new Set(group("signedIn"));
const signedOut = new Set(group("!signedIn"));

/** The root stack's screens: a folder with its own _layout is one screen; any other file is its path without .tsx. */
function screens(dir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith("+") || entry.name === "_layout.tsx") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (fs.existsSync(path.join(dir, entry.name, "_layout.tsx"))) out.push(rel);
      else out.push(...screens(path.join(dir, entry.name), rel));
    } else if (/\.tsx?$/.test(entry.name)) out.push(rel.replace(/\.tsx?$/, ""));
  }
  return out;
}

const problems = [];
for (const name of screens(APP)) {
  if (OPEN.includes(name)) continue;
  if (name.startsWith("(auth)/")) {
    if (!signedOut.has(name)) problems.push(`${name}: a sign-in screen outside the signed-out group`);
    continue;
  }
  if (!signedIn.has(name)) problems.push(`${name}: not declared in the signed-in group, so it would open signed out`);
}
for (const name of signedOut) if (!name.startsWith("(auth)/")) problems.push(`${name}: in the signed-out group, which is for the sign-in screens`);

if (problems.length) {
  console.error(`app/_layout.tsx: every screen needs a signed-in student (migration 79).\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`✓ route guard: ${signedIn.size} screens need sign-in, ${signedOut.size} sign-in screens, ${OPEN.length} open to both`);
