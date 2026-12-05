# Migration and rollback

The database has the same 26 historical migrations and unchanged schema, constraints and indexes. Deploy the API and web with their existing configuration and run the standard migration entry point for fresh environments. No data migration is required for this refactor.

An application rollback can restore the reviewed Phase 4A image set with its existing database. The only intentional response difference is for malformed directory area names. Recheck health, authentication email and representative clinical workflows after a rollback. Retain the Phase 4 SMTP, session and key-custody settings.
