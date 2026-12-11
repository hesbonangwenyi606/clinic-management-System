# Financial reconciliation after recovery

1. Keep the restored database private, the worker stopped and M-Pesa disabled. Record the backup snapshot boundary in UTC and the last confirmed local receipt and attempt evidence.
2. Obtain official provider records for transactions at and after the boundary. Match the known checkout and receipt references within the restricted finance workflow. Separate verified, disputed, unknown, reversed and already-posted cases.
3. Review verified-but-unposted attempts with the finance owner. Preserve the existing idempotency and evidence rules when posting through the authorized workflow. Escalate provider records without a matched local attempt. Avoid sending replacement STK requests or manufacturing evidence.
4. Compare settled and reversed totals, verify audit attribution and preserve reconciliation decisions. Escalate gaps to finance and provider support before reactivating the provider.
5. Inspect pending encrypted email, expiry and password/invitation state independently. SMTP may have accepted a message before the snapshot or worker interruption. Delivery can repeat. Obtain approval before recovering uncertain delivery.

The PostgreSQL restore drill confirmed invoice total 18,000 cents, gross payments 11,000 cents and net unreversed payments 7,000 cents with linked restored attempts. The integration tests used controlled provider evidence to retain late evidence and prove posting idempotency. Restored-record comparison and provider regression exercise different parts of the recovery procedure. Live finance approval and real provider reconciliation remain external.
