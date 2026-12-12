# Frontend performance

The opt-in profiler uses headless Chromium against `next start` with the compiled host API and synthetic browser data. For each route it creates a browser context with an empty cache. Signed-in routes reuse a synthetic signed-in browser state. A second full navigation in the same context measures a warm cache. The viewport is 1440 × 900 with no added network or CPU throttling. Measurements are single observations per route and cache state on the shared local host.

The profiler waits for navigation load and a route readiness selector, then samples after an 800 ms observation delay. Resource Timing provides JavaScript transfer and decoded bytes and total/API resource counts, excluding the navigation itself. Local paint and long-task observers report largest contentful paint, layout-shift sum and blocking time over the observed window. The blocking time is the sum of task duration beyond 50 ms during that window. It is a local long-task measure. The profile does not include the interaction lifecycle needed for INP or the Lighthouse observation window for Lighthouse Total Blocking Time.

| Route            | Cold / warm load (ms) | Cold / warm LCP (ms) | Cold / warm CLS sum | Cold / warm blocking (ms) | Cold / warm JS transfer (KiB) | Cold / warm requests | Cold / warm API |
| ---------------- | --------------------: | -------------------: | ------------------: | ------------------------: | ----------------------------: | -------------------: | --------------: |
| `/`              |            3267 / 318 |          4332 / 1520 |       0.017 / 0.017 |                   273 / 5 |                       174 / 0 |              20 / 20 |           1 / 1 |
| `/dashboard`     |            1074 / 885 |          1496 / 1248 |       0.084 / 0.025 |                   261 / 8 |                       165 / 0 |              26 / 26 |           6 / 6 |
| `/patients`      |            2195 / 204 |           3816 / 720 |       0.017 / 0.017 |                   687 / 6 |                       168 / 0 |              27 / 27 |           6 / 6 |
| `/clinical`      |            1720 / 436 |           2620 / 740 |       0.018 / 0.017 |                  779 / 31 |                       215 / 0 |              27 / 27 |           4 / 4 |
| `/admissions`    |            1207 / 354 |           1764 / 648 |       0.017 / 0.017 |                  181 / 17 |                       215 / 0 |              29 / 29 |           6 / 6 |
| `/reports`       |            1328 / 213 |           2364 / 636 |       0.036 / 0.036 |                  255 / 16 |                       166 / 0 |              23 / 23 |           4 / 4 |
| `/laboratory`    |            1306 / 267 |           1900 / 496 |       0.031 / 0.031 |                   324 / 5 |                       215 / 0 |              27 / 27 |           4 / 4 |
| `/pharmacy`      |            1263 / 373 |           1740 / 776 |       0.022 / 0.022 |                   309 / 9 |                       215 / 0 |              26 / 26 |           3 / 3 |
| `/prescriptions` |            1402 / 384 |          2304 / 1100 |       0.023 / 0.022 |                  435 / 70 |                       215 / 0 |              28 / 28 |           5 / 5 |
| `/billing`       |            1932 / 435 |          2984 / 1464 |       0.053 / 0.056 |                 488 / 758 |                       215 / 0 |              27 / 27 |           4 / 4 |
| `/portal`        |            1586 / 241 |          2872 / 1232 |       0.017 / 0.017 |                   129 / 0 |                       144 / 0 |              18 / 18 |           2 / 2 |

The cold sign-in and patient directory LCP samples were about 4.3 and 3.8 seconds. Warm repeat navigations reported zero JavaScript transfer because pieces were served from the browser cache. Decoded JavaScript totals stayed the same. The five department routes that share the larger bundle used roughly 215 KiB of cold transferred JavaScript. These observations came from the shared local host, so the report leaves absolute frontend capacity and production latency open.

Raw numeric output, including decoded JavaScript sizes and the longest task for each navigation, is available in `/tmp/cms14-frontend/frontend-chromium.ndjson` on the verification host. The authenticated `/clinical` sample covers opening the documentation workspace. The actual encounter chart opens as an interaction on the patient record and was exercised functionally in the Chromium suite.

Phase 10 recorded warm-only Resource Timing counts. Its JavaScript transfer totals were often zero because the resources were cached. Comparing those counts to Phase 14 cold transfer would conflate cache state and initial route loading. [Phase 10 frontend notes](../phase-10-performance-and-background-jobs/12-frontend-performance-optimization.md)

Current source schedules registration and reception alert polls through `pollWhileVisible`, which allows one request in flight and stops scheduling work in hidden tabs. The short startup sample does not establish duplicate-request behavior across a shift or polling effects on API and session budgets. The production HTTPS topology, repeat-run distributions, chart-open interaction latency, authenticated navigation on Firefox and WebKit, and field Core Web Vitals remain separate evidence.
