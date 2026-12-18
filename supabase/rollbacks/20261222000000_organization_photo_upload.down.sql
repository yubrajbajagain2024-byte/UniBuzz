-- Rollback of migration 88 (20261222000000_organization_photo_upload.sql): the uploads' insert rule goes back to the
-- Business portal's text, and the organization's clause goes. An organization account that is not open yet is then
-- refused its picture again (its sign-up's photo step says so and the rest still saves); the files it already added
-- stay, and stay its own.
-- Run it in one transaction with: delete from public._migrations where name = '20261222000000_organization_photo_upload.sql';

drop policy if exists "objects_business_uploads_insert" on storage.objects;
create policy "objects_business_uploads_insert" on storage.objects
  as restrictive for insert to authenticated with check ((select public.business_uploads_ok()));

drop function if exists public.organization_upload_ok(text, text);
