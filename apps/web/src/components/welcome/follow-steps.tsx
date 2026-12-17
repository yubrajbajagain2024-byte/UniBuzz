import { BadgeCheck } from "lucide-react";
import { followReason, NO_FOLLOW_STATS, organizationKindLabel, organizationReason, type AcademicRole, type FollowSuggestion, type OrganizationSuggestion } from "@apartment-book/shared";
import { FollowButton } from "@/components/common/follow-button";
import { OrganizationFollowButton } from "@/components/events/organization-follow-button";
import { Avatar } from "@/components/ui/avatar";
import { LinkButton } from "@/components/ui/button";
import { FinishButton, StepFooter } from "./welcome-shell";

/**
 * After sign-up: people on the person's campus, the closest matches first (the database ranks them: class year, major,
 * courses, high school, hometown), each with the reason in words. The reason names only what the viewer may already
 * see of the other person; someone ranked by a hometown they keep for suggestions only reads "At <the university>".
 * The reason wraps instead of being cut short: it is what the row is for. Names are not links here: the profile pages
 * open once the flow is finished.
 */
export function PeopleStep({ people, universityName }: { people: FollowSuggestion[]; universityName: string | null }) {
  return (
    <div className="flex flex-col">
      {people.length > 0 ? (
        <ul className="-mx-2 divide-y divide-gray-100" data-testid="welcome-people">
          {people.map((person) => (
            <li key={person.id} className="flex items-center gap-3 px-2 py-3" data-testid="welcome-person">
              <Avatar name={person.fullName} src={person.avatarUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-900">{person.fullName}</p>
                <p className="break-words text-xs text-gray-600" data-testid="welcome-reason">
                  {followReason(person, universityName)}
                </p>
              </div>
              <FollowButton userId={person.id} initial={NO_FOLLOW_STATS} signedIn size="sm" />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-600">Nobody to suggest yet: you&apos;re among the first on your campus. You can search for people any time.</p>
      )}
      <StepFooter step="people" skip={false}>
        <LinkButton href="/welcome/organizations" data-testid="welcome-continue">
          Continue
        </LinkButton>
      </StepFooter>
    </div>
  );
}

/**
 * Last: the campus's organizations, those matching the person's major first (departments before clubs), then their
 * class year, hometown and high school, then the rest. The reason is about the viewer's own details, so it is always
 * theirs to see.
 */
export function OrganizationsStep({
  organizations,
  me,
  universityName,
  onboarded,
}: {
  organizations: OrganizationSuggestion[];
  me: { program: string | null; graduationYear: number | null; academicRole: AcademicRole };
  universityName: string | null;
  onboarded: boolean;
}) {
  return (
    <div className="flex flex-col">
      {organizations.length > 0 ? (
        <ul className="-mx-2 divide-y divide-gray-100" data-testid="welcome-organizations">
          {organizations.map((o) => (
            <li key={o.id} className="flex items-center gap-3 px-2 py-3" data-testid="welcome-organization">
              <Avatar name={o.name} src={o.avatarUrl} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 text-sm font-semibold text-gray-900">
                  <span className="truncate">{o.name}</span>
                  {o.verified ? <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" aria-label="Verified" /> : null}
                </p>
                <p className="break-words text-xs text-gray-600" data-testid="welcome-reason">
                  {organizationKindLabel(o.kind)} · {organizationReason(o, me, universityName)}
                </p>
              </div>
              <OrganizationFollowButton organizationId={o.id} following={false} signedIn />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-600">No organizations on your campus yet. They show under Events as they join.</p>
      )}
      <StepFooter step="organizations" skip={false}>
        <FinishButton onboarded={onboarded} />
      </StepFooter>
    </div>
  );
}
