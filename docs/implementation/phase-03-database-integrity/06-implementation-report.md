# Implementation report

- Visit service uses a serializable boundary for edit, archive and transition, with a refresh-oriented conflict for serialization failures. Status checks the archive flag and active admission before a terminal transition. Archive checks active admission and workflow history. Ordinary edits preserve closed and inpatient history.
- Operations service rejects new ordinary clinical work on archived encounters and records the dispense movement link atomically. Existing responses omit the new internal movement reference. Workflows service guards discharge from an archived visit.
- Prisma schema and the new SQL migration add the movement link, restrictive event FK and chronology check. Historical files and all Phase 2 policy and projection boundaries are preserved.
- Integration runs use serial test files and synchronized competing database sessions inside the integrity suite. Cleanup removes fixture movements before their prescription. The access verifier fixture supplies a chronologically consistent synthetic admission without changing authorization expectations.
