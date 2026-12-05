# Implementation report

The migration adds nullable `operationId`, `requestHash` and `reconciliationIssue` to MpesaAttempt, a composite actor/operation unique index and a partial case-folded M-Pesa payment reference unique index. Historical rows retain their stored values. There are no new dependencies or workspaces.

Added `GET /mpesa/consultation-fee`, `GET /mpesa/reconciliation` and `POST /mpesa/reconciliation/:id`. Consultation initiation accepts optional operationId and accepts an international plus prefix in the payer phone. Manual payments return conflict on changed balances or conflicting references. Report projections expose reversalCents, netRecordedCents and recordedNetLessExpensesCents. Patient receipt projections add posting time and optional correction time. The web exposes fee and durable state, disables automatic STK resend, displays corrections and adds a reconciliation worklist.
