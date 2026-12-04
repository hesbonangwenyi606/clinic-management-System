# Migration and rollback

Phase 2 requires coordinated API and web publication because response shape changes and the chart permission affect consumers. Build both applications from the same reviewed revision. The pre-existing Prisma schema and all 24 migrations are unchanged. There is no Phase 2 database migration or backfill.

Validate the release against a disposable synthetic `_test` database with explicit opt-in and providers disabled. The existing CI validation and live authorization jobs execute the new tests through their established entry points. Hosted results are a separate release gate.

If an authorized workflow regresses, investigate the permission, the selected fields and the caller together. A version rollback to `c1d0357` would restore the known overexposure. Keep the application restricted to synthetic use if that rollback is necessary. Rebuild the API and web together and rerun the engineering and access checks against an isolated database. Keep existing database volumes and migration history intact.
