# Frontend architecture audit

WEB-01 remains applicable. The root component owned route state, identity, patient search, visit lists, consultation payment, and rendering across all employee work areas. Browser history could not recover a department selected in memory. Existing department and portal components had clear responsibilities worth retaining.

Laboratory and appointment work areas sent an empty `status` value for All statuses. Their providers interpreted the value as an exact status filter. The laboratory symptom was observed in the baseline browser. The appointment cause was confirmed from the request builder and provider; there was no independent pre-change appointment browser run.

Reception-alert and consultation-status polling runs every five seconds when relevant. The session middleware previously considered those requests trusted activity when they came from the configured origin. The frontend also fetched dashboard and desk datasets for views with independent data requirements.

The extended browser exercise found that demographic edits for existing patients with no patient action failed native form validation without a request to NestJS. The edit form now permits the existing blank value. Registration and edits of records with an assigned action continue to require an action.
