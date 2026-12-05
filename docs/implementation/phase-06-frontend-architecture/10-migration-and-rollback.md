# Deployment and rollback

Install the committed lockfile with pinned pnpm and rebuild the web and API images. Continue setting `NEXT_PUBLIC_API_URL` at web build time. Keep the trusted web origin, cookie settings and email application URL aligned for the deployed origins. Existing root fragment links remain supported and no data conversion is required.

To roll back, deploy the prior matched API and web releases and use their pinned lockfile. There is no Prisma downgrade step. The prior API would again count reception and consultation polling as activity. If rollback is required, consider retaining the compatible session-renewal correction independently.
