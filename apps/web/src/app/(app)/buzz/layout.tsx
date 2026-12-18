import { refuseAccountWithoutBuzz } from "@/lib/auth";

/**
 * Buzz is students' own: an organization account (the owner's brief, 2026-12-15) and a member who signed up as a
 * professor (the owner's decision, 2026-12-17) have no Buzz and are sent home, where they are told so.
 */
export default async function BuzzLayout({ children }: { children: React.ReactNode }) {
  await refuseAccountWithoutBuzz();
  return children;
}
