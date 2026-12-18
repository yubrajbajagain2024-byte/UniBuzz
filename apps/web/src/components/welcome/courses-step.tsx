"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { MessageCircle, Search } from "lucide-react";
import { CLASS_CHAT_EXPIRY_NOTICE, type AcademicRole, type CatalogCourse, type ClassPrefill } from "@apartment-book/shared";
import { searchCoursesAction } from "@/lib/actions/onboarding";
import { ProfileClasses, type ClassGroup } from "@/components/profile/profile-classes";
import { Button, LinkButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StepFooter } from "./welcome-shell";

/** How long after the last key the catalog is asked. */
const SEARCH_DELAY_MS = 220;

/**
 * Step 4: courses. The same "Add a class" form as the profile's Classes tab, the very component (the owner,
 * 2026-12-18): subject, course number and section, the room, a name, the days and times it meets and the semester,
 * then the classes added so far. The section is what puts the person in that section's group chat (the database does
 * it as the class is saved), so a student is told here, in the owner's words, that those chats end with the semester.
 * A university whose catalog is loaded (none is yet) also gets its search above the form, where a course picked fills
 * in the subject, number and name. The list comes from the page, which the form refreshes after each change.
 */
export function CoursesStep({
  role,
  groups,
  terms,
  hasCatalog,
  sees,
}: {
  role: AcademicRole;
  /** The person's classes by semester, as the Classes tab groups them. */
  groups: ClassGroup[];
  /** The semesters the form offers, the Classes tab's own: this one first, then the next and the last one. */
  terms: string[];
  /** Whether the person's university has a catalog to search. */
  hasCatalog: boolean;
  /** Who sees what the form takes (signupClassesNote). */
  sees: string;
}) {
  const professor = role === "professor";
  const count = groups.reduce((n, g) => n + g.classes.length, 0);
  return (
    <div className="flex flex-col gap-4">
      {/* The notice speaks of classmates: a professor, whose section also puts them in its chat, is told so by the step's own words. */}
      {professor ? null : (
        <p role="note" className="flex items-start gap-2.5 rounded-xl bg-brand-50 px-3.5 py-3 text-sm text-gray-800" data-testid="welcome-class-chats">
          <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
          <span>{CLASS_CHAT_EXPIRY_NOTICE}</span>
        </p>
      )}
      {/* Nothing added yet: the form is what the step is for. With classes there, it waits behind "Add class" as on the profile. */}
      <ProfileClasses isOwner compact startOpen={count === 0} groups={groups} terms={terms} finder={hasCatalog ? (professor ? ProfessorCourseFinder : StudentCourseFinder) : undefined} />
      <p className="text-xs text-gray-500" data-testid="welcome-classes-sees">
        {sees}
      </p>
      <StepFooter step="courses" skip={count === 0}>
        {count > 0 ? (
          <LinkButton href="/welcome/background" data-testid="welcome-continue">
            Continue
          </LinkButton>
        ) : null}
      </StepFooter>
    </div>
  );
}

/** The finder as the form mounts it: one per wording, so neither is made anew while the step draws. */
function StudentCourseFinder({ onPick }: { onPick: (course: ClassPrefill) => void }) {
  return <CourseFinder professor={false} onPick={onPick} />;
}
function ProfessorCourseFinder({ onPick }: { onPick: (course: ClassPrefill) => void }) {
  return <CourseFinder professor onPick={onPick} />;
}

/**
 * The university's catalog, searched by code or name, above the class form: a course picked fills in the form's
 * subject, number and name, so the same course reads the same on every profile. The section, the days and the room
 * are never the catalog's to say. Matches show once something is typed, so the form stays in sight.
 */
function CourseFinder({ professor, onPick }: { professor: boolean; onPick: (course: ClassPrefill) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogCourse[] | null>(null);
  const [searching, startSearch] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only the answer to the newest search is shown: an older one arriving late is dropped.
  const asked = useRef(0);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function search(next: string) {
    setQuery(next);
    if (timer.current) clearTimeout(timer.current);
    const mine = ++asked.current;
    if (!next.trim()) {
      setResults(null);
      return;
    }
    timer.current = setTimeout(() => {
      startSearch(async () => {
        const found = await searchCoursesAction(next);
        if (mine === asked.current) setResults(found);
      });
    }, SEARCH_DELAY_MS);
  }

  function choose(course: CatalogCourse) {
    // The search is done with: the form, filled in, is what comes next.
    asked.current += 1;
    if (timer.current) clearTimeout(timer.current);
    setQuery("");
    setResults(null);
    onPick({ code: course.code, title: course.title });
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="course-search" className="text-sm font-medium text-gray-800">
        {professor ? "Find a course you teach" : "Find a course"}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
        <Input id="course-search" type="search" value={query} onChange={(e) => search(e.target.value)} placeholder="CS 3358 or Data Structures" autoComplete="off" className="pl-9" aria-describedby="course-search-hint" data-testid="welcome-course-search" />
        {searching ? <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /> : null}
      </div>
      <p id="course-search-hint" className="text-xs text-gray-500">
        Pick one to fill in its subject, number and name, then add your section.
      </p>
      {results === null ? null : results.length > 0 ? (
        <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200" data-testid="welcome-course-results">
          {results.map((course) => (
            <li key={course.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-900">{course.code}</p>
                <p className="truncate text-xs text-gray-600">{course.title}</p>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={() => choose(course)} aria-label={`Choose ${course.code}`}>
                Choose
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-600">No course in the catalog matches that. Type its subject and number below instead.</p>
      )}
    </div>
  );
}
