'use strict';

const { readFileSync } = require('node:fs');

const widths = [375, 390, 768, 1024, 1440, 1920];
const rules = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function profileSyntheticBrowser(browser, base, staff, patient, axePath) {
  const axe = readFileSync(axePath, 'utf8');
  const routes = [
    ['/', null, 'button:has-text("Sign in")'],
    ['/dashboard', staff, '#clinic-main-content'],
    ['/patients', staff, '#clinic-main-content'],
    ['/clinical', staff, '#clinic-main-content'],
    ['/admissions', staff, '#clinic-main-content'],
    ['/reports', staff, '#clinic-main-content'],
    ['/laboratory', staff, '#clinic-main-content'],
    ['/pharmacy', staff, '#clinic-main-content'],
    ['/prescriptions', staff, '#clinic-main-content'],
    ['/billing', staff, '#clinic-main-content'],
    ['/portal', patient, 'main'],
  ];
  for (const [route, signedIn, ready] of routes) {
    const storageState = signedIn
      ? await signedIn.context().storageState()
      : undefined;
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState,
    });
    try {
      await context.addInitScript(() => {
        const data = { lcpMs: null, cls: 0, maxTaskMs: 0, blockingMs: 0 };
        window.__cmsProfile = data;
        for (const [type, record] of [
          [
            'largest-contentful-paint',
            (entry) => {
              data.lcpMs = entry.startTime;
            },
          ],
          [
            'layout-shift',
            (entry) => {
              if (!entry.hadRecentInput) data.cls += entry.value;
            },
          ],
          [
            'longtask',
            (entry) => {
              data.maxTaskMs = Math.max(data.maxTaskMs, entry.duration);
              data.blockingMs += Math.max(0, entry.duration - 50);
            },
          ],
        ]) {
          if (PerformanceObserver.supportedEntryTypes.includes(type)) {
            new PerformanceObserver((list) =>
              list.getEntries().forEach(record),
            ).observe({ type, buffered: true });
          }
        }
      });
      const page = await context.newPage();
      const measurements = [];
      for (const mode of ['cold', 'warm']) {
        const response = await page.goto(new URL(route, base).href, {
          waitUntil: 'load',
        });
        if (!response?.ok() || new URL(page.url()).pathname !== route) {
          throw new Error(
            'Unexpected status or navigation while profiling ' + route,
          );
        }
        await page.locator(ready).first().waitFor();
        await page.waitForTimeout(800);
        const timing = await page.evaluate(() => {
          const page = performance.getEntriesByType('navigation')[0];
          const resources = performance.getEntriesByType('resource');
          const scripts = resources.filter((entry) =>
            new URL(entry.name).pathname.endsWith('.js'),
          );
          return {
            loadMs: page.loadEventEnd,
            lcpMs: window.__cmsProfile.lcpMs,
            clsWindow: window.__cmsProfile.cls,
            blockingWindowMs: window.__cmsProfile.blockingMs,
            maxTaskMs: window.__cmsProfile.maxTaskMs,
            jsTransferBytes: scripts.reduce(
              (bytes, entry) => bytes + entry.transferSize,
              0,
            ),
            jsDecodedBytes: scripts.reduce(
              (bytes, entry) => bytes + entry.decodedBodySize,
              0,
            ),
            requests: resources.length,
            apiRequests: resources.filter((entry) =>
              new URL(entry.name).pathname.startsWith('/api/v1/'),
            ).length,
          };
        });
        measurements.push({ mode, ...timing });
      }

      await page.evaluate(axe);
      const audits = [];
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        const overflowPx = await page.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - innerWidth),
        );
        audits.push({ width, overflowPx });
      }
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const summary = await page.evaluate(async (tags) => {
          const result = await window.axe.run(document, {
            runOnly: { type: 'tag', values: tags },
          });
          return {
            axeVersion: result.testEngine.version,
            violations: result.violations.map(({ id, impact, nodes }) => ({
              id,
              impact,
              count: nodes.length,
            })),
            incomplete: result.incomplete.map(({ id, nodes }) => ({
              id,
              count: nodes.length,
            })),
          };
        }, rules);
        Object.assign(
          audits.find((entry) => entry.width === width),
          summary,
        );
      }

      console.log(
        'CMS_FRONTEND_PROFILE ' +
          JSON.stringify({ route, measurements, audits }),
      );
    } finally {
      await context.close();
    }
  }
}

module.exports = { profileSyntheticBrowser };
