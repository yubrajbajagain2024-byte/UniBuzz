import Link from "next/link";
import { APP_NAME, APP_TAGLINE, SUPPORT_PATH } from "@apartment-book/shared";
import { BrandMark } from "@/components/brand-mark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
      <div className="mb-8 flex flex-col items-center gap-2 text-center">
        <Link href="/" className="flex items-center gap-2 text-2xl font-bold text-brand-600">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 bg-aurora text-white">
            <BrandMark id="auth" className="h-7 w-7" />
          </span>
          {APP_NAME}
        </Link>
        <p className="max-w-sm text-sm text-gray-600">{APP_TAGLINE}</p>
      </div>
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-gray-200 sm:p-8">{children}</div>
      {/* The pages anyone may open signed out besides these (SIGNED_OUT_PAGES in packages/shared/src/auth.ts). */}
      <nav aria-label={`About ${APP_NAME}`} className="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-gray-600">
        <Link href={SUPPORT_PATH} className="hover:text-gray-900 hover:underline">
          Help & Support
        </Link>
        <Link href="/guidelines" className="hover:text-gray-900 hover:underline">
          Community Guidelines
        </Link>
        <Link href="/privacy" className="hover:text-gray-900 hover:underline">
          Privacy
        </Link>
        <Link href="/terms" className="hover:text-gray-900 hover:underline">
          Terms
        </Link>
      </nav>
    </main>
  );
}
