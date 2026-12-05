# Phase 4A final review and container closeout

## Source review

Reviewed all 12 Phase 4 reports against the backend authentication, Prisma migration, development overlay and regression fixtures. The worktree remained on `charles-dev-changes` at `c62b3f30fd8b86df7afed759dee3384ff186faef` with the pre-existing Phase 4 work unstaged.

- New credentials use Node scrypt with 16 random salt bytes, N=32768, r=8, p=3 and a 64 MiB per-operation memory ceiling. Passwords use NFC normalization and the local common-password blocklist. Legacy bcrypt verification preserves its 72-byte boundary and upgrades only after successful authentication. Assisted setup uses a strong random credential, atomic first claim and expiration.
- Email links use a trusted configured application origin, 32 random bytes and digest-only storage. Purpose, recipient, account version, expiry and current account state are checked. Inbox delivery happens outside transactions. Public requests have generic responses and safe logs.
- Privileged roles, including additional assignments, require TOTP or recovery proof. Challenges are purpose-bound and single-use. TOTP uses authenticated encryption with a dedicated key and account binding, and the API protects accepted steps and recovery codes from reuse.
- Exact trusted origins protect browser mutations. Cookie handling remains host-only, HttpOnly and SameSite Strict, with Secure in production. Local and network throttles retain their current scope.
- The schema has 26 migrations. All 25 historical SQL files and the Phase 4 migration remain unchanged during this review. The Phase 4 migration preserves permanent hashes, role and patient linkage, expires outstanding weak setup credentials and leaves legacy verification unset. Existing accounts sign in with their permanent credentials and can verify the address before using recovery. The transaction, lock timeout, token primary key and unique digest match the lifecycle. Fresh deployment was rerun. The existing-data and transactional failure evidence is retained from Phase 4.

## Session behavior

The original 15-minute JWT and cookie lifetime was absolute, so active employees could be signed out mid-work. The API now renews eligible sessions on trusted browser API activity with a 30-minute default and an eight-hour absolute cap. The idle window is configurable from 5 to 120 minutes. Renewal follows database account, version, role, portal ownership and MFA validation. Legacy and assisted credentials retain their original expiration. Logout, password changes and resets revoke every session for that account. Device-specific logout would require independent session identifiers and revocation state, which was deferred.

The timed HTTP fixture ages a real application-issued test credential past the old cutoff and verifies renewal, the exact absolute deadline, rejection when expired, no renewal from a foreign origin, MFA-gated role changes, deactivation and logout. The test uses signed synthetic timestamps to exercise the boundary without waiting 15 minutes of wall time.

## Docker storage and development email

The shared Docker daemon uses `/var/lib/docker`. Its filesystem had 63 MiB available at initial inspection and uses dynamically allocated inodes. The temporary prior verification directories held only about 244 KiB on a separate tmpfs. Shared BuildKit reported 14.73 GB cached. No shared cache, volumes, images or containers were pruned. An isolated rootless Docker 29.9.2 daemon was started with its own overlayfs data root on the tmpfs. The ordinary Dockerfile and Compose definitions were kept. The first rootless build with kernel overlayfs hit a Debian package unpack error with an invalid cross-device link. The retry used fuse-overlayfs on a new isolated Docker data root. After files disappeared from the initial scratch area before Compose startup, the final build and runtime verification used a dedicated rootless daemon on /dev/shm. No persistent daemon configuration changed.

The digest-pinned Mailpit overlay remains development-only. It binds SMTP and the inbox to loopback. The API uses `mailpit:1025` inside Compose, with host development using `localhost:1025`. The overlay sets no relay or outbound forwarding. Production rejects capture settings and requires TLS SMTP and an HTTPS application URL.

## Normal Docker builds

Ran `docker compose -p cms4a-auth-check --env-file <test-env> -f compose.yaml -f compose.mail.yaml -f <test-override> build <target>` for each target. The temporary override reserved independent loopback ports and a disposable PostgreSQL database. The successful build used the unchanged Dockerfile and a warmed cache on the isolated daemon.

| Target    | Duration | Exit | Image size          | Configured user |
| --------- | -------- | ---- | ------------------- | --------------- |
| API       | 5m 2.9s  | 0    | 478,603,402 bytes   | node            |
| Web       | 1m 0.0s  | 0    | 419,941,363 bytes   | node            |
| Migration | 1m 20.0s | 0    | 1,089,653,976 bytes | node            |

## Isolated Compose and containerized authentication

The full `cms4a-auth-check` project ran from the built images and two existing Compose files, with a temporary override for the test database, credentials and loopback ports. Before starting the migration service, verified the two database targets and queried `current_database()` on PostgreSQL. PostgreSQL ran as version 16 against `cms4a_compose_test` with `CMS_TEST_DATABASE=true` and a separate named volume. No live payment credentials or outbound SMTP were configured.

| Service or check         | Result                                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL and migration | Database healthy. Migration container exited 0. PostgreSQL recorded all 26 migrations successfully.                                                                          |
| API and web              | API readiness returned ready. Compiled web served the login page. Both processes ran as UID 1000.                                                                            |
| Mailpit                  | Inbox healthy and captured real SMTP messages from the API. The exact digest-pinned image from the overlay was loaded and tagged locally in the isolated legacy image store. |
| Chromium lifecycle       | Six scenarios passed in 23.4s.                                                                                                                                               |
| Shutdown                 | API, web, migration, PostgreSQL and Mailpit each exited 0 without OOM. Compose removed the disposable volume and network.                                                    |

Chromium exercised administrator sign-in and MFA enrollment and challenge, employee provisioning, a delivered invitation and activation, employee dashboard access, verification, forgot-password and the delivered reset link, old-password rejection, new-password acceptance, password change and logout. The verifier presented the old cookie again and got 401. A patient activated via delivered email, read their own portal and was denied access to another patient.

## Dependency verification

`pnpm audit --json` now reports six findings, one high and five moderate. The previous five remain. The latest added advisory is GHSA-c6wh-w8c3-cv3g on the existing Nest CLI Glob path. The production-only audit still reports one, GHSA-ggr8-5vv4-36mx in Prisma configuration. The API runtime image contains deepmerge-ts 7.1.5. No public runtime path using untrusted structured configuration was identified. Complete fixes require targeted compatibility review of supported upstream upgrades. See the [dependency report](07-dependency-security-remediation.md).

## Production acceptance

Production SMTP and TLS, trusted proxy settings, MFA key custody and administrator recovery procedures remain release requirements. Phase 4 hosted CI remains pending developer review and a committed revision.
