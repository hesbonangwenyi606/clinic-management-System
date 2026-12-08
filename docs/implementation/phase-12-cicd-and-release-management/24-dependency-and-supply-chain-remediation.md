# Dependency and supply-chain remediation

The advisory `GHSA-ggr8-5vv4-36mx` for `deepmerge-ts@7.1.5` remains an unapproved release blocker. No broad Prisma upgrade or unverified major-version override was introduced. The release audit remains fail-closed. A fresh `pnpm audit --prod --audit-level high` attempt failed before receiving audit data because DNS resolution for `registry.npmjs.org` returned `EAI_AGAIN`; therefore historical advisory details could not be independently refreshed in this session.

The SHA-pinned action references remain intact. Upstream object existence could not be independently checked because GitHub API access was unavailable. `actionlint` was unavailable and Go was not configured, so only YAML parsing, Prettier, and local workflow-source review were performed. These are not equivalent to actionlint or hosted Actions execution.

Release version validation now rejects invalid SemVer prerelease numeric identifiers with leading zeroes and malformed empty identifiers. Focused release manifest tests cover these cases. Trivy image scans completed against all three existing actual images with no secret-pattern hits; the high and critical vulnerability findings remain unapproved release blockers rather than being suppressed.
