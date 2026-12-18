"use client";

import { useState } from "react";
import Link from "next/link";
import { BadgeCheck, Bookmark, Heart, MessageCircle, Send } from "lucide-react";
import { compactCount, isVerifiedPoster, listingMedia, sharedPostFromFeedPost, timeAgo, type FeedMedia, type FeedPostWithAuthor, type PostCommentWithAuthor, type PostEngagement, type PostPreview, VERIFIED_MARK_LABEL } from "@apartment-book/shared";
import { canShareAudience, postAudience, postLink } from "@/lib/post-details";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { MessageButton } from "@/components/common/message-button";
import { UnavailableNote, useAvailability, useIsUnavailable } from "@/components/layout/content-availability";
import { useSaveToggle } from "@/components/common/save-button";
import { ShareDialog, useShareDialog } from "@/components/common/share-dialog";
import { PhotoCarousel } from "@/components/photos/photo-carousel";
import { CommentsSection } from "@/components/posts/comments-section";
import { useLikeToggle } from "@/components/posts/like-button";
import { PostMenu } from "@/components/posts/post-menu";
import { AudienceNote, CaptionText, CommentsOff, PostLinkChip } from "@/components/posts/post-details";

export type InstaPostProps = {
  post: FeedPostWithAuthor;
  saved: boolean;
  signedIn: boolean;
  currentUserId: string | null;
  currentUser: { id: string; name: string; avatarUrl: string | null } | null;
  engagement?: PostEngagement;
  /** Faces for "Liked by …" and the newest comment. */
  preview?: PostPreview;
  /** Small line under the name, e.g. the university. */
  subtitle?: string;
  priority?: boolean;
  /** The post's own page: whole caption and the comment thread straight away. */
  commentsOpen?: boolean;
  initialComments?: PostCommentWithAuthor[];
};

const CAPTION_LIMIT = 110;
const NO_ENGAGEMENT: PostEngagement = { likes: 0, comments: 0, likedByMe: false };
const TALLEST = 4 / 5;
const WIDEST = 1.91;

/** Instagram shows a photo in its own shape, but never taller than 4:5 or wider than 1.91:1. */
function frameAspect(media: FeedMedia[], reel: boolean): string {
  if (reel) return "9 / 16";
  const first = media[0];
  if (!first?.width || !first.height) return "4 / 5";
  const ratio = Math.min(WIDEST, Math.max(TALLEST, first.width / first.height));
  return `${Math.round(ratio * 1000)} / 1000`;
}

const icon = "flex h-9 items-center gap-1.5 rounded-lg text-gray-900 transition-transform hover:text-gray-500 active:scale-90";

/**
 * Instagram-style post: avatar and name → photo or video → heart, comment, share and bookmark → "Liked by …" → title,
 * caption and link → comments → age. Edge to edge on phones; a plain white block in the centre column on wider screens.
 * A friends-only or selected-people post has no Share (the database refuses to send it into a chat), the author of a
 * post that is not Global sees who can see it after its age, and one with comments off has no comment button or thread.
 */
export function InstaPost(props: InstaPostProps) {
  // The post's account closed while the page was open, or a like, a comment or a save here found the post gone
  // (components/layout/content-availability.tsx): in a feed the card leaves; on its own page the page says so.
  const away = useIsUnavailable(props.post.author.id, { type: "post", id: props.post.id });
  if (away) return props.commentsOpen ? <UnavailableNote kind="post" /> : null;
  return <InstaPostCard {...props} />;
}

function InstaPostCard({ post, saved, signedIn, currentUserId, currentUser, engagement: given, preview: loadedPreview, subtitle, priority, commentsOpen, initialComments }: InstaPostProps) {
  // "Liked by" and the newest comment, without an account that closed while the card was on the page.
  const availability = useAvailability();
  const preview =
    loadedPreview && availability.authors.size > 0
      ? { likers: loadedPreview.likers.filter((l) => !availability.authors.has(l.id)), lastComment: loadedPreview.lastComment && availability.authors.has(loadedPreview.lastComment.author.id) ? null : loadedPreview.lastComment }
      : loadedPreview;
  const engagement = given ?? NO_ENGAGEMENT;
  const author = post.author;
  const href = `/posts/${post.id}`;
  const reel = post.kind === "reel";
  const label = `${reel ? "Reel" : "Post"} by ${author.full_name}`;
  const media = listingMedia(post.images, post.image_meta, post.videos);
  const text = post.body?.trim() ?? "";
  // Migration 44's fields: a database without it hands back none of them, and the post shows as it always has.
  const title = post.title?.trim() || null;
  const link = postLink(post.link_url);
  const audience = postAudience(post);
  const commentsOff = post.comments_off ?? false;
  // Friends-only and selected-people posts cannot go into a chat (see canShareAudience).
  const shareable = canShareAudience(audience);
  const own = currentUserId === author.id;

  const like = useLikeToggle("post", post.id, { liked: engagement.likedByMe, likes: engagement.likes }, signedIn, author.id);
  const save = useSaveToggle("post", post.id, saved, signedIn, author.id);
  const shareDialog = useShareDialog(href);
  const [slide, setSlide] = useState(0);
  const [burst, setBurst] = useState(0);
  const [expanded, setExpanded] = useState(Boolean(commentsOpen));
  const [open, setOpen] = useState(Boolean(commentsOpen));
  // Bumped every time the comment icon is pressed; the thread focuses its input when it changes.
  const [focusToken, setFocusToken] = useState(0);
  const [commentCount, setCommentCount] = useState(engagement.comments);
  // Feeds load counts for later pages after the post is already on screen: pick up the fresh number.
  const [seen, setSeen] = useState(given);
  if (seen !== given) {
    setSeen(given);
    setCommentCount(engagement.comments);
  }

  function openComments() {
    setOpen(true);
    setFocusToken((n) => n + 1);
  }
  function doubleTap() {
    if (!like.liked) like.toggle();
    if (signedIn) setBurst((b) => b + 1);
  }

  // "Liked by Maya and 11 others": somebody other than the viewer, newest first.
  const faces = (preview?.likers ?? []).filter((l) => l.id !== currentUserId).slice(0, 3);
  const face = faces[0];
  const others = like.likes - 1;

  const long = text.length > CAPTION_LIMIT || text.split("\n").length > 3;
  // Folded: the start of the words (three lines at most), then "… more".
  const cut = expanded || !long ? undefined : text.slice(0, CAPTION_LIMIT).split("\n").slice(0, 3).join("\n").trimEnd().length;
  const caption = (
    <>
      <CaptionText text={text} cut={cut} />
      {cut !== undefined ? "… " : null}
      {long && !expanded ? (
        <button type="button" onClick={() => setExpanded(true)} className="text-gray-500 hover:text-gray-800">
          more
        </button>
      ) : null}
    </>
  );

  return (
    <article className="flex flex-col bg-white pb-3 sm:overflow-hidden sm:rounded-xl sm:ring-1 sm:ring-gray-200" data-testid="insta-post">
      <header className="flex items-center gap-2.5 px-3 py-2">
        <Link href={`/profile/${author.id}`} className="shrink-0">
          <Avatar name={author.full_name} src={author.avatar_url} size="sm" />
        </Link>
        <div className="min-w-0 flex-1 leading-tight">
          <Link href={`/profile/${author.id}`} className="flex items-center gap-1 text-sm font-semibold text-gray-900">
            <span className="truncate">{author.full_name}</span>
            {isVerifiedPoster(author) ? <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" aria-label={VERIFIED_MARK_LABEL} /> : null}
          </Link>
          {subtitle ? <p className="truncate text-xs text-gray-700">{subtitle}</p> : null}
        </div>
        <PostMenu
          save={save}
          path={href}
          title={label}
          className="-mr-1.5"
          report={!own ? { targetType: "post", targetId: post.id } : undefined}
          pin={own ? { postId: post.id, pinned: Boolean(post.pinned_at) } : undefined}
          shareable={shareable}
          extra={
            <MessageButton
              userId={author.id}
              currentUserId={currentUserId}
              returnTo={href}
              prefill={`Hi ${author.full_name.split(" ")[0]}! I saw your ${reel ? "reel" : "post"} on UniBuzz and wanted to say hi.`}
              variant="action"
              label={`Message ${author.full_name.split(" ")[0]}`}
              className="h-auto w-full justify-start gap-3 px-2.5 py-2 font-medium text-gray-900"
            />
          }
        />
      </header>

      {media.length > 0 ? (
        <PhotoCarousel photos={[]} media={media} alt={label} aspect={frameAspect(media, reel)} priority={priority} sizes="(min-width: 640px) 500px, 100vw" showDots={false} index={slide} onIndexChange={setSlide} onDoubleTap={doubleTap}>
          {burst > 0 ? (
            <span key={burst} className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
              <Heart className="ab-burst h-24 w-24 fill-white text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)]" />
            </span>
          ) : null}
        </PhotoCarousel>
      ) : title || text || link ? (
        // Words only: the title and the text are the post.
        <div className="flex flex-col gap-1.5 px-3 pb-1">
          {title ? (
            <h2 className="break-words text-base font-bold leading-snug text-gray-900" data-testid="insta-title">
              {title}
            </h2>
          ) : null}
          {text ? (
            <p className="whitespace-pre-line break-words text-base leading-snug text-gray-900" onDoubleClick={doubleTap} data-testid="insta-text">
              {caption}
            </p>
          ) : null}
          {link ? <PostLinkChip url={link} /> : null}
        </div>
      ) : null}

      {/* Instagram puts the carousel dots on their own line between the photo and the actions. */}
      {media.length > 1 ? (
        <div className="flex justify-center gap-1 pt-2.5" aria-label={`${slide + 1} of ${media.length}`}>
          {media.slice(0, 12).map((_, i) => (
            <span key={i} className={cn("h-1.5 w-1.5 rounded-full", i === slide ? "bg-brand-600" : "bg-gray-300")} />
          ))}
        </div>
      ) : null}

      <div className={cn("flex items-center gap-[18px] px-3", media.length > 1 ? "pt-1" : "pt-1.5")}>
        <button type="button" onClick={like.toggle} disabled={like.pending} aria-pressed={like.liked} aria-label={like.liked ? "Unlike" : "Like"} className={cn(icon, like.liked && "text-[#ed4956] hover:text-[#ed4956]")}>
          <Heart className={cn("h-7 w-7", like.liked && "fill-current")} />
          {like.likes > 0 ? <span className="text-sm font-semibold tabular-nums text-gray-900">{compactCount(like.likes)}</span> : null}
        </button>
        {commentsOff ? null : (
          <button type="button" onClick={openComments} aria-label="Comment" className={icon}>
            <MessageCircle className="h-[26px] w-[26px] -scale-x-100" />
            {commentCount > 0 ? <span className="text-sm font-semibold tabular-nums">{compactCount(commentCount)}</span> : null}
          </button>
        )}
        {shareable ? (
          <button type="button" onClick={shareDialog.show} aria-label="Share" className={icon}>
            <Send className="h-[26px] w-[26px]" />
          </button>
        ) : null}
        <span className="flex-1" />
        {save.signedIn ? (
          <button type="button" onClick={save.toggle} disabled={save.pending} aria-pressed={save.saved} aria-label={save.saved ? "Unsave" : "Save"} className={icon}>
            <Bookmark className={cn("h-[26px] w-[26px]", save.saved && "fill-current")} />
          </button>
        ) : (
          <a href={`/login?next=${encodeURIComponent(href)}`} aria-label="Save" className={icon}>
            <Bookmark className="h-[26px] w-[26px]" />
          </a>
        )}
      </div>

      <div className="flex flex-col gap-1 px-3 pt-1 text-sm text-gray-900">
        {face && like.likes > 0 ? (
          <div className="flex items-center gap-1.5" data-testid="liked-by">
            <span className="flex">
              {faces.map((l, i) => (
                <span key={l.id} className={cn("rounded-full ring-2 ring-white", i > 0 && "-ml-2")}>
                  <Avatar name={l.name} src={l.avatarUrl} size="xs" />
                </span>
              ))}
            </span>
            <p className="min-w-0 truncate">
              Liked by{" "}
              <Link href={`/profile/${face.id}`} className="font-semibold">
                {face.name}
              </Link>
              {others > 0 ? (
                <>
                  {" "}
                  and <span className="font-semibold">{others === 1 ? "1 other" : `${compactCount(others)} others`}</span>
                </>
              ) : null}
            </p>
          </div>
        ) : null}

        {media.length > 0 && title ? (
          <h2 className="break-words text-base font-bold leading-snug" data-testid="insta-title">
            {title}
          </h2>
        ) : null}
        {media.length > 0 && text ? (
          <p className="whitespace-pre-line break-words" data-testid="insta-caption">
            <Link href={`/profile/${author.id}`} className="font-semibold">
              {author.full_name}
            </Link>{" "}
            {caption}
          </p>
        ) : null}
        {media.length > 0 && link ? <PostLinkChip url={link} className="my-0.5" /> : null}

        {!open && !commentsOff && commentCount > 1 ? (
          <button type="button" onClick={openComments} className="self-start text-gray-500 hover:text-gray-800">
            View all {compactCount(commentCount)} comments
          </button>
        ) : null}
        {!open && !commentsOff && commentCount > 0 && preview?.lastComment ? (
          <p className="line-clamp-2 break-words">
            <Link href={`/profile/${preview.lastComment.author.id}`} className="font-semibold">
              {preview.lastComment.author.full_name}
            </Link>{" "}
            {preview.lastComment.body}
          </p>
        ) : null}

        <p className="flex items-center gap-1 text-xs text-gray-500">
          <Link href={href} className="hover:underline" suppressHydrationWarning>
            {timeAgo(post.created_at)}
          </Link>
          {own && audience !== "global" ? (
            <>
              <span aria-hidden>·</span>
              <AudienceNote audience={audience} universityName={post.university?.name} />
            </>
          ) : null}
        </p>
      </div>

      {open && commentsOff ? (
        <CommentsOff className="mt-2" />
      ) : open ? (
        <CommentsSection
          className="mt-2"
          targetType="post"
          targetId={post.id}
          totalComments={commentCount}
          onCountChange={(delta) => setCommentCount((n) => Math.max(0, n + delta))}
          currentUser={currentUser}
          ownerId={author.id}
          focusToken={focusToken}
          initialComments={initialComments}
        />
      ) : null}

      {/* Send the post to friends (a chat message with the post as a card) or copy its link. */}
      {shareable ? <ShareDialog sharedPost={sharedPostFromFeedPost(post, media)} url={shareDialog.url} open={shareDialog.open} onClose={shareDialog.hide} currentUser={currentUser ?? (currentUserId ? { id: currentUserId } : null)} /> : null}
    </article>
  );
}
