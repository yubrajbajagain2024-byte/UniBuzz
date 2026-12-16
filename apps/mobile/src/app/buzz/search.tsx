import { Stack } from "expo-router";
import { AccessNotice } from "@/components/access-notice";
import { BuzzSearchScreen } from "@/components/buzz/search-screen";
import { useAccountAccess } from "@/lib/account-access";
import { phosphor } from "@/lib/palette";

/**
 * /buzz/search: Search Buzz, opened from the search pill on Home's Buzz page. An account that is not a student's is
 * told Buzz is for students.
 */
export default function BuzzSearchRoute() {
  const { access } = useAccountAccess();
  if (!access.buzz) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <AccessNotice notice="buzz" />
      </>
    );
  }
  return (
    <>
      <Stack.Screen options={{ headerShown: false, contentStyle: { backgroundColor: phosphor.canvas } }} />
      <BuzzSearchScreen />
    </>
  );
}
