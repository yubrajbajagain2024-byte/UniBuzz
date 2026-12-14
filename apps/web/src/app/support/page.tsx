import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@apartment-book/shared";
import { LegalPage } from "@/components/common/legal-page";

export const metadata: Metadata = {
  title: "Help & Support",
  description: `How to join ${APP_NAME}, confirm your university email, sign in and get help.`,
};

const link = "font-medium text-brand-600 hover:underline";

/**
 * /support: open to everyone, signed out too (SIGNED_OUT_PAGES in packages/shared/src/auth.ts), like the privacy
 * policy and the terms: the app stores link here, and someone who cannot sign in needs it most.
 */
export default function SupportPage() {
  return (
    <LegalPage title="Help & Support" updated="December 2026">
      <h2>Joining {APP_NAME}</h2>
      <p>
        {APP_NAME} is for university students. <Link href="/signup" className={link}>Create an account</Link> with your university email address (at Texas State University, your @txstate.edu address). Everything in {APP_NAME} is visible only to signed-in students: there is nothing to see before you log in.
      </p>
      <h2>Confirming your email</h2>
      <p>After you sign up we email a confirmation link to your university address. Open it, then <Link href="/login" className={link}>log in</Link>. You can&apos;t log in until your email is confirmed. Nothing after a few minutes? Check your spam or junk folder, and that you typed the address correctly.</p>
      <h2>Logging in and your password</h2>
      <p>
        Forgot your password? Use <Link href="/forgot-password" className={link}>Forgot password?</Link> on the login page. We email you a link that is good for an hour; it opens a page where you choose a new one. You stay logged in on your device until you log out. If your session ends, you&apos;ll be asked to log in again.
      </p>
      <h2>Staying safe</h2>
      <p>
        You can report a post, comment, profile or message, and block anyone, from the app or the website. Our <Link href="/guidelines" className={link}>Community Guidelines</Link> explain what is and isn&apos;t allowed and what happens when the rules are broken. If action is taken on your account, Settings → Account status shows why and lets you appeal.
      </p>
      <h2>Your account and your data</h2>
      <p>
        You can edit your profile, hide your active status and delete your account at any time from Settings. The <Link href="/privacy" className={link}>Privacy policy</Link> explains what we keep and who can see it, and the <Link href="/terms" className={link}>Terms of use</Link> the rules for using {APP_NAME}.
      </p>
      <h2>Contact us</h2>
      <p>Something else, or still stuck? Email the {APP_NAME} team at the address shown on the app store listing.</p>
    </LegalPage>
  );
}
