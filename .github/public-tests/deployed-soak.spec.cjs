const { test, expect } = require('@playwright/test');

const raw = Number.parseInt(process.env.SOAK_ITERATIONS || '12', 10);
const iterations = Number.isFinite(raw) ? Math.max(1, Math.min(raw, 100)) : 12;

for (let i = 1; i <= iterations; i += 1) {
  test(`public deployment navigation ${i}/${iterations}`, async ({ page }) => {
    const response = await page.goto(`?__public_lro=${Date.now()}-${i}`, {
      waitUntil: 'domcontentloaded',
    });

    expect(response, 'navigation should return an HTTP response').not.toBeNull();
    expect(response.status(), 'public deployment should not return an HTTP error').toBeLessThan(400);
    await expect(page.locator('body')).toBeVisible();
    await expect(page.getByTestId('main-menu')).toBeVisible();
  });
}


// Ordinary public performance observation; no internal hooks or device identifiers.
// This is a descriptive baseline, not a gameplay throughput or performance gate.
test('public solo launch and visible frame cadence baseline', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 900, height: 700 });
  const start = Date.now();
  const response = await page.goto('?public_runtime_baseline=1', { waitUntil: 'domcontentloaded' });
  expect(response).not.toBeNull();
  expect(response.status()).toBeLessThan(400);
  const dismiss = page.getByRole('button', { name: /got it/i });
  await expect(dismiss).toBeVisible();
  await dismiss.click();
  const menu = page.getByTestId('main-menu');
  const survival = menu.getByRole('button', { name: 'SURVIVAL', exact: true });
  await expect(survival).toBeVisible();
  const menuMs = Date.now() - start;
  await survival.click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.locator('#game-canvas')).toBeVisible();
  const playableMs = Date.now() - start;
  const frame = await page.evaluate(() => new Promise(resolve => {
    const gaps = [];
    let last = null, id = 0, finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(id);
      clearTimeout(deadline);
      gaps.sort((a, b) => a - b);
      const percentile = p => gaps[Math.max(0, Math.ceil(gaps.length * p) - 1)] ?? null;
      resolve({ count: gaps.length, p50Ms: percentile(.5), p95Ms: percentile(.95),
        gapsOver50Ms: gaps.filter(gap => gap > 50).length,
        visibility: document.visibilityState });
    };
    const deadline = setTimeout(finish, 5000);
    const observe = now => {
      if (last !== null) gaps.push(now - last);
      last = now;
      if (gaps.length >= 120) finish();
      else id = requestAnimationFrame(observe);
    };
    id = requestAnimationFrame(observe);
  }));
  expect(frame.visibility).toBe('visible');
  expect(frame.count).toBeGreaterThan(0);
  console.log('PUBLIC_RUNTIME_BASELINE ' + JSON.stringify({
    browser: testInfo.project.name, viewport: { width: 900, height: 700 },
    menuMs, playableMs, frame,
    scope: 'foreground browser frame scheduling; not simulation ticks or render cost'
  }));
  await page.screenshot({ path: testInfo.outputPath('public-runtime-baseline.png') });
});
