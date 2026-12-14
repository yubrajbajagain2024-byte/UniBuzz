import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/env";

/**
 * Only the pages anyone may open: UniBuzz is for signed-in students only (migration 79; docs/decisions.md), so posts,
 * profiles, listings and events are not for search engines. A crawler that follows any other link gets the login page.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = getSiteUrl();
  return [
    { url: `${base}/login`, changeFrequency: "monthly", priority: 1 },
    { url: `${base}/signup`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/support`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/guidelines`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.4 },
  ];
}
