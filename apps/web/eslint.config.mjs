import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Uploaded photos are private (migration 80): every picture goes through components/ui/image.tsx, which loads an
  // upload through the site's signing route and keeps it away from the shared optimizer cache.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/image.tsx"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "next/image", message: "Import Image from @/components/ui/image: uploads are private (migration 80)." }] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
