-- Rollback of migration 81 (20261215000000_uploads_bucket_private.sql): the uploads bucket is public again, as
-- migrations 1 to 80 left it: Storage serves any file to whoever has its address, signed in or not. 80's rule stays,
-- so the apps' signed links keep working. Changes no file and no row.

update storage.buckets set public = true where id = 'uploads';
