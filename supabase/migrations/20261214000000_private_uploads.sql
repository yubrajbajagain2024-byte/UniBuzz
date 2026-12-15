-- Migration 80: who may read an uploaded photo, ahead of the uploads bucket going private. Follows 79
-- (20261213000000_signed_in_only.sql) in file order and needs it: a signed-out visitor has no way into the content this
-- rule reads. Migration 81 (20261215000000_uploads_bucket_private.sql) then makes the bucket private. Rollback:
-- supabase/rollbacks/20261214000000_private_uploads.down.sql (roll 81 back first).
--
-- Until now the uploads bucket (profile photos, posts, stories, listings, events, organizations, business posts and
-- ads, older chat photos, Buzz) was public: Storage served any file to whoever had its address, signed in or not, and
-- whatever audience its post had. Chat attachments (message-media) and Snaps (snaps) were private from the start. The
-- owner decided on 2026-12-14 that every uploaded photo is private (docs/decisions.md). The apps now show a file through
-- a link Storage signs for one hour (createSignedUrl / createSignedUrls), which it signs only for someone this policy
-- lets read the file; stored addresses keep their public form (…/object/public/uploads/<name>): they name the file, and
-- own_upload_ok() (migration 60) still checks them that way.
--
-- 1. Who may read a file (uploads_read_visible, with uploads_read_own of migration 60 for the uploader): a signed-in
--    person who can see something that shows it, as the content's own row-level security decides
--    (upload_visible(), run as the reader):
--      avatars/<id>/        the profile <id> (its photo), or a business or organization using it as its logo;
--      posts/<id>/          a post by <id>, a story by <id> made from it, or a business post (deals) or ad using it;
--      stories/<id>/        a story by <id> (so only its audience, and only until it expires);
--      apartments|items|roommates/<id>/   a listing by <id> (an apartment posted from the business portal: by its team);
--      events/<id>/, organizations/<id>/   an event or organization using it;
--      messages/<id>/       a message by <id> in one of the reader's chats;
--      buzz/anon/           an anonymous listing using it, or a published Buzz thread that is not held, hidden or
--                           removed (upload_buzz_visible(): Buzz's tables are closed to the API);
--    and, for any folder, a post, listing or story shared into one of the reader's chats with it as its picture.
--    Staff signed in with their second factor read any file (upload_staff_reader()): the consoles show reported and
--    hidden content. A file nothing shows any more (a deleted post's, a replaced photo) is its uploader's alone.
-- 2. Listing a folder follows the same rule, so it never names a file the reader could not open.
--
-- Two steps, so no photo goes blank while the apps change: with 80 alone the bucket is still public, so the website and
-- app builds that load stored addresses keep working, and the new ones (which sign every photo) work too. 81 closes the
-- bucket once the new website is live and the app's update has reached people. Signed links work for whoever holds one
-- until they expire (an hour). Videos are not in this bucket: posts' and reels' play from Mux, chat videos and Snaps
-- from their private buckets. Safe to run more than once.

-- 1. Who may read a file.
-- Staff with their second factor (the consoles' rule): any role on the staff list, an account-wide sanction ending it
-- (staff_role_of(), migrations 72 and 78). Definer, since the staff list is closed to the API.
create or replace function public.upload_staff_reader()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    return false;
  end if;
  return public.staff_role_of(auth.uid()) is not null;
end;
$$;

-- A Buzz photo: shown by a published thread that is active (not held for review, hidden, removed or deleted). Definer,
-- since Buzz's tables are closed to the API; it answers only yes or no, and never who posted the photo.
create or replace function public.upload_buzz_visible(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.buzz_posts b
    where b.status = 'active' and b.visible_at <= now()
      and exists (select 1 from unnest(b.images) u where split_part(u, '/storage/v1/object/public/uploads/', 2) = p_name)
  );
$$;

-- May the caller read this file of the uploads bucket? Runs as the caller, so each table's own row-level security
-- decides what they can see: a post's audience, blocks, moderation, a story's expiry, a chat's members.
create or replace function public.upload_visible(p_name text)
returns boolean
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  marker constant text := '/storage/v1/object/public/uploads/';
  v_folder text;
  v_owner uuid;
begin
  if auth.uid() is null or p_name is null or char_length(p_name) > 1024 or p_name like '/%' or p_name like '%..%' then
    return false;
  end if;
  v_folder := split_part(p_name, '/', 1);
  if split_part(p_name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_owner := split_part(p_name, '/', 2)::uuid;
  end if;

  if v_folder = 'avatars' and (
    exists (select 1 from public.profiles p where p.id = v_owner and split_part(p.avatar_url, marker, 2) = p_name)
    or exists (select 1 from public.businesses b where split_part(b.logo_url, marker, 2) = p_name)
    or exists (select 1 from public.organizations o where split_part(o.avatar_url, marker, 2) = p_name)
  ) then
    return true;
  elsif v_folder = 'posts' and (
    exists (select 1 from public.feed_posts f where f.author_id = v_owner and exists (select 1 from unnest(f.images) u where split_part(u, marker, 2) = p_name))
    or exists (select 1 from public.stories s where s.author_id = v_owner and split_part(s.image_url, marker, 2) = p_name)
    or exists (select 1 from public.deals d where split_part(d.image_url, marker, 2) = p_name or strpos(d.media::text, marker || p_name || '"') > 0)
    or exists (select 1 from public.ads a where strpos(a.media::text, marker || p_name || '"') > 0)
  ) then
    return true;
  elsif v_folder = 'stories' and exists (select 1 from public.stories s where s.author_id = v_owner and split_part(s.image_url, marker, 2) = p_name) then
    return true;
  elsif v_folder = 'apartments' and exists (
    -- A listing posted from the business portal is owned by the business's owner whoever on its team posted it, so
    -- its photos can sit in a teammate's folder.
    select 1 from public.apartments a
    where (a.owner_id = v_owner or a.business_id is not null)
      and exists (select 1 from unnest(a.images) u where split_part(u, marker, 2) = p_name)
  ) then
    return true;
  elsif v_folder = 'items' and exists (select 1 from public.items i where i.seller_id = v_owner and exists (select 1 from unnest(i.images) u where split_part(u, marker, 2) = p_name)) then
    return true;
  elsif v_folder = 'roommates' and exists (select 1 from public.roommate_posts r where r.author_id = v_owner and exists (select 1 from unnest(r.images) u where split_part(u, marker, 2) = p_name)) then
    return true;
  elsif v_folder = 'events' and exists (select 1 from public.events e where split_part(e.image_url, marker, 2) = p_name) then
    return true;
  elsif v_folder = 'organizations' and (
    exists (select 1 from public.organizations o where split_part(o.avatar_url, marker, 2) = p_name)
    or exists (select 1 from public.events e where split_part(e.image_url, marker, 2) = p_name)
  ) then
    return true;
  elsif v_folder = 'messages' and exists (select 1 from public.messages m where m.sender_id = v_owner and split_part(m.image_url, marker, 2) = p_name) then
    return true;
  elsif v_folder = 'buzz' and (
    exists (select 1 from public.apartments a where exists (select 1 from unnest(a.images) u where split_part(u, marker, 2) = p_name))
    or exists (select 1 from public.items i where exists (select 1 from unnest(i.images) u where split_part(u, marker, 2) = p_name))
    or exists (select 1 from public.roommate_posts r where exists (select 1 from unnest(r.images) u where split_part(u, marker, 2) = p_name))
    or public.upload_buzz_visible(p_name)
  ) then
    return true;
  end if;

  -- Any folder: the picture of a post, listing or story shared into one of the caller's chats.
  if exists (select 1 from public.messages m where m.shared_post is not null and split_part(m.shared_post ->> 'image_url', marker, 2) = p_name) then
    return true;
  end if;
  return public.upload_staff_reader();
end;
$$;

revoke all on function public.upload_staff_reader() from public, anon;
revoke all on function public.upload_buzz_visible(text) from public, anon;
revoke all on function public.upload_visible(text) from public, anon;
grant execute on function public.upload_staff_reader() to authenticated, service_role;
grant execute on function public.upload_buzz_visible(text) to authenticated, service_role;
grant execute on function public.upload_visible(text) to authenticated, service_role;

drop policy if exists "uploads_read_visible" on storage.objects;
create policy "uploads_read_visible" on storage.objects
  for select to authenticated
  using (bucket_id = 'uploads' and public.upload_visible(name));

-- Lookups the rule makes by a file's name where no author narrows them first.
create index if not exists messages_upload_image_idx on public.messages ((split_part(image_url, '/storage/v1/object/public/uploads/', 2))) where image_url is not null;
create index if not exists messages_upload_shared_idx on public.messages ((split_part(shared_post ->> 'image_url', '/storage/v1/object/public/uploads/', 2))) where shared_post is not null;
create index if not exists events_upload_image_idx on public.events ((split_part(image_url, '/storage/v1/object/public/uploads/', 2))) where image_url is not null;
