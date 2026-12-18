import type { Metadata } from "next";
import { LegalPage } from "@/components/common/legal-page";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="December 2026">
      <h2>What we collect</h2>
      <p>Your name, university email address, the profile details you choose to add (photo, program, bio, your courses, and if you wish your hometown and high school), the listings, posts, comments and messages you create, and basic device information such as a push notification token if you allow notifications.</p>
      <p>Photos and videos you upload are stored as you provide them. Location data in photos (EXIF) is not used to place your listing; a listing only has a map location when you set one.</p>
      <h2>How we use it</h2>
      <p>To run UniBuzz: show your posts to other students, deliver your messages, count views and messages on your own listings, show who is online (you can turn this off in Settings), and send notifications you have opted into.</p>
      <p>If you add a hometown or a high school, we use them to suggest people and organizations to you, and to suggest you to people who share them. We do this whether or not you show them on your profile. Kept off your profile, which is how they start, they are never shown or named to anyone, including the people you are suggested to. You can change or remove them at any time in Settings.</p>
      <p>Your courses help us suggest classmates to you, and you to them, whoever may see the Classes tab of your profile. Someone you are suggested to is told which courses you share, or how many, only if you let them see that tab: Friends, the setting it starts with, means people you follow who follow you back, and Only me means nobody.</p>
      <p>We do not sell your data and we do not show advertising.</p>
      <h2>Who can see what</h2>
      <p>Listings, roommate posts, marketplace items, comments and your public profile are visible to everyone who uses the app. Messages are visible only to the members of the conversation. Reports you file are visible only to the team.</p>
      <p>A check mark beside a name means the account&apos;s university email address was confirmed. Whether someone is a student or a professor is what they told us when they signed up: UniBuzz does not verify that anyone is a member of the faculty, and a professor&apos;s profile says &quot;Professor (self-reported)&quot;.</p>
      <h2>Where it lives</h2>
      <p>Data is stored with Supabase (database, authentication and file storage) and videos are processed and streamed by Mux. The website is hosted on Vercel.</p>
      <h2>Your choices</h2>
      <p>You can edit your profile, hide your active status, delete any post, block people and delete your account at any time from Settings. Deleting your account removes your profile, posts, comments, messages and saved items.</p>
      <h2>Contact</h2>
      <p>Questions about privacy: email the team at the address shown on the app store listing.</p>
    </LegalPage>
  );
}
