"use client";

import type { ReactNode } from "react";
import { HOME_TABS, homeSectionHref, type HomeSection } from "@apartment-book/shared";
import { SectionSwipe } from "@/components/layout/section-swipe";

/**
 * On a touch screen, swiping the body of a Home section sideways moves to the neighbouring tab (see SectionSwipe).
 * A client wrapper because the Home page is a Server Component and cannot hand SectionSwipe its hrefFor function.
 */
export function HomeSwipe({ section, all, buzz = true, children }: { section: HomeSection; all?: boolean; buzz?: boolean; children: ReactNode }) {
  // An organization account, and a member who signed up as a professor, has no Buzz to swipe to.
  const sections = buzz ? HOME_TABS : HOME_TABS.filter((s) => s.value !== "buzz");
  return (
    <SectionSwipe sections={sections} section={section} hrefFor={(s) => homeSectionHref(s, { university: all ? "all" : undefined })}>
      {children}
    </SectionSwipe>
  );
}
