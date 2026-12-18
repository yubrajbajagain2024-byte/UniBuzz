import AsyncStorage from "@react-native-async-storage/async-storage";
import { ORGANIZATION_KIND_VALUES, type OrganizationKind } from "@apartment-book/shared";

/**
 * What an organization's sign-up typed before its account exists (the first two steps, signed out), kept on this
 * device so the sign-up can be left and picked up again: the name, the kind, the campus and the address, and whether a
 * code was sent to that address and is still owed. Never the password. Once the account exists every later step is
 * kept by the server, and this draft is cleared.
 */
export type OrganizationSignUpDraft = { name: string; kind: OrganizationKind; universityId: string | null; email: string; awaitingCode: boolean };

const KEY = "organization-signup-draft";
export const EMPTY_ORGANIZATION_DRAFT: OrganizationSignUpDraft = { name: "", kind: "club", universityId: null, email: "", awaitingCode: false };

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** The draft kept on this device, or an empty one (nothing kept, or something unreadable). */
export async function loadOrganizationDraft(): Promise<OrganizationSignUpDraft> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return EMPTY_ORGANIZATION_DRAFT;
    const d = JSON.parse(raw) as Record<string, unknown>;
    const email = text(d.email, 320);
    return {
      name: text(d.name, 80),
      kind: (ORGANIZATION_KIND_VALUES as readonly unknown[]).includes(d.kind) ? (d.kind as OrganizationKind) : "club",
      universityId: typeof d.universityId === "string" ? d.universityId : null,
      email,
      awaitingCode: d.awaitingCode === true && email !== "",
    };
  } catch {
    return EMPTY_ORGANIZATION_DRAFT;
  }
}

export async function saveOrganizationDraft(draft: OrganizationSignUpDraft): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(draft)).catch(() => {});
}

export async function clearOrganizationDraft(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
