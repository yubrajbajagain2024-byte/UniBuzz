-- Rollback of migration 87 (20261221000000_organization_owner_search.sql): upload_visible() goes back to migration
-- 80's text, and the search, its photo rule and its table go. An app that still asks for the search then gets
-- "no such function" and shows no suggestions: roll the apps back first, or leave this applied. The rows dropped
-- are counters and lists of ids, nothing a person wrote.
-- Run it in one transaction with: delete from public._migrations where name = '20261221000000_organization_owner_search.sql';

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

revoke all on function public.upload_visible(text) from public, anon;
grant execute on function public.upload_visible(text) to authenticated, service_role;

drop function if exists public.organization_owner_photo_visible(uuid, text);
drop function if exists public.organization_owner_search(text);
drop table if exists public.organization_owner_searches;
