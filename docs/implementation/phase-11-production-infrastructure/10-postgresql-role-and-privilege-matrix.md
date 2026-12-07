# PostgreSQL role and privilege matrix

Run one PostgreSQL cluster per clinic deployment with the supplied role names. PostgreSQL identities are cluster-wide. The Docker production definition initializes a dedicated instance and private data volume with `cms_db_admin`. Runtime connections use independent SCRAM passwords and separate protected database URL files.

| Identity           | Login | Responsibilities and ownership                                                                                                                                                                                  |
| ------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cms_db_admin`     | Yes   | Provisions the dedicated database and roles. The provisioning identity retains PostgreSQL administrator powers.                                                                                                 |
| `cms_schema_owner` | No    | Owns `public`, its models, enums, sequences and migration history.                                                                                                                                              |
| `cms_migrator`     | Yes   | Connects to the dedicated database and assumes `cms_schema_owner` through its database-local role setting. Membership can set the role, does not inherit it automatically and carries no administration option. |
| `cms_api`          | Yes   | Executes the API’s request-domain operations through explicit table and column grants.                                                                                                                          |
| `cms_worker`       | Yes   | Processes email and confirmed consultation settlement with its own restricted grants.                                                                                                                           |

Both runtime identities have database `CONNECT` and schema `USAGE`. Provisioning rejects unexpected memberships into and out of the dedicated roles. Neither runtime identity has administrative role attributes, owner membership, database or schema creation, or temporary-object privileges. The provisioning and migration SQL clears relevant direct, column and PUBLIC grants before applying the matrix. Both runtime roles have `USAGE` on `patient_number_seq` and `visit_number_seq` for default registration numbers. Existing migrations define no application functions or extensions that require runtime grants. PostgreSQL built-in functions and types retain their server defaults. Review PostgreSQL’s [role and object privileges](https://www.postgresql.org/docs/16/sql-grant.html).

In the table, `R` means SELECT, `I` INSERT, `U` explicitly enumerated UPDATE columns and `D` DELETE. A dash means no grant.

| Domain and tables                                            | API                                           | Worker                                       |
| ------------------------------------------------------------ | --------------------------------------------- | -------------------------------------------- |
| Accounts and MFA, `User`                                     | R I U D                                       | R on account routing and eligibility fields  |
| Email link state, `AuthEmailToken`                           | R I U D                                       | R I U                                        |
| Email work, `AuthEmailOutbox`                                | I                                             | R I U D                                      |
| Legacy `PasswordRecovery`                                    | —                                             | —                                            |
| Workspace and role menu defaults                             | R I U D                                       | —                                            |
| Patients and visits, `Patient` and `Visit`                   | R I U D                                       | R I for settlement                           |
| Visit transitions, `WorkflowEvent`                           | R I                                           | R I for consultation registration            |
| Triage, clinical, recovery and catering entries, `CareEntry` | R I                                           | —                                            |
| Lab orders and results, `LabOrder`                           | R I U                                         | —                                            |
| Clinical and laboratory corrections, `RecordAmendment`       | R I                                           | —                                            |
| Prescriptions and inventory, `Prescription` and `StockItem`  | R I U                                         | —                                            |
| Inventory adjustments and movements, `StockMovement`         | R I                                           | —                                            |
| Appointments                                                 | R I U                                         | —                                            |
| Beds                                                         | R I                                           | —                                            |
| Admission state and events                                   | R I U on `Admission`, R I on `AdmissionEvent` | —                                            |
| Invoices and payments                                        | R I                                           | R I for verified settlement                  |
| Payment correction, `PaymentReversal`                        | R I                                           | R to calculate outstanding settlement        |
| Expenses                                                     | R I                                           | —                                            |
| M-Pesa attempts                                              | R I U                                         | R U on settlement and scheduling fields      |
| M-Pesa review evidence                                       | R I U to link the attempt                     | R                                            |
| Audit history, `AuditLog`                                    | R I                                           | I and R on the identifier returned by Prisma |
| Privacy requests                                             | R I U                                         | —                                            |
| Reporting                                                    | R via the domain tables above                 | —                                            |
| Prisma migration history                                     | —                                             | —                                            |

The [grant script](../../../apps/api/prisma/production-grants.sql) lists every mutable column. It excludes identifier changes, preserving history attached through foreign keys. Staff and patient deletes still pass through the existing API’s access, archival and dependency checks. Table privileges constrain the deployed process identities. Application authorization continues to enforce per-request access, registration, dispensing and financial rules.

The email worker selects account status and delivery metadata without reading password hashes or MFA material. The API writes encrypted envelopes without reading them. Worker access to the envelope and expiry/lease fields supports recovery and cleanup. Settlement can register a patient, visit and invoice, append an audit event and record a verified receipt. The worker has no grants for employee administration, unrelated narratives, privacy decisions or migration operations.
