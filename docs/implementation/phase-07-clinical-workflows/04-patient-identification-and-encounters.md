# Identification and encounters

The receiver of the existing directory response gets an administrative projection. The registration form compares normalized first and last names and suppresses candidates with contradictory recorded dates of birth. It shows up to five patient numbers and available dates of birth for verification. The first 100 directory results are checked and an incomplete or unavailable check is explicit. Name similarity always requires staff review. The warning is advisory and does not prevent legitimately distinct people from being registered.

Date of birth is optional and uses the existing accepted request field. Existing age, optional identification and demographic-edit behavior remain. The payment path is unchanged. No merge, auto-link, new mandatory identifiers or same-day visit prohibition was added.

The shared transition table remains authoritative with service-level preconditions. ADMITTED requires the dedicated bed-assignment transaction. The generic UI only offers its supported status actions.

## Generic transition inventory

| Starting state          | Destinations offered to administrators and clinicians by the generic path                 |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| REGISTERED              | WAITING, IN_PROGRESS, CANCELLED                                                           |
| WAITING                 | IN_PROGRESS, REFERRED, CANCELLED                                                          |
| IN_PROGRESS             | WAITING, REFERRED, UNDER_OBSERVATION, COMPLETED, DISCHARGED                               |
| REFERRED                | WAITING, IN_PROGRESS, CANCELLED                                                           |
| ADMITTED                | IN_PROGRESS, UNDER_OBSERVATION, COMPLETED, DISCHARGED, subject to active-admission checks |
| UNDER_OBSERVATION       | IN_PROGRESS, COMPLETED, DISCHARGED, subject to active-admission checks                    |
| COMPLETED               | DISCHARGED                                                                                |
| DISCHARGED or CANCELLED | None                                                                                      |

Attendants have only allowed WAITING and IN_PROGRESS transitions. Recovery nurses have only allowed IN_PROGRESS and UNDER_OBSERVATION transitions. Additive roles retain the union of grants. The service rejects archived visits, unauthorized transitions and terminal states while an admission remains active. The visit compare-and-set, workflow event and actor audit entry use one transaction. Dedicated admission can promote an eligible outpatient visit while assigning its bed and clinician.
