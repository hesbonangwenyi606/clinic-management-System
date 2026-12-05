# Dependency security remediation

Full audit moved from 11 (four high, seven moderate) to five (one high, four moderate). Production audit now reports one advisory. No advisory was ignored or suppressed.

| Advisory                                                                              | Dependency path                       | Before | After  | Disposition                                                                                                                                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------- | ------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GHSA-qx2v-qp2m-jg93 / GHSA-6g55-p6wh-862q / GHSA-fxqj-rqcc-2cmp / GHSA-r28c-9q8g-f849 | Next.js → PostCSS                     | 8.4.31 | 8.5.23 | Cleared. CSS processing exposure.                                                                                                                                |
| GHSA-7589-6fvf-x4pw                                                                   | Prisma config → Effect                | 3.21.0 | 3.22.1 | Cleared.                                                                                                                                                         |
| GHSA-6jpm-p5cq-9q44                                                                   | Nest CLI webpack minifier → Terser    | 5.51.2 | 5.51.3 | Cleared.                                                                                                                                                         |
| GHSA-ggr8-5vv4-36mx                                                                   | Prisma config → deepmerge-ts          | 7.1.5  | 7.1.5  | Open. Fixed in 8.0.0. Production audit flags the dependency path. Configuration is trusted and no authentication route merges request data through this package. |
| GHSA-3g3m-2fjr-6pw4 / GHSA-qxr8-q827-836c                                             | Nest CLI → Glob                       | 13.0.6 | 13.0.6 | Open. Complete fix needs 14.0.6. Build tooling processes repository-controlled patterns.                                                                         |
| GHSA-g3hv-75wg-m249 / GHSA-c859-jr93-m5j4                                             | Nest CLI dependency chain → Minimatch | 10.2.6 | 10.2.6 | Open. Complete fix needs 11.0.8. Build tooling processes repository-controlled patterns.                                                                         |

Evaluate supported upstream upgrades for the remaining cross-major changes. Do not accept untrusted build configuration or patterns.

## Phase 4A audit refresh

The registry returned six findings on the unchanged lockfile, with one high production-path advisory and five moderate development findings. GHSA-c6wh-w8c3-cv3g is newly reported for the same Nest CLI Glob 13.0.6 path. It concerns absolute ignore-pattern handling with braces in the root or working directory, and the registry lists 14.0.6 as the fix. Nest CLI uses trusted project paths. The matching Prisma high advisory still follows `@prisma/client → prisma → @prisma/config → deepmerge-ts`. No dependency or audit policy changed in Phase 4A.
