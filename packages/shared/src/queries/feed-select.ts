/**
 * The columns every feed post is read with: the post, its author (with their university's email domain, for the
 * verified mark) and its university. Its own module, so feed.ts and follows.ts can both use it without importing each
 * other (feed.ts re-exports it).
 *
 * The author is required (`!inner`): a post whose author the reader may not read is not returned at all, so no screen
 * is handed a post with nobody on it. The database hides such a post itself (a closed organization account's, since
 * migration 82); this is the second lock, for the day a profile is hidden by a rule the posts' policies do not know.
 */
export const FEED_POST_SELECT =
  "*, author:profiles!feed_posts_author_id_fkey!inner(id, full_name, avatar_url, university:universities(email_domain)), university:universities!feed_posts_university_id_fkey(id, name)";
