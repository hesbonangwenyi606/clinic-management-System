# Reversals, refunds and financial history

PaymentReversal preserves amount through the immutable original payment and stores a unique original payment association, actor, timestamp and reason. The balance calculation excludes the corrected allocation. Staff and patients retain the original receipt. The patient only sees the date and status of the correction.

Gross recorded collections use payment posting date. Internal corrections use their own timestamp. An earlier period's gross collection remains visible after a later correction. Net recorded collections subtract period corrections, and a correction-only period may be negative. These movements describe the clinic's operational records.

There is no internal action that returns cash or initiates a Daraja reversal. Approve cash handling and external refund policy, provider credentials and evidence linkage before adding money-return operations.
