BEGIN;

DO $$
BEGIN
  IF session_user <> 'cms_migrator' OR current_user <> 'cms_schema_owner' THEN
    RAISE EXCEPTION 'Runtime grants require the configured migrator session and schema owner role.';
  END IF;
END $$;

-- Future migrations require an explicit matrix entry before runtime access is granted.
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner
  REVOKE ALL ON TABLES FROM PUBLIC, cms_api, cms_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner
  REVOKE ALL ON SEQUENCES FROM PUBLIC, cms_api, cms_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, cms_api, cms_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, cms_api, cms_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, cms_api, cms_worker;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_schema_owner IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, cms_api, cms_worker;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, cms_api, cms_worker;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, cms_api, cms_worker;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, cms_api, cms_worker;

-- Clear direct column grants from prior manual configurations too.
DO $reset$
DECLARE
  revoke_statement text;
BEGIN
  FOR revoke_statement IN
    SELECT format(
      'REVOKE ALL (%s) ON TABLE %I.%I FROM PUBLIC, cms_api, cms_worker',
      string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum), n.nspname, c.relname
    )
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
      AND a.attnum > 0 AND NOT a.attisdropped
    GROUP BY n.nspname, c.relname
    HAVING bool_or(a.attacl IS NOT NULL)
  LOOP
    EXECUTE revoke_statement;
  END LOOP;
END
$reset$;

GRANT SELECT, INSERT, DELETE ON
  "User", "AuthEmailToken", "Patient", "Visit", "RoleMenuDefault", "WorkspaceMenuDefault"
  TO cms_api;
GRANT SELECT, INSERT ON
  "CareEntry", "StockMovement", "Invoice", "Payment", "PaymentReversal",
  "WorkflowEvent", "Expense", "Bed", "AdmissionEvent", "RecordAmendment", "AuditLog",
  "LabOrder", "Prescription", "StockItem", "Appointment", "Admission",
  "MpesaAttempt", "MpesaReview", "PrivacyRequest"
  TO cms_api;
GRANT INSERT ON "AuthEmailOutbox" TO cms_api;

-- User.id is referenced by AuditLog ON UPDATE CASCADE. Keep all identity keys
-- out of the update grants, even where the API can edit the record.
GRANT UPDATE (
  "patientId", email, "sessionVersion", "passwordHash", "emailVerifiedAt",
  "pendingEmail", "invitationPending", "mfaSecret", "mfaEnrolledAt",
  "mfaChallengeHash", "mfaLastStep", "mfaRecoveryHashes",
  "temporaryPasswordExpiresAt", "temporaryPasswordClaimedAt",
  "temporaryPasswordFailures", "profilePhoto", "firstName", "lastName",
  role, "additionalRoles", "employeeIdNumber", "employeeContact", "menuItems",
  active, "updatedAt"
) ON "User" TO cms_api;
GRANT UPDATE (digest, email, "sessionVersion", "expiresAt") ON "AuthEmailToken" TO cms_api, cms_worker;
GRANT UPDATE ("menuItems") ON "RoleMenuDefault" TO cms_api;
GRANT UPDATE ("menuItems", labels, shortcuts) ON "WorkspaceMenuDefault" TO cms_api;
GRANT UPDATE (
  "idNumber", "firstName", "lastName", "dateOfBirth", age, gender, phone,
  email, address, "emergencyContact", "nextOfKin", allergies, "patientAction",
  "medicalAlerts", "archivedAt", "updatedAt"
) ON "Patient" TO cms_api;
GRANT UPDATE (type, reason, status, "currentDepartment", "archivedAt", "updatedAt") ON "Visit" TO cms_api;
GRANT UPDATE (result, status, "resultedBy", "resultedAt") ON "LabOrder" TO cms_api;
GRANT UPDATE ("dispensedBy", "dispensedAt") ON "Prescription" TO cms_api;
GRANT UPDATE (quantity) ON "StockItem" TO cms_api;
GRANT UPDATE (status) ON "Appointment" TO cms_api;
GRANT UPDATE ("bedId", "dischargedAt", "dischargeSummary") ON "Admission" TO cms_api;
GRANT UPDATE (
  status, "reviewedById", "identityVerifiedAt", "resolutionSummary", "completedAt", "updatedAt"
) ON "PrivacyRequest" TO cms_api;
GRANT UPDATE ("attemptId") ON "MpesaReview" TO cms_api;
GRANT UPDATE (
  "checkoutId", "exceptionReceipt", "exceptionReceivedCents",
  "reviewedEvidenceId", "callbackResultCode", "callbackReceipt"
) ON "MpesaAttempt" TO cms_api;
GRANT UPDATE (
  "invoiceId", "pendingPatient", "reconciliationIssue", "providerVerifiedAt", status, message, "updatedAt"
) ON "MpesaAttempt" TO cms_api, cms_worker;
GRANT UPDATE ("reconciliationAfter") ON "MpesaAttempt" TO cms_worker;

GRANT SELECT, INSERT, DELETE ON "AuthEmailOutbox" TO cms_worker;
GRANT UPDATE ("availableAt", attempts, "claimId", "finishedAt", failed, sealed) ON "AuthEmailOutbox" TO cms_worker;
GRANT SELECT, INSERT ON "AuthEmailToken" TO cms_worker;
GRANT SELECT (
  id, email, "pendingEmail", "sessionVersion", "invitationPending", "emailVerifiedAt", active, "patientId"
) ON "User" TO cms_worker;
GRANT SELECT ON "MpesaAttempt", "MpesaReview", "PaymentReversal" TO cms_worker;
GRANT SELECT, INSERT ON "Patient", "Visit", "WorkflowEvent", "Invoice", "Payment" TO cms_worker;
GRANT INSERT ON "AuditLog" TO cms_worker;
GRANT SELECT (id) ON "AuditLog" TO cms_worker;

GRANT USAGE ON SEQUENCE patient_number_seq, visit_number_seq TO cms_api, cms_worker;

COMMIT;
