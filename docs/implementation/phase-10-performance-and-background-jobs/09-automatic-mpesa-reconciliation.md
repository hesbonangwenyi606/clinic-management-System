# Automatic M-Pesa reconciliation

## Existing behavior

Phase 9 closed the loop through a correlated callback or a successful status query. The reception screen then scheduled requests five seconds apart while a consultation was pending. The status endpoint loaded the entire attempt and could trigger two provider requests, OAuth and the STK query, after claiming a 15-second query window. The API's bounded provider waits were 15 and 20 seconds respectively. A late or interrupted provider lookup could leave a correlated, recoverable attempt without another trigger if the browser closed. Finance could already verify or explicitly associate a patient.

## Worker and retry behavior

The worker invokes the M-Pesa domain service through the scheduled payment sweep when background jobs are enabled. The Compose default schedule is once every 15 seconds. A sweep selects at most two due attempts and processes them serially. BullMQ carries the schedule and PostgreSQL already carries the durable payment recovery state. The API's consultation status endpoint reads only status and message in this configuration. The callback still attempts an immediate reconciliation after validating and storing evidence. Finance can still invoke the explicit recovery action. The domain keeps its established synchronous behavior when the worker option is disabled.

The additive timestamp migration gives competing worker processes a durable 60-second claim. A worker must still hold the claim when applying provider results or posting. A stopped worker's claim becomes eligible again, and Redis can reconstruct payment work through the recurring discovery query. Active status and evidence predicates and the established Serializable posting transaction and unique receipt constraints protect concurrent callback, worker and staff actions.

Provider lookups require a correlated checkout. Discovery initially waits for 15 seconds of inactivity. A query may be retried once its claim expires. Lookup eligibility ends 24 hours after initiation for otherwise unchanged attempts. Recently updated receipt evidence can reopen that window for an older checkout. Existing verified attempts with sufficient evidence can still post after that window. During provider outages, each worker sweep uses existing I/O deadlines. Retries resume from durable state at the next eligible sweep.

Completed attempts, uncorrelated attempts, active disputes, already-verified attempts awaiting a missing receipt and identity conflicts requiring staff action are excluded from automatic processing. Pending older attempts remain visible for finance review. The worker does not issue prompts or perform patient association, evidence approval or refunds.

## Attribution and recovery

The original human initiator remains attributed on the business records. Provider observations retain provider attribution. Automatic posting and detected automatic posting failures retain system attribution. Explicit staff reconciliation remains attributed to the reviewer. A worker run propagates a UUID correlation ID into its audit events and sanitized failure logs.

The isolated PostgreSQL test gives the same attempt to two service instances, times out an initial provider lookup through a local HTTP fixture, expires the claim, and confirms one posting after recovery. It checks the correlated provider and system audits, skipped disputed and incomplete attempts, and a registration conflict left for staff action. The Chromium scenario starts intake in a real browser tab, closes the tab, delivers a synthetic callback with an initial provider lookup failure, and observes the worker posting one authoritative receipt via an authorized finance read. Controlled fixture outcomes and the remaining consultation, portal and finance browser checks are recorded in the verification report. Production Daraja remains disabled.
