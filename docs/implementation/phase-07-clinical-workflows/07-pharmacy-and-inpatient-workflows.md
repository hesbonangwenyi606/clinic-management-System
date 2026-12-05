# Pharmacy and inpatient workflows

Stock availability and expiry are validated at both prescribing and dispensing. The existing serializable audited transaction ties dispensing to deduction and stock movement. No partial dispensing, substitution, inventory rewrite or automatic clinical decision was introduced.

Inpatient actions retain serializable bed availability and admission locking. Ordinary terminal visit transitions check for an active admission. Transfer and discharge drafts survive refreshes while their record remains in the queue. Local pending protection prevents double submission and state conflicts refresh bed availability.
