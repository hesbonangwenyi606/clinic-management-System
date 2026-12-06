# Data minimization and logging privacy

Audit responses project action, category, identifiers, timestamp, outcome and the explicitly structured role and field-change attributes. Audit records exclude submitted DTOs, clinical narratives, raw provider payloads and authentication material. Unhandled errors use a generic response and bounded diagnostic categories. Failed authentication and rejected sensitive requests use bounded operational logging. Reverse proxy and hosting log paths, callback URL redaction and access to diagnostic logs require deployment review.

Existing account-scoped query state and cross-tab logout remain in place. The reviewed frontend uses in-memory query state for confidential data and creates export files through a user-initiated browser download. The API records report data retrieval for explicit CSV/PDF export intent and patient JSON generation. Workstation copies fall under the draft secure delivery procedure.
