const { AccountEmailService } = require('../dist/auth/account-email.service');
const {
  AuditedTransaction,
} = require('../dist/prisma/audited-transaction.service');
const { allowOperation } = require('../dist/auth/operations-access');
const { openVisit } = require('../dist/visits/open-visit');
const {
  OperationsDirectoryService,
} = require('../dist/operations/operations-directory.service');
const { EncounterCareService } = require('../dist/care/encounter-care.service');
const {
  MedicationStockService,
} = require('../dist/inventory/medication-stock.service');
const {
  BillingOperationsService,
} = require('../dist/billing/billing-operations.service');
const {
  AppointmentsService,
} = require('../dist/appointments/appointments.service');
const { EmployeesService } = require('../dist/employees/employees.service');
const {
  PatientPortalService,
} = require('../dist/portal/patient-portal.service');
const {
  OperationalReportsService,
} = require('../dist/reports/operational-reports.service');

// Retain the existing test entry points while exercising the real extracted providers.
function operationsFixture(db) {
  const audit = new AuditedTransaction(db);
  const care = new EncounterCareService(db, audit);
  const inventory = new MedicationStockService(db, audit);
  const billing = new BillingOperationsService(db, audit);
  const appointments = new AppointmentsService(db, audit);
  const employees = new EmployeesService(
    db,
    audit,
    new AccountEmailService(db),
  );
  const portal = new PatientPortalService(db);
  const reports = new OperationalReportsService(db);
  const directory = new OperationsDirectoryService(
    db,
    care,
    inventory,
    billing,
    appointments,
    employees,
  );

  const combined = { audit, allow: allowOperation, openVisit };
  for (const provider of [
    care,
    inventory,
    billing,
    appointments,
    employees,
    portal,
    reports,
    directory,
  ]) {
    for (const name of Object.getOwnPropertyNames(
      Object.getPrototypeOf(provider),
    )) {
      if (name !== 'constructor')
        combined[name] = provider[name].bind(provider);
    }
  }
  return combined;
}

module.exports = { operationsFixture };
