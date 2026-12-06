# Independent performance and security review

An independent agent reviewed the Redis implementation, worker lifecycle, SMTP outbox, reconciliation, report bounds and polling. A separate agent reviewed frontend polling and performance evidence. Both reviews used source inspection.

- Nest destroyed the imported Prisma module before the worker could drain. Prisma disconnection now runs in the later application-shutdown hook.
- The worker could retain stale intervals when Redis connected after the initial registration attempt. Registration compares persisted intervals every time it reconciles the schedules.
- A worker with missing SMTP configuration could finish a public account request without creating a link. The work transaction now rolls back and follows the normal retry policy when link creation cannot proceed. A regression case exercises SMTP configuration removal and restoration.
- Callback and explicit financial review can overlap a background provider query. The audit found existing state fences and Serializable posting guarded authoritative writes. Provider call duplication remains a capacity concern.
- The Redis limiter stores HMAC keys with expiry. BullMQ job data contains no account or provider evidence. The durable email lease and token digest checks prevent stale work from issuing another token upon replay. SMTP acceptance followed by process loss still can cause repeat submission.
- The frontend review found the polling changes retain passive session behavior and existing account scope.

A second read-only pass confirmed the scheduler comparison, shutdown order and retry rollback fixes. The two integration reruns each passed the added missing-SMTP configuration case. Callback and manual reconciliation remain independently callable and may overlap one background checkout lookup.
