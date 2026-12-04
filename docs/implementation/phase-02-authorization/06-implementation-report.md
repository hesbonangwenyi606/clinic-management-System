# Implementation report

Phase 2 separates the existing clinic directory permission from encounter chart access and replaces confidentiality-sensitive Prisma responses with explicit selections.

| Area                  | Files                                                                                                                           | Change                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Shared authorization  | `packages/access/index.js`, `packages/access/access.test.cjs`                                                                   | Defines and verifies `visits.chart`. The legacy authorization parity digest continues to cover the original action set.                   |
| Patients              | `apps/api/src/patients/patients.controller.ts`, `apps/api/src/patients/patients.service.ts`                                     | Administrative detail and mutation projections. Conditional visit reason, invoice totals and prefilled medical alert edit context.        |
| Visits                | `apps/api/src/visits/visits.controller.ts`, `apps/api/src/visits/visits.service.ts`, `apps/api/src/visits/visit.projections.ts` | Explicit queue, history and mutation shapes with a conditional clinical narrative.                                                        |
| Workflows             | `apps/api/src/workflows/workflows.module.ts`, `apps/api/src/workflows/workflows.service.ts`                                     | Independent chart enforcement, projected admission, bed, patient, care, lab, prescription and amendment records.                          |
| Operations and portal | `apps/api/src/operations/operations.service.ts`, `apps/api/src/operations/operations.projections.ts`                            | Projects patient-related department responses and checks patient linkage, archive status and active session in the portal queries.        |
| Web consumers         | `apps/web/src/app/page.tsx`, `apps/web/src/app/patient-record.tsx`, `apps/web/src/app/inpatient.tsx`                            | Chart gate and optional fields. Reception keeps administrative history and submits demographics without touching omitted clinical values. |
| Verification          | `apps/api/scripts/verify-access.cjs`, `apps/api/test/confidentiality.test.cjs`, `apps/api/test/operations.test.cjs`             | Defensive live assertions, service projections, and stronger portal query expectations.                                                   |

Touched legacy files were formatted to meet the existing fingerprint-based gate. The formatter exceptions file, dependency lockfile, database schema, migrations, workspace configuration and existing CI workflow were preserved. The Postman CLI session had no authenticated workspace and no repository contract collection. Consumer discovery used the in-repo frontend and tests, and repeatable live checks use the existing CI-invoked verifier.

## Synthetic response examples

The first example is a source-derived illustration of the former field set. It is not a recorded pre-fix HTTP response. The second illustrates the receptionist response contract after projection.

```json
{
  "id": "synthetic-patient-id",
  "patientNumber": "P-100",
  "firstName": "Synthetic",
  "allergies": "SYNTHETIC-PRIVATE-ALLERGY",
  "medicalAlerts": "SYNTHETIC-PRIVATE-ALERT",
  "visits": [
    {
      "visitNumber": "V-100",
      "status": "REGISTERED",
      "reason": "SYNTHETIC-PRIVATE-REASON"
    }
  ]
}
```

```json
{
  "id": "synthetic-patient-id",
  "patientNumber": "P-100",
  "firstName": "Synthetic",
  "visits": [
    {
      "visitNumber": "V-100",
      "status": "REGISTERED"
    }
  ]
}
```

Both examples omit unrelated administrative fields for readability. The live verifier checks the full post-fix response keys. A receptionist now receives 403 from the chart route, and an authorized chart response preserves clinical fields inside its own permission boundary.
