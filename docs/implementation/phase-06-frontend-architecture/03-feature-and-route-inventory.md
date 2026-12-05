# Feature and route inventory

| URL                                         | Existing work retained                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                         | Sign-in, invitation and verification, reset, MFA enrollment and challenge                                                               |
| `/dashboard`                                | Role-specific metrics, queues, reports and selected shortcuts                                                                           |
| `/patients`, `/visits`                      | Registration and consultation payment, demographic editing and archive, administrative history, visit creation and workflow transitions |
| `/triage`, `/clinical`                      | Existing care forms and clinical chart, laboratory requests, prescribing and amendment actions                                          |
| `/laboratory`                               | Requested and resulted records, result entry, finalization and amendments                                                               |
| `/pharmacy`, `/prescriptions`, `/inventory` | Stock, prescription, dispensing, inventory movements and existing procurement actions                                                   |
| `/admissions`                               | Bed list, admission, transfer, discharge and history                                                                                    |
| `/recovery`, `/catering`                    | Existing department care forms, histories and permissions                                                                               |
| `/appointments`                             | Existing booking form and appointment status actions                                                                                    |
| `/billing`, `/accounting`                   | Invoices, payments, reversals, expenses and summaries                                                                                   |
| `/employees`                                | Provisioning, additive roles, access settings, invitation resend and assisted setup                                                     |
| `/reports`, `/audit`                        | Authorized operational and accounting reports, existing exports and audit listing                                                       |
| `/portal`                                   | Own profile, visits, released results, medications, appointments, charges and receipts                                                  |

Navigation uses shared access grants and honors supported menu settings. NestJS continues to authorize every request and project response fields. The Phase 5 API inventory records the API mappings, grants and payloads. The patient and visit detail views still open inside their work area.
