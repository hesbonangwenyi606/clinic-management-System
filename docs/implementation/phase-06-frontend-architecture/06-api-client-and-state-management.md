# API client and server state

`src/lib/api.ts` owns the API origin and version prefix, credentials, abort signals, JSON and empty responses, no-store requests and normalized errors. Existing export downloads retain their specialized handling.

TanStack Query drives department and portal reads. Keys include authenticated user identity. Requests cancel when abandoned. Queries have no retries, focus or reconnect refresh, or background intervals. Query data is not persisted. Logout, local session expiry and account-link completion clear the cache. Successful session changes notify other same-origin tabs without sending credentials or account details so those tabs rebuild from the current cookie.

The status filter accepts known values and omits blank and invalid values. Safe status codes are reflected in the URL. Patient search is kept in component state. Department mutations retain pending guards and refetch after success.

The API continues to validate both passive polling requests, while excluding them from session renewal. Trusted employee activity still uses the Phase 4A idle and absolute lifetime policy. The consultation endpoint can still reconcile an existing attempt, so its passive classification concerns session renewal only.

## Phase 6A

Phase 6A moved identity into a dedicated provider, added cancelable desk reads and rejected late API results across sessions. See the [Phase 6A closeout](12-final-architecture-closeout.md).
