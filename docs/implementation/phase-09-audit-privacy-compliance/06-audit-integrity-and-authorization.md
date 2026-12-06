# Audit integrity and authorization

The operations audit list, filtered view and detail require the existing `audit.read` capability. The API uses explicit projections and bounded pagination with timestamp and ID ordering. Audit review creates no audit row. The application exposes no audit update or deletion route. The user foreign key restricts deletion of accounts with audit history. Historical patient references do not cascade and remain meaningful across archival.

The database schema owner can modify audit history. Production role separation should grant the runtime only the audit table privileges needed to insert and read, with DDL granted to the migration role and approved retention executed by a separately authorized operator. Verify inherited grants and table ownership during deployment. No grants were applied to a development database.
