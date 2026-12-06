# Patient data rights and exports

The Phase 8A API exposed patient portal information through account ownership and had no staff-mediated patient-specific download or request register. The existing financial CSV and patient-flow PDF are aggregate report functions. The portal route never accepts a patient identifier from its caller.

## Contract

Only users holding the existing `audit.read` capability may use the following routes. Staff sign-in and the existing session protections apply. Request and patient identifiers are UUIDs. Patient selection uses the authorized patient directory. A complete administrative record remains available to authorized staff under existing access policies.

| Method and path under /api/v1       | Purpose                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET /privacy/patients/:id/export    | Generate a single selected patient's JSON copy in memory. Optional inclusive start and exclusive end timestamps bound the visit and appointment scope. |
| GET /privacy/patients/:id/requests  | List the selected patient's recent requests, with bounded pagination.                                                                                  |
| POST /privacy/patients/:id/requests | Open a request for access, a copy, correction, restriction or erasure.                                                                                 |
| PATCH /privacy/requests/:id         | Record review, identity verification and resolution in the request register.                                                                           |

The export release scope contains administrative identity and contact information, appointments, visit summaries, finalized laboratory results and amendments, prescriptions, and posted invoices and receipts. It excludes clinical care notes and their amendments, draft laboratory results, credentials, raw provider evidence, internal payment correction reasons, and third-party contact fields. A request for a broader copy requires a separate authorized review under the clinic release policy. The service rejects oversized copies with instructions to narrow the scope. The server records successful generation before releasing the data. The browser may download the response instead of saving any copy on the server.

Request categories capture the purpose. The register records the receiving employee, responsible reviewer, verification status and time, review outcome, and server timestamps. Completion requires verified identity and a bounded resolution summary. Recording a request or resolving a case has no effect on the original records, clinical amendments, financial history or record availability.

## Draft secure delivery procedure

1. Identify the requester and confirm their identity and authority using the clinic's approved procedure. Record the verification outcome without uploading identity documents or entering identification numbers in the register.
2. Locate the patient in the existing directory. Check the request and any applicable restriction or legal hold with the clinic privacy lead.
3. Generate the available patient-specific copy on an approved workstation. Inspect the fields and date range. Use the clinic's approved release procedure for any additional material.
4. Deliver in person or using an approved secure channel after independently checking the recipient. Preserve a delivery reference in the request resolution summary. Remove workstation copies according to the clinic's approved retention procedure.
5. Handle corrections through the existing administrative or clinical amendment pathway. Route restriction and erasure requests to the privacy lead for assessment of retention obligations and legal holds. Record the decision and communicate it through the clinic's approved procedure.
