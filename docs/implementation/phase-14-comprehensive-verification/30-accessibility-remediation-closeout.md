# Accessibility remediation closeout

## Measured changes

The [December 12 baseline](14-accessibility-and-responsive-verification.md) still flagged ten authenticated routes. A repeat on the retained HTTPS web image reproduced the 31 patient-directory failures at each width. The opt-in profiler now records element types, CSS classes, computed color pairs and incomplete reasons, without patient content, input values or selectors containing identifiers. It allows theme transitions to finish before testing dark mode. Sampling immediately after the theme switch transiently combined old backgrounds and new foregrounds.

| Text                            | Before and surface | Before ratio | Revised foreground | Revised ratio |
| ------------------------------- | ------------------ | -----------: | ------------------ | ------------: |
| Dashboard queue metadata        | #71839a on white   |         3.87 | #52697c            |          5.72 |
| Patient table metadata          | #8b95a5 on white   |         3.02 | #52697c            |          5.72 |
| Footer                          | #98a1af on #f7f7f6 |         2.43 | #52697c            |          5.34 |
| Table headers and sort buttons  | #667e8d on #f5f9fb |         4.01 | #52697c            |          5.40 |
| Empty state                     | #8994a6 on white   |         3.06 | #52697c            |          5.72 |
| Waiting and registered badges   | #a36700 on #fff5df |         4.30 | #935c00            |          5.14 |
| Completed and discharged badges | #168365 on #e8f8f1 |         4.28 | #107859            |          4.97 |
| Dark report period              | #536178 on #11212b |         2.62 | #a2b4c2            |          7.71 |

The [shared stylesheet](../../../apps/web/src/app/design.css) uses the theme's existing muted token, keeps the status hues distinct and supplies placeholder and focus styles. The existing red and green light alert pairs measured 6.75 and 5.75. The sign-in placeholder pair is 5.05 on #eef0ff. Navigation, ordinary secondary controls and links use the same route scans. Disabled controls remain visually distinct. [WCAG 2.2 contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) requires 4.5 for ordinary text and 3 for qualifying large text, with exceptions including inactive controls. Ratios shown are rounded for display.

## Manual review and regression

The first updated HTTPS run (`/tmp/c14a/cms14a-rc.log`) had zero axe violations in 44 scans and zero document overflow in 66 observations. Manual review of incomplete gradient checks identified the blue button's light endpoint at 4.35 against white. The revised #176fbf endpoint gives 5.17. The payment dialog's #0b8e40 gave 4.24 against white. The revised #11824a gives 4.87. The sign-in button's new light endpoint gives 6.32 against white and its hover brightening is reduced. The dark sign-in card's lightest stop #212e48 gives 7.94 with the subtle copy and 7.92 with the recovery link. The directory's short plus and arrow glyphs are decorative alongside headings. Their 3.55 ratio alone does not establish the accessibility of controls.

The [HTTPS command](33-final-release-candidate-verification.md) uses axe-core 4.10.3 at 390 and 1440 CSS pixels with WCAG A/AA tags through 2.2. It samples document width at 375, 390, 768, 1024, 1440 and 1920 on sign-in, dashboard, patients, clinical, admissions, reports, laboratory, pharmacy, prescriptions, billing and the patient portal. Browser milestones cover patient registration, clinical documentation, dispensing and cash payment. The keyboard checks include visible date-sort focus and Enter, nested chart focus, Escape and restoration to the patient dialog. These are representative states. Opening every form or modal under axe remains outside the measured scope.

A specialist still needs to review text over the clinician photo and decorative layers, clipping and partially obscured content, screen-reader announcements, full keyboard and touch journeys, text scaling, zoom, forced colors, reduced motion and authenticated cross-browser use. Incomplete checks are unresolved observations. No claim of full WCAG conformance is made.

## Final HTTPS result

The final web digest beginning `99179c54` passed 50/50 browser milestones. The profiler recorded **0 violations in 44 scans**, including zero patient-directory failures at both widths in both themes. All 66 route/width observations had zero document overflow. The named admission activity region overflowed internally at 390 pixels in each theme. Shift+Tab and Tab returned visible focus and ArrowRight moved the viewport within the region. The keyboard regression executed in both themes. Evidence is in `/tmp/c14a/final.log` under `CMS_FRONTEND_PROFILE`, including `lightTableKeyboard` and `darkTableKeyboard`.

Axe also reported 296 incomplete color-contrast node observations across repeated widths, routes and themes. These include gradients, decorative symbols, pseudo-elements and partially obscured content. The manual checks above cover examples. The remaining observations are neither verified passes nor 296 distinct defects.
