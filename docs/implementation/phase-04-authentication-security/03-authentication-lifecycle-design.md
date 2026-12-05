# Authentication lifecycle design

An administrator provisions an employee or selects the existing patient record for a portal account. The invitation establishes the password and proves mailbox control. Accounts awaiting activation cannot sign in. Assisted onboarding is an explicit administrator action and returns a generated credential once for trusted handoff. That credential establishes a restricted setup session once and expires in 30 minutes.

A verified address is eligible for recovery. Historic accounts retain password access and can request mailbox verification. An administrator's update to an existing address stages a pending value, which replaces the old address on successful proof. Existing addresses stay usable until verification completes. Correcting the address of an unactivated account invalidates the old invitation and sends a fresh invitation to the corrected address.

Invitations expire in 24 hours. Verification and recovery expire in 30 minutes. Every 32-byte random link is stored as a SHA-256 digest bound to account, purpose, email and session version. A replacement of the same purpose supersedes the old link. The link uses a configured origin and a fragment, which the web app removes from navigation history after reading. Consumption, account update and audit write share a transaction. A reset does not create a session.

Recovery and resend responses are generic. SMTP runs outside transactions and errors omit recipient, token, password and message body. An undelivered message can be replaced by requesting another link.
