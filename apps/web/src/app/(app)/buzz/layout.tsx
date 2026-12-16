import { refuseOrganizationAccount } from "@/lib/auth";

/** Buzz is students' own: an organization account has no Buzz and is sent home (the owner's brief, 2026-12-15). */
export default async function BuzzLayout({ children }: { children: React.ReactNode }) {
  await refuseOrganizationAccount();
  return children;
}
