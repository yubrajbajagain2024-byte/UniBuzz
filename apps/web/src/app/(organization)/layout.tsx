import Link from "next/link";
import { redirect } from "next/navigation";
import { APP_NAME } from "@apartment-book/shared";
import { getSignedInUserId } from "@/lib/auth";
import { signOutAction } from "@/lib/actions/auth";
import { BrandMark } from "@/components/brand-mark";
import { SignedOutWatch } from "@/components/auth/signed-out-watch";

/**
 * The organization account's own page lives outside the (app) layout: that layout sends a closed organization account
 * here, so this one must not send it back. A bare header: the brand and Log out, nothing that needs the student side.
 */
export default async function OrganizationAccountLayout({ children }: { children: React.ReactNode }) {
  if (!(await getSignedInUserId())) redirect("/login?next=%2Forganization");
  return (
    <>
      <SignedOutWatch />
      <header className="border-b border-gray-200 bg-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-3 sm:px-4">
          <Link href="/organization" className="flex items-center gap-2 text-brand-600" aria-label={APP_NAME}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 bg-aurora text-white">
              <BrandMark id="organization" className="h-7 w-7" />
            </span>
            <span className="text-xl font-bold">{APP_NAME}</span>
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100">
              Log out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-3 pb-16 pt-6 sm:px-4">{children}</main>
    </>
  );
}
