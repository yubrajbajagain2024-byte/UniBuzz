-- Migration 81: the uploads bucket is private. Follows 80 (20261214000000_private_uploads.sql), which decides who may
-- read each file, and needs it: without that rule a private bucket shows nobody anyone else's photos. Rollback:
-- supabase/rollbacks/20261215000000_uploads_bucket_private.down.sql.
--
-- From here a stored address (…/object/public/uploads/<name>) opens nothing by itself, signed in or not: the apps show
-- every upload through a link Storage signs for an hour, for a signed-in person 80's rule lets read it (the website and
-- the staff app through their own /api/uploads/<path>, the app through createSignedUrls). Apply it once the website that
-- signs is live and the app's update that signs has reached people (docs/migrations.md): older builds load stored
-- addresses, which stop working here. Safe to run more than once.

update storage.buckets set public = false where id = 'uploads';
