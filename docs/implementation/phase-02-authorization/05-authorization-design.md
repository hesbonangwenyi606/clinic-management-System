# Authorization design

Authenticated API calls resolve current account roles from the server-side session. Backend guards enforce route permissions and the chart service enforces its own access check before querying an encounter. `visits.chart` uses the administrator and clinician roles already responsible for clinical workflow. Department reads retain the existing independent grants. Additional assigned roles grant the union of their permissions. Menu visibility does not supply grants.

## Response boundaries

- Administrative patient list, detail and mutations use field allowlists. The patient visit list identifies encounters. Authorized clinical roles may receive visit reason. Payment totals still require the invoice-read grant. The existing medical alert editor receives its stored value only when both chart and patient-edit permissions are present.
- Visit queues and mutations return operational fields and a narrow patient identity when needed. A chart-authorized queue may include the visit reason. Workflow history returns transition metadata. Any clinical history note is independently gated by chart authorization.
- Charts use explicit patient, care, lab, prescription and inpatient selections. Care departments are selected from the caller’s existing permissions. Stock, people and other nested relations are limited to fields consumed by the clinical workflow.
- Admission records distinguish bed, clinician and visit routing from discharge narratives and admission event details. Department responses include scoped operational context. Mutation projections return the result needed by the workflow.
- The patient portal binds its query to the current linked, active patient account and an unarchived patient record. Finalized results and the established patient-facing response shape remain bounded to that owner. Release of amendment rationale remains an owner decision.

The established service-wide `Cache-Control: no-store` header and corresponding web fetch setting continue protecting response caching. The frontend requests charts only for its chart-enabled view and consumes omitted fields as optional. Navigation and client-side filtering are outside the enforcement path.

Staff access within each role retains the existing single-clinic encounter scope. The phase does not infer a relationship from authorship, bed assignment or clinician assignment. Clinical ownership decisions and remaining scope limits are recorded in the [policy decisions](09-clinical-policy-decisions.md).

The final closeout applies the existing chart and patient-update grants to changes to stored allergies and medical alerts. Supplying either field on an administrative-only PATCH returns 403 before the service opens a transaction. Omitted fields are left intact. Patient-reported safety intake through registration remains available.
