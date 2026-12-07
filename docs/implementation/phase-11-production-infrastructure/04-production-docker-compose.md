# Production Docker Compose

Use `docker compose --env-file "$config" -p "$project" -f compose.prod.yaml config --quiet` to validate the standalone definition. The production definition has its own port, network, secret and volume declarations. Development and verification overlays are independent entry points. Each deployment supplies exact release references for the API, web and production-migration images through `CMS_API_IMAGE`, `CMS_WEB_IMAGE` and `CMS_MIGRATE_IMAGE`.

Build the web target with `--build-arg NEXT_PUBLIC_API_URL=/`. Its startup guard checks the build marker before starting Next.js. Build the migration image from the `production-migrate` target. The worker uses the API image and starts `node dist/worker.js`. The migration build copies the platform-specific esbuild binary selected from the locked pnpm store because the one-shot bootstrap profile executes the compiled TypeScript through `tsx`; this keeps runtime setup offline and reproducible.

| Service                 | Default memory | Default CPUs | Stop grace | Restart                   |
| ----------------------- | -------------: | -----------: | ---------: | ------------------------- |
| Nginx                   |        128 MiB |         0.50 |       30 s | Up to three failures      |
| Web                     |        512 MiB |         0.75 |       30 s | Up to three failures      |
| API                     |        768 MiB |         1.00 |       30 s | Up to three failures      |
| Worker                  |        512 MiB |         0.75 |       90 s | Up to three failures      |
| PostgreSQL              |      1,024 MiB |         1.50 |       90 s | Unless explicitly stopped |
| Redis                   |        384 MiB |         0.50 |       30 s | Unless explicitly stopped |
| Migration and bootstrap |   768 MiB each |         1.00 |       30 s | One shot                  |

Each service specifies local Docker log rotation at three 10 MiB files and limits its PID count. Inspect detailed settings in the resolved config without expanding runtime secret file contents. The migration and bootstrap commands are explicit operator steps. Distinct profiles keep the bootstrap files out of regular starts. The normal migration does not provision a new administrator.

The local Engine and Compose verification versions are 29.10.1 and 5.8.1. Use Docker Engine 28.0 or newer and Compose 2.33.1 or newer. Compose 2.33.1 supports explicit gateway preference. Keep the Engine on a vendor-supported maintenance release. See the [Compose service reference](https://docs.docker.com/reference/compose-file/services/#gw_priority).
