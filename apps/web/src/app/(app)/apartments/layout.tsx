import { refuseOrganizationAccount } from "@/lib/auth";

/** Explore is for students: an organization account is sent home (lib/auth.ts says why). */
export default async function ExploreLayout({ children }: { children: React.ReactNode }) {
  await refuseOrganizationAccount();
  return children;
}
