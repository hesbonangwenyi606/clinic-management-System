# Accessibility and responsive verification

The checks use the [WCAG 2.2 W3C recommendation](https://www.w3.org/TR/WCAG22/) as the reference. The existing browser suite asserts visible keyboard focus and Enter activation on the laboratory date sort. It checks focus inside the nested encounter chart, Escape closing the chart and focus returning to the parent patient record dialog. These are scripted keyboard checks.

The opt-in [browser profiler](../../../apps/api/scripts/profile-synthetic-browser.cjs) measures document overflow at 375, 390, 768, 1024, 1440 and 1920 CSS pixels. It runs axe-core 4.10.3 at 390 and 1440 with WCAG 2.0, 2.1 and 2.2 A/AA tags supported by that release. An axe incomplete finding requires review.

Chromium 158.0.8127.107 reported zero document overflow in 66 route/width observations and completed 22 axe scans. These are the findings before the targeted changes.

| Route            | Contrast violations at 390 / 1440 | Contrast incomplete at 390 / 1440 | Other violations                     |
| ---------------- | --------------------------------: | --------------------------------: | ------------------------------------ |
| `/`              |                             1 / 1 |                           13 / 13 | —                                    |
| `/dashboard`     |                             6 / 6 |                           22 / 14 | —                                    |
| `/patients`      |                           47 / 47 |                            11 / 8 | —                                    |
| `/clinical`      |                           10 / 10 |                             7 / 4 | —                                    |
| `/admissions`    |                           13 / 13 |                            11 / 8 | scrollable-region-focusable (390 px) |
| `/reports`       |                           14 / 14 |                            11 / 8 | —                                    |
| `/laboratory`    |                           13 / 13 |                             5 / 2 | —                                    |
| `/pharmacy`      |                             7 / 7 |                             5 / 2 | —                                    |
| `/prescriptions` |                             9 / 9 |                             6 / 3 | —                                    |
| `/billing`       |                           22 / 22 |                             5 / 2 | —                                    |
| `/portal`        |                             1 / 1 |                             1 / 1 | —                                    |

A focused Chromium run reproduced the sign-in paragraph at 4.25:1 against white. Applying the proposed muted-text color `#52697c` cleared the automated contrast violation in that same page. The source now uses the new light-theme token, which computes to 5.72:1 on white and 5.29:1 on the workspace background. Dark-theme tokens are unchanged. The admissions table wrapper is now a keyboard tab stop with an accessible region name, so the empty mobile table has a focusable scroll region.

The December 12 HTTPS image rehearsal repeated all 66 overflow observations and 22 axe scans after these changes. It again found zero document overflow. Both sign-in contrast scans passed, and the mobile admissions scroll-region violation cleared. Ten authenticated routes still had contrast findings. Patients had the most with 31 flagged elements at each tested width, down from 47. Manual review of remaining incomplete checks is open. [Profiling command and evidence](13-frontend-and-browser-verification.md)

Document overflow does not measure table-region clipping, focus obscuration, all open dialog states or zoom and text resizing. Manual keyboard traversal, screen-reader interaction, touch targets, reduced motion and axe incomplete findings require specialist review before an accessibility acceptance decision. Automated checks cover the rendered states of representative routes and do not establish WCAG conformance for complete workflows.
