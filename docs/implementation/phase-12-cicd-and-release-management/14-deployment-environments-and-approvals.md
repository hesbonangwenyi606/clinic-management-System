# Deployment environments and approvals

Staging and production deployment environments are not enabled because the actual host, domain, credentials and approval group are not established. Create GitHub Environments named `staging` and `production`; scope read-only GHCR credentials and SSH identity only after the host key is verified out of band. Require reviewer approval for production and restrict deployable refs to protected release tags. Verify GitHub plan support and settings in repository administration; none are claimed enabled.

Staging must be isolated and synthetic, and live Daraja transactions disabled. Production must promote the exact staging manifest, require backup readiness and migration compatibility, and remain manual. Do not add credentials to PR contexts or install Actions on the clinic server.
