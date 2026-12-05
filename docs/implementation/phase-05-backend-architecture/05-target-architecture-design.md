# Target architecture

```mermaid
flowchart TD
  App[AppModule] --> Operations[OperationsModule]
  App --> Workflows[WorkflowsModule]
  App --> Existing[Auth, Patients, Visits, M-Pesa, Health]
  Operations --> Domain[Care and labs, medication stock, billing, appointments, portal, reports]
  Operations --> Employees[EmployeesModule]
  Operations --> Audit[AuditedTransactionModule]
  Workflows --> Audit
  Employees --> Audit
  Employees --> Auth[AuthModule account email]
  Audit --> Prisma[PrismaModule]
  Domain --> Prisma
  Workflows --> Prisma
```

The Operations controller owns routing and input binding. The directory dispatch retains the existing dynamic area route and applies the existing read authorization before domain queries. Services own writes and their business rules. Care and laboratory stay together because they share encounter context and amendment projections. Pharmacy and inventory remain together because dispensing consumes stock within one transaction. Billing owns invoices, manual payments and expenses. Portal and reports independently assemble distinct read models. The workflow service continues to coordinate admissions, chart access, amendments and reversal across existing routes.

Domain-local DTOs and projections follow the owning provider. Shared backend helpers are limited to list query construction, audited transactions, authorization checks and the typed open-visit rule. No additional workspace or external abstraction was introduced. The existing Markdown inventory documents the contract without adding Swagger delivery or a production documentation endpoint.
