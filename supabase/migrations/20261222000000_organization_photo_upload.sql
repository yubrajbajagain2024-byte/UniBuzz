-- Migration 88: an organization account uploads its own picture before it is approved. Follows
-- 20261221000000_organization_owner_search.sql (87) in this folder, which it does not need. Needs migration 82
-- (20261216000000_organization_accounts.sql: organization accounts) and the Business portal's upload rule
-- (20261101000000_business_portal.sql: role_of(), account_confirmed(), business_uploads_ok() and the restrictive
-- insert policy on storage.objects, which it replaces with one clause more).
-- Rollback: rollbacks/20261222000000_organization_photo_upload.down.sql.
--
-- An organization's sign-up asks for its picture, and organizations_guard() (82) takes one only when it is the
-- account's own upload in its organizations folder. But until its owner accepted and staff verified it the account is
-- closed on the student side, and the one rule every upload passes (objects_business_uploads_insert) asked
-- business_uploads_ok(): a student-side account, or a business in standing. So an organization that was not open yet
-- was refused its picture ("new row violates row-level security policy") in the sign-up's own step. Found on staging
-- on 2026-12-18, the first time that step was walked with a real photo.
--
-- What this opens, and to whom. An organization account is one anyone can make with any confirmed address, so it
-- gets as little as the picture needs:
--
--   * only files under uploads/organizations/<its own id>/, the folder organizations_guard() asks for; every other
--     folder (posts, stories, events, avatars, …) and every other bucket stays refused until the account is open;
--   * at most twenty files there while it is closed: a picture changed a few times, not a place to keep things;
--   * nothing to read: a file is read by its uploader (uploads_read_own) and by people who can see a row that shows
--     it (upload_visible()), and a closed organization's rows show to nobody else.
--
-- The permissive rules are unchanged and still apply (the account's own folder, not suspended, the bucket's types
-- and sizes), and so is the update rule: a closed account adds a file, it replaces none. An open organization account
-- uploads as before, through business_uploads_ok().
--
-- Adds: organization_upload_ok(text, text). Replaces: the policy objects_business_uploads_insert on storage.objects.
-- Safe to run more than once.

-- Whether the caller is an organization account adding a file to its own organizations folder, within the count a
-- closed account may hold. Asked by the insert policy below for the accounts business_uploads_ok() turns away; it
-- reads storage.objects with the definer's rights only to count the caller's own files.
create or replace function public.organization_upload_ok(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and p_bucket = 'uploads'
    and array_length(storage.foldername(p_name), 1) = 2
    and (storage.foldername(p_name))[1] = 'organizations'
    and (storage.foldername(p_name))[2] = auth.uid()::text
    and public.role_of(auth.uid()) = 'organization'
    and public.account_confirmed(auth.uid())
    and (select count(*) from storage.objects o
         where o.bucket_id = 'uploads' and o.name like 'organizations/' || auth.uid()::text || '/%') < 20;
$$;
-- A policy runs it as the person uploading, so signed-in people may execute it; it answers only about the caller.
revoke all on function public.organization_upload_ok(text, text) from public, anon;
grant execute on function public.organization_upload_ok(text, text) to authenticated;

drop policy if exists "objects_business_uploads_insert" on storage.objects;
create policy "objects_business_uploads_insert" on storage.objects
  as restrictive for insert to authenticated
  with check ((select public.business_uploads_ok()) or public.organization_upload_ok(bucket_id, name));
