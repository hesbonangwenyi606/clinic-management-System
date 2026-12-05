# Phase 5 implementation

- Extracted domain services, DTOs and selects from the operations aggregate. Split the HTTP controller from module registration.
- Moved the serializable audited transaction implementation into a shared backend provider and gave workflows a direct dependency on it. Kept the visit-state check tied to the caller’s Prisma transaction.
- Retained the static and dynamic route registration order. Improved unknown-area handling for inherited property names. No legitimate contract has a planned change.
- Retargeted the existing fixtures to the real providers and added route metadata and malformed-directory tests. The test fixture only composes providers for pre-existing service tests. Runtime dependencies use Nest injection.

## Backend change inventory

- `apps/api/src/appointments/appointments.dto.ts`
- `apps/api/src/appointments/appointments.projections.ts`
- `apps/api/src/appointments/appointments.service.ts`
- `apps/api/src/auth/operations-access.ts`
- `apps/api/src/billing/billing-operations.dto.ts`
- `apps/api/src/billing/billing-operations.projections.ts`
- `apps/api/src/billing/billing-operations.service.ts`
- `apps/api/src/care/encounter-care.dto.ts`
- `apps/api/src/care/encounter-care.projections.ts`
- `apps/api/src/care/encounter-care.service.ts`
- `apps/api/src/common/operation-list-query.ts`
- `apps/api/src/employees/employees.dto.ts`
- `apps/api/src/employees/employees.module.ts`
- `apps/api/src/employees/employees.service.ts`
- `apps/api/src/inventory/medication-stock.dto.ts`
- `apps/api/src/inventory/medication-stock.projections.ts`
- `apps/api/src/inventory/medication-stock.service.ts`
- `apps/api/src/operations/operations-directory.service.ts`
- `apps/api/src/operations/operations.controller.ts`
- `apps/api/src/operations/operations.dto.ts`
- `apps/api/src/operations/operations.module.ts`
- `apps/api/src/operations/operations.projections.ts`
- `apps/api/src/operations/operations.service.ts`
- `apps/api/src/portal/patient-portal.service.ts`
- `apps/api/src/prisma/audited-transaction.service.ts`
- `apps/api/src/reports/operational-reports.service.ts`
- `apps/api/src/visits/open-visit.ts`
- `apps/api/src/visits/visit.projections.ts`
- `apps/api/src/workflows/workflows.module.ts`
- `apps/api/src/workflows/workflows.service.ts`
- `apps/api/test/confidentiality.test.cjs`
- `apps/api/test/database-integrity.integration.cjs`
- `apps/api/test/extended.integration.cjs`
- `apps/api/test/operations-contract.test.cjs`
- `apps/api/test/operations-fixture.cjs`
- `apps/api/test/operations.test.cjs`
- `apps/api/test/security-workflows.test.cjs`
- `apps/api/test/workflow.integration.cjs`
