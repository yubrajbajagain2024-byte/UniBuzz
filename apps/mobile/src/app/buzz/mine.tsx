import { Stack } from "expo-router";
import { AccessNotice } from "@/components/access-notice";
import { BuzzMineScreen } from "@/components/buzz/mine-screen";
import { useAccountAccess } from "@/lib/account-access";
import { phosphor } from "@/lib/palette";

/**
 * /buzz/mine: My buzzes, the private list of your own threads and replies (linked from Settings, never from Home).
 * An account that is not a student's has none, and is told Buzz is for students.
 */
export default function BuzzMineRoute() {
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
      <BuzzMineScreen />
    </>
  );
}
