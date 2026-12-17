"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { courseTermLabel, type AcademicRole, type CatalogCourse, type ProfileClass } from "@apartment-book/shared";
import { addCourseAction, removeCourseAction, searchCoursesAction } from "@/lib/actions/onboarding";
import { Button, LinkButton } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StepFooter } from "./welcome-shell";

/** How long after the last key the catalog is asked. */
const SEARCH_DELAY_MS = 220;

/**
 * Step 4: courses. The person picks a term (this one, the next, and on through the university's own calendar) and
 * then courses from their university's catalog, so the same course carries the same code on every profile and people
 * in it can be matched. Each pick is saved at once and can be taken back here; nothing typed is lost by leaving. A
 * university whose catalog is not loaded yet (`initialCourses` empty) gets a box for the course code instead.
 */
export function CoursesStep({
  role,
  terms,
  initialClasses,
  initialCourses,
}: {
  role: AcademicRole;
  /** The terms offered, this one first. */
  terms: string[];
  /** The person's classes in those terms. */
  initialClasses: ProfileClass[];
  /** The catalog's first courses; none means the university has no catalog yet. */
  initialCourses: CatalogCourse[];
}) {
  const hasCatalog = initialCourses.length > 0;
  const [term, setTerm] = useState(terms[0] ?? "");
  const [classes, setClasses] = useState(initialClasses);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(initialCourses);
  const [typedCode, setTypedCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [saving, startSave] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only the answer to the newest search is shown: an older one arriving late is dropped.
  const asked = useRef(0);

  const inTerm = classes.filter((c) => c.term === term);
  const picked = new Set(inTerm.map((c) => c.code));

  function search(next: string) {
    setQuery(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const mine = ++asked.current;
      startSearch(async () => {
        const found = await searchCoursesAction(next);
        if (mine === asked.current) setResults(found);
      });
    }, SEARCH_DELAY_MS);
  }

  function add(code: string, title: string | null) {
    setError(null);
    startSave(async () => {
      const result = await addCourseAction({ term, code, title });
      if (result.added) {
        const added = result.added;
        setClasses((list) => [...list.filter((c) => c.id !== added.id), added]);
        setTypedCode("");
      } else setError(result.error ?? "Could not add that course.");
    });
  }

  function remove(id: string) {
    setError(null);
    const before = classes;
    setClasses((list) => list.filter((c) => c.id !== id));
    startSave(async () => {
      const result = await removeCourseAction(id);
      if (result.error) {
        setClasses(before);
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <FormMessage error={error} />
      <Field label="Term" htmlFor="term">
        <Select id="term" value={term} onChange={(e) => setTerm(e.target.value)} data-testid="welcome-term">
          {terms.map((t) => (
            <option key={t} value={t}>
              {courseTermLabel(t, terms)}
            </option>
          ))}
        </Select>
      </Field>

      {inTerm.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={`Your courses for ${term}`} data-testid="welcome-picked">
          {inTerm.map((c) => (
            <li key={c.id} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 py-1 pl-3 pr-1 text-sm font-medium text-brand-800">
              <span title={c.title ?? undefined}>{c.code}</span>
              <button type="button" onClick={() => remove(c.id)} disabled={saving} aria-label={`Remove ${c.code}`} className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-brand-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {hasCatalog ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="course-search" className="text-sm font-medium text-gray-800">
            {role === "professor" ? "Find a course you teach" : "Find a course"}
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <Input id="course-search" type="search" value={query} onChange={(e) => search(e.target.value)} placeholder="CS 3358 or Data Structures" autoComplete="off" className="pl-9" data-testid="welcome-course-search" />
            {searching ? <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /> : null}
          </div>
          {results.length > 0 ? (
            <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200" data-testid="welcome-course-results">
              {results.map((course) => {
                const has = picked.has(course.code);
                return (
                  <li key={course.id} className="flex items-center gap-3 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900">{course.code}</p>
                      <p className="truncate text-xs text-gray-600">{course.title}</p>
                    </div>
                    {has ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                        <Check className="h-4 w-4" aria-hidden="true" />
                        Added
                      </span>
                    ) : (
                      <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => add(course.code, course.title)} aria-label={`Add ${course.code}`}>
                        <Plus className="h-4 w-4" />
                        Add
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed border-gray-300 px-3 py-4 text-center text-sm text-gray-600">No course in the catalog matches that. Try its code, like CS 3358.</p>
          )}
        </div>
      ) : (
        // No catalog for this university yet: the code is typed, and tidied the way every class's is.
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (typedCode.trim()) add(typedCode, null);
          }}
        >
          <Field label="Course code" htmlFor="course-code" hint="Your university's catalog isn't loaded yet, so type the code, like CS 3358.">
            <div className="flex gap-2">
              <Input id="course-code" value={typedCode} onChange={(e) => setTypedCode(e.target.value)} maxLength={16} autoComplete="off" placeholder="CS 3358" data-testid="welcome-course-code" />
              <Button type="submit" variant="secondary" loading={saving} disabled={!typedCode.trim()}>
                Add
              </Button>
            </div>
          </Field>
        </form>
      )}

      <StepFooter step="courses" skip={classes.length === 0}>
        {classes.length > 0 ? (
          <LinkButton href="/welcome/background" data-testid="welcome-continue">
            Continue
          </LinkButton>
        ) : null}
      </StepFooter>
    </div>
  );
}
