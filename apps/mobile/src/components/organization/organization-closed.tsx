import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { organizationSubmitted } from "@apartment-book/shared";
import { Button, ErrorBanner, Loading } from "@/components/ui";
import { useOrganizationAccount } from "@/lib/organization-account";
import { useSession } from "@/lib/session";
import { space } from "@/lib/theme";
import { useColors } from "@/lib/theme-provider";
import { OrganizationPendingScreen } from "./organization-pending";
import { OrganizationSignUpFlow } from "./signup/flow";

/**
 * What an organization account sees in place of the tabs while it is closed (migration 82): the rest of its sign-up,
 * a step a screen, until it is submitted; after that the screen that waits for its owner and for staff. The two never
 * share a screen, and the editing forms are a third, pushed from the waiting screen (app/organization.tsx). While the
 * account's state is being read, or could not be, it shows that and Log out, so no student screen shows first.
 */
export function OrganizationClosedGate() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { signOut } = useSession();
  const { state, loaded, error, refresh } = useOrganizationAccount();

  if (!state) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.xl }}>
        <View style={{ padding: space.lg, gap: space.lg }}>
          {loaded && error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : <Loading />}
          <Button title="Log out" variant="secondary" onPress={() => void signOut()} />
        </View>
      </View>
    );
  }
  if (organizationSubmitted(state)) return <OrganizationPendingScreen state={state} error={error} refresh={refresh} />;
  return <OrganizationSignUpFlow state={state} refresh={refresh} />;
}
