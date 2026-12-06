# Scheduled maintenance

The two worker schedules sweep durable mail and eligible M-Pesa attempts. See [worker settings](06-bullmq-and-worker-architecture.md). Both jobs operate on bounded batches. Email claims and payment attempt scheduling use database predicates to guard concurrent work. The payment sweep also guards against local overlap while a batch is running.

Account email sweeps remove up to 50 expired outbox rows per invocation when their lease is due. Successful delivery and permanent failure clear encrypted material before the outbox row expires. Expired token or claim state is checked before submission. Public email requests expire after 10 minutes and password-change notices after one hour. Link work follows existing token purpose and expiry rules.

BullMQ trims job history by the age and count limits when terminal jobs are recorded. The existing account token validations and business retention policies remain in force. Phase 9 clinic retention decisions still govern clinical, financial, audit and privacy records. Payment attempts requiring review remain available to authorized staff.
