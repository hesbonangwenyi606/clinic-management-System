# Audit and privacy verification

The live authorization verifier includes 27 Phase 9 audit and privacy assertions and 55 confidentiality assertions. `apps/api/test/privacy.integration.cjs` covers scoped export, attribution, archival and required audit failures. `apps/api/test/financial.integrity.integration.cjs` checks rollback when required financial audit fails. Audit pagination was corrected in the benchmark to use the API's cursor-based default page.

Production append-only enforcement and restore validation use the restricted database identities in `infrastructure/postgres` and `infrastructure/recovery`. Verify those assertions on final images separately from owner-identity integration. Organizational export approval, retention, legal assessment and DPIA remain external.
