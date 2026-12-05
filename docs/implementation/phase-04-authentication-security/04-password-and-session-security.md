# Password and session security

New passwords use 15 to 128 Unicode code points after NFC normalization. Spaces are supported. Common passwords are blocked with a local list from [SecLists](https://github.com/danielmiessler/SecLists/blob/master/Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt). Password handlers share validation across bootstrap, setup, activation, reset and authenticated password changes.

New hashes are versioned scrypt with per-password 16-byte salts, 32-byte output and N=32768, r=8, p=3. Existing bcrypt hashes are verified within their original 72-byte limit and converted upon successful login. See the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

Session cookies are HttpOnly, SameSite=Strict, host-only, scoped to `/api/v1` and Secure in production. Sessions expire in 15 minutes. Login creates a fresh JWT and the guard rereads live roles, account status and session version. Logout, password changes and resets revoke sessions for the account. Credential changes require the current password or a consumed reset proof. Authentication state remains in memory. The previous optional remembered sign-in email is the only persistent sign-in convenience value.

## Phase 4A session usability revision

New sessions have a 30-minute default inactivity window and an eight-hour absolute lifetime. Set `CMS_SESSION_IDLE_MINUTES` from 5 to 120. A trusted browser-origin API request can renew the signed cookie after one minute, subject to the original sign-in time. Inactivity is measured from qualifying API requests. Typing without making an API request leaves the existing expiry in place. Temporary setup and pre-change cookies keep their original expiry and do not renew.

Renewal repeats account, session-version, current-role, portal-ownership and privileged MFA checks. An account-wide session version makes ordinary logout revoke all devices. This favors shared-workstation safety and simple revocation but requires reauthentication on other devices. Password reset, password change and account deactivation continue to invalidate existing sessions.
