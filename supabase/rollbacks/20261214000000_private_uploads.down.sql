-- Rollback of migration 80 (20261214000000_private_uploads.sql): through the API a file of the uploads bucket is read
-- by its uploader alone again (migration 60's uploads_read_own, which 80 kept). Drops 80's read rule, its three functions
-- and its indexes; changes no file and no row. Roll 81 (20261215000000_uploads_bucket_private.sql) back first: without
-- this rule a private bucket would show nobody anyone else's photos.

drop policy if exists "uploads_read_visible" on storage.objects;
drop function if exists public.upload_visible(text);
drop function if exists public.upload_buzz_visible(text);
drop function if exists public.upload_staff_reader();

drop index if exists public.messages_upload_image_idx;
drop index if exists public.messages_upload_shared_idx;
drop index if exists public.events_upload_image_idx;
