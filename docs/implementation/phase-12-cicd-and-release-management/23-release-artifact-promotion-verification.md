# Release artifact promotion remediation

Release eligibility now depends on the reusable source-security workflow in addition to engineering, integration and browser jobs. The release tag check uses the shared strict SemVer parser. The release manifest is created, attested, structurally validated and authenticated before the SemVer aliases are applied. Promotion continues to apply aliases to the same digest references; it does not rebuild.

The build script still pushes the immutable SHA candidate tags before image scans. No image was published in this session. GHCR package privacy and cleanup policy remain owner-controlled external settings; digest-tagged candidates in the production package namespace are not accepted as a local quarantine implementation. Actual candidate image runtime verification through production Compose is still absent, so the release workflow is not yet fully verified against the build-once requirement.
