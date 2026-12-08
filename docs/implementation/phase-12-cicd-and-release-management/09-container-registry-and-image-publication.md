# Container registry and image publication

Registry paths derive from the inspected remote and normalize to lowercase: `ghcr.io/hesbonangwenyi606/clinic-management-system-web`, `...-api`, and `...-migration`. The tag-gated workflow authenticates with its job-scoped `GITHUB_TOKEN`; tags include source SHA and SemVer. Deployment manifests require digests, never mutable aliases. Worker shares API reference.

No images were published. Keep GHCR packages private and associated with this repository; a future deployment host receives only a separate read-only pull credential. Rotate that credential through the host secret procedure, never the publishing token. Configure package retention/cleanup to preserve all manifest-referenced releases. Package visibility and permissions require owner setup and verification.
