# Secret and encryption-key recovery

Use the approved secrets inventory to track custodian, access process, rotation date and recovery procedure without storing values or retrieval tokens in this repository.

| Secret                                             | Recovery action                                                                                                                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL role and Redis ACL credentials          | Provision independent credentials and verify restrictive grants before connecting the recovered services.                                                                          |
| Session signing material                           | Rotate for a clean-session cutover when security and clinic owners approve.                                                                                                        |
| MFA and encrypted outbox keys                      | Retrieve the matching key versions before decrypting restored data. Preserve old versions for retained recovery points and rotate via a separately tested compatibility procedure. |
| M-Pesa and SMTP credentials                        | Keep integrations disabled until reconciliation and operational sign-off. Restore approved credentials independently.                                                              |
| Backup private key and restore receipt signing key | Use separated custody for decryption and independent evidence. The backup timer receives the public recipient key only. Retain required historical decrypt keys.                   |
| TLS key and registry read credential               | Recover or reissue under approved access. Confirm domain, certificate and digest before traffic.                                                                                   |

The synthetic rehearsal exercised real MFA and outbox application cryptography on restored ciphertext and rejected incorrect key material. It also decrypted an actual backup with the matching recovery key and rejected wrong and missing key contexts. Organization owners still need to approve custody locations and conduct a retrieval drill. Incident response should preserve known-good evidence and establish whether affected keys need revocation, rotation or historic retention.
