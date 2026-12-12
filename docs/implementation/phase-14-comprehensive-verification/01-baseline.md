# Phase 14 baseline

The starting revision was `2b1e3977b05f941d758f6ef523542487402ca553` on `charles-dev-changes` tracking `origin/charles-dev-changes` in `hesbonangwenyi606/clinic-management-System`. The worktree already included CI runner, benchmark and browser profiling changes. The Phase 12 verdict was `PHASE_12_PARTIALLY_COMPLETE`. The Phase 13 verdict was `PHASE_13_LOCAL_COMPLETE`.

- Authenticated GitHub Actions showed failed [validation](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/48733136059) and [security](https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/48733136045) runs for this SHA. Eight of nine validation jobs passed. Encrypted recovery stopped during PostgreSQL 16 client installation on Ubuntu 26.04.
- Node 24.19.0 and pnpm 10.34.9 matched repository pins. Docker Engine 29.10.1, Compose 5.8.1 and Buildx 0.39.1 were available. The host showed eight CPUs, approximately 15 GiB RAM with 1 GiB available, 6.7 GiB free swap, 27 GiB free disk and 4.2 GiB free in /tmp. Docker reported 25.82 GB of images and 41.56 GB of build cache. Existing resources were retained.
- The 33 historical migrations applied on disposable PostgreSQL 16.16, and both sampled API starts logged 90 unique routes. The active architecture retains `apps/api`, `apps/web` and `packages/access`. The root package orchestrates these application workspaces.

See the [verification register](27-final-verification-register.md) for run scope and the [roadmap](../IMPLEMENTATION_ROADMAP.md) for release dependencies.
