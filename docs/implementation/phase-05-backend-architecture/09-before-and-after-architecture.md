# Before and after architecture

| Measure                        | Baseline | Final |
| ------------------------------ | -------- | ----- |
| TypeScript files               | 50       | 70    |
| Source lines                   | 7259     | 7572  |
| Nest modules                   | 8        | 10    |
| Controllers                    | 7        | 7     |
| Injectable non-guard providers | 8        | 16    |
| DTO files                      | 10       | 14    |
| Relative source import edges   | 127      | 206   |
| HTTP registrations             | 72       | 72    |

The relative import graph had zero detected cycles in both snapshots. It counts direct relative imports and re-exports in API source. Dependencies now point to explicit services, DTOs, projections and a smaller transaction capability. Extra declarations and imports increase total lines while reducing mixed-domain ownership.

| Ten largest files at baseline      | Lines | Ten largest files after extraction       | Lines |
| ---------------------------------- | ----- | ---------------------------------------- | ----- |
| `operations/operations.service.ts` | 1558  | `auth/common-passwords.ts`               | 1505  |
| `auth/common-passwords.ts`         | 1505  | `employees/employees.service.ts`         | 597   |
| `auth/auth.service.ts`             | 476   | `auth/auth.service.ts`                   | 476   |
| `workflows/workflows.service.ts`   | 441   | `workflows/workflows.service.ts`         | 428   |
| `patients/patients.service.ts`     | 405   | `patients/patients.service.ts`           | 405   |
| `visits/visits.service.ts`         | 366   | `visits/visits.service.ts`               | 366   |
| `auth/account-email.service.ts`    | 300   | `reports/operational-reports.service.ts` | 318   |
| `operations/operations.dto.ts`     | 262   | `auth/account-email.service.ts`          | 300   |
| `operations/operations.module.ts`  | 231   | `operations/operations.controller.ts`    | 253   |
| `mpesa/mpesa.module.ts`            | 195   | `mpesa/mpesa.module.ts`                  | 195   |

The 1,558-line OperationsService was removed. Its replacements comprise EmployeesService (597), OperationalReportsService (318), EncounterCareService (169), MedicationStockService (165), PatientPortalService (126), BillingOperationsService (108), AppointmentsService (89) and OperationsDirectoryService (59). The 1,505-line password data file remains legitimate blocklist data.
