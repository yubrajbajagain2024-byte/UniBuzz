import { accountAccess, type AccountAccess } from "@apartment-book/shared";
import { useOrganizationAccount } from "./organization-account";
import { useSession } from "./session";

/**
 * What the signed-in account may open (packages/shared's accountAccess: Buzz, Explore, new conversations, Orbit,
 * events), for the screens that hide a button or show a notice by it. An organization's Orbit standing comes with its
 * account's state, which the tabs load: until it has arrived `known` is false and `access.orbit` is false, so a screen
 * that creates something waits instead of opening. `open` is false for an organization account that is not open yet.
 * A member who signed up as a professor has everything but Buzz (`access.buzz`, by the profile's academic_role).
 */
export function useAccountAccess(): { access: AccountAccess; known: boolean; isOrganization: boolean; open: boolean } {
  const { profile } = useSession();
  const organization = useOrganizationAccount();
  if (organization.isOrganization) {
    const state = organization.state;
    return { access: accountAccess("organization", state?.orbit), known: state !== null, isOrganization: true, open: state?.open === true };
  }
  return { access: accountAccess(profile?.role, undefined, profile?.academic_role), known: true, isOrganization: false, open: true };
}
