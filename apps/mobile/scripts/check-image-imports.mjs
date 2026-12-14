// Uploaded photos are private (migration 80): the app draws every picture through src/components/image.tsx, which signs
// an upload's address for the signed-in person. This fails `npm run typecheck` when a file under src imports Image from
// "expo-image" itself (types such as ImageLoadEventData are fine), since that Image would draw an upload as a blank.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
/** The wrapper and the module it uses are the only files that may draw with expo-image's own Image. */
const ALLOWED = new Set(["components/image.tsx", "lib/upload-links.ts"]);

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? files(full) : /\.(tsx?|jsx?)$/.test(e.name) ? [full] : [];
  });
}

const offenders = [];
for (const file of files(SRC)) {
  const rel = path.relative(SRC, file).split(path.sep).join("/");
  if (ALLOWED.has(rel)) continue;
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']expo-image["']/g)) {
    if (m[1]) continue;
    const names = m[2].split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type "));
    if (names.some((n) => /^Image(\s+as\s+\w+)?$/.test(n))) offenders.push(rel);
  }
  if (/require\(\s*["']expo-image["']\s*\)/.test(text) || /import\s+\*\s+as\s+\w+\s+from\s+["']expo-image["']/.test(text)) offenders.push(rel);
}

if (offenders.length > 0) {
  console.error(`✗ these files draw with expo-image's Image; import { Image } from "@/components/image" instead (uploads are private, migration 80):\n  ${[...new Set(offenders)].join("\n  ")}`);
  process.exit(1);
}
console.log(`✓ images: every file draws through components/image.tsx`);
