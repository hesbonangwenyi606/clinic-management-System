# Audit event and actor design

`AuditLog` retains its generated UUID, timestamp, action and entity identifiers. New events can record outcome, patient UUID, bounded server-generated request UUID, changed field names, and previous and resulting role lists. Actor types distinguish verified employees, authenticated patients, provider evidence, internal automation and unauthenticated security activity. The database checks whether each attributed event carries an appropriate user link. Historical unknown types and outcomes remain nullable. The audit viewer labels them as historical.

Request middleware generates a UUID and exposes it as `X-Request-Id`. Async-local context carries it to the audit writer and sanitized diagnostics. A caller's request header cannot override it. Business actor identity comes from the authenticated request or the originating service. Older write paths that lack explicit event context still carry their existing user relationship and action.
