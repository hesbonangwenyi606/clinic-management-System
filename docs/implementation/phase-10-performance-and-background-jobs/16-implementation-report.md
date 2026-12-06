# Implementation report

The API now hosts Redis-backed throttling and a separate Nest worker for account email and sandbox M-Pesa reconciliation. PostgreSQL retains encrypted email work and payment coordination state. BullMQ schedules bounded sweeps through one queue per environment. The worker drains before Prisma disconnects. An accepted account request remains retryable if its worker lacks SMTP configuration. Schedule registration reapplies changed intervals following Redis startup.

Financial reports project fewer stock rows and perform filtering in PostgreSQL. Patient-flow reports have explicit output and child budgets and use an arrival index. Reception alerts and consultation status scheduling pause in hidden tabs, and background-mode payment status reads durable state. Existing session, confidentiality and posting boundaries remain in the domain services.

The recorded medium service benchmark shows financial p95 of 52.11 ms versus 157.82 ms before the change. Patient-flow p95 increased from 575.80 ms to 600.19 ms with the bounded preflight. Comparable browser timing and transfer measurements are unavailable. See the benchmark and verification reports for the measurement layer and environment.
