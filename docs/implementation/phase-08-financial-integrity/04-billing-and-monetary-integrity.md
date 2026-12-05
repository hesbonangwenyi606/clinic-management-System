# Billing and monetary integrity

Invoices are single charges with a staff-entered description and positive integer `amountCents`. The API validates 1 through 1,000,000,000 minor units and an accessible open visit. Patient identity comes from the visit relation. There is no client subtotal or independent line-item input. Consultation invoices instead use the server fee snapshot multiplied by 100.

Current balance is invoice amount minus non-reversed payment amounts. Zero balance implies fully paid, a smaller positive balance implies partial payment, and the original balance implies unpaid. There is no independent invoice status or cancellation endpoint. Overpayment returns HTTP 409 with the stored invoice unchanged. Existing invoice and expense endpoints are create-only. Distinct invoices for the same visit remain possible.

Cash, bank-recorded and M-Pesa-recorded payments use unique references. Manual M-Pesa references are normalized for future writes. Checkout verification remains consultation-only.

Existing PostgreSQL constraints enforce positive invoices and payments, and expense migrations constrain expense money. The API caps each amount below the PostgreSQL signed integer limit. The synthetic suite verifies representative sums and period boundaries. Aggregate volumes approaching JavaScript’s safe integer limit were outside this fixture.
