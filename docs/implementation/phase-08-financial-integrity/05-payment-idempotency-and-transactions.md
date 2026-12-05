# Payment idempotency and transactions

Manual payment returns the original projection for the same trimmed reference, actor, invoice, amount and method. A changed payload conflicts. Failed transactions preserve all participating records. Existing payment and reversal mutations use the audited Serializable transaction; a reversal has a unique payment relation. The API does not retry external operations.

STK operation IDs are optional at the API for compatibility. The web sends an ID and retries intentionally only after a verified cancelled or failed state. Actor and operation ID are unique. A hash binds the operation to payment amount, normalized payer phone and submitted patient data. The row is committed before the prompt is sent. Same-key retries can repeat OAuth during a race, while only the successful row creator sends the prompt.

The PostgreSQL tests use independent Prisma connections for concurrent replay, competing payments and a competing correction. They assert surviving payments, amounts, audits and correction count. Concurrent submission is exercised without forcing the exact read interleaving.
