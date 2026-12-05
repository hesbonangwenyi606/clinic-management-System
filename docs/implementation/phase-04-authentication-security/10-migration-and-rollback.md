# Migration and rollback

Apply the 25 original migrations followed by `20261204210000_authentication_lifecycle` via `pnpm db:deploy`. The migration adds fields and a token table atomically. It sets a five-second lock timeout for schema changes on User. Run the migration before starting the new API binaries and store the MFA encryption key securely. Keep backed-up copies under appropriate key custody.

Existing user roles, patient links, clinical records and bcrypt hashes remain intact. Verification stays unknown until the address is proved. Outstanding six-digit setup credentials expire during migration. Administrators must reissue invitations or strong assisted credentials for those employees. Existing administrators enroll MFA on their first new sign-in. Unused historical recovery records have no active consumer.

If DDL fails, inspect the actual schema and migration table, correct the blocking condition and use the documented Prisma failed-migration procedure before retrying. A controlled duplicate-column conflict confirmed transactional DDL rollback on a disposable database. The historical upgrade test preserved role, legacy hash, portal linkage and clinical visit. A production restore was not exercised.

A previous API binary cannot authenticate accounts whose passwords have been migrated to scrypt. It also lacks the new MFA and session policy. Prefer a compatible forward correction. Any rollback involving credentials or schema requires a reviewed recovery plan. Never drop the new columns as routine rollback.
