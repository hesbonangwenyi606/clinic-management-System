# GitHub Actions security

Workflows default to `contents: read`; only release publication gets `packages: write`. All actions are immutable verified full SHA refs with release comments. Checkout credentials are disabled. Pull requests run only on GitHub-hosted runners and have no registry/environment secrets. Release runs only from SemVer-like tags whose peeled commit must equal the workflow SHA; a manual untagged run does nothing. No shell expression directly interpolates PR metadata.

The release workflow uses the scoped `GITHUB_TOKEN` through stdin for GHCR login. No self-hosted runner, deployment key or production secret is present. CI has no secret-bearing build args. Fork PRs receive no publishing permissions. Cache writes from PRs are separate from registry publishing, and no remote Turbo cache is configured.

Action SHA comments correspond to upstream release versions. Actual GitHub repository protection, environment reviewer requirements and package visibility cannot be inspected because GitHub API access was unavailable. Repository-owner setup remains required.
