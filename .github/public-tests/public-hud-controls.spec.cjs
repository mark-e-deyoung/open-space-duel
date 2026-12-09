// Public user-observable HUD stability, keyboard activation, and mobile 44px hit-region checks.
const { test, expect } = require('@playwright/test');

const base = process.env.DEPLOYED_BASE_URL;

for (const model of ['arcade', 'inertial']) {
  test(`public HUD focus & keyboard controls (${model})`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('osd_tutorial_dismissed', 'true');
      localStorage.setItem('osd_sound_enabled', 'false');
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await page.getByRole('tab', { name: 'MATCH RULES', exact: true }).click();
    await page.getByTestId('flight-model-select').selectOption(model);
    await page.getByTestId('start-local-btn').click();
    await expect(page.getByTestId('hud')).toBeVisible();

    const soundBtn = page.getByTestId('hud-sound-btn');
    await expect(soundBtn).toBeVisible();
    await soundBtn.evaluate(el => { el.__publicHudMarker = 'same-node'; });

    const focusReceipt = await soundBtn.evaluate(async el => {
      el.focus();
      const initial = document.activeElement === el;
      let failures = 0;
      for (let i = 0; i < 60; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!el.isConnected || document.activeElement !== el ||
            document.getElementById('hud-sound-btn') !== el) {
          failures++;
        }
      }
      return { initial, failures };
    });
    expect(focusReceipt).toEqual({ initial: true, failures: 0 });
    await expect(soundBtn).toHaveAccessibleName('Enable game audio');
    await page.keyboard.press('Space');
    await expect(soundBtn).toHaveAccessibleName('Mute game audio');
    await expect(soundBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(soundBtn).toHaveAccessibleName('Enable game audio');
    await expect(soundBtn).toBeFocused();

    expect(await soundBtn.evaluate(el => el.__publicHudMarker)).toBe('same-node');
    expect(errors).toEqual([]);
  });
}

test.describe('public HUD mobile 44px hit-region ownership', () => {
  test.use({ hasTouch: true });

  for (const vp of [
    { name: 'portrait-390x844', width: 390, height: 844 },
    { name: 'landscape-568x320', width: 568, height: 320 },
  ]) {
    test(`public HUD mobile ${vp.name}`, async ({ page }, info) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.addInitScript(() => {
        localStorage.setItem('osd_tutorial_dismissed', 'true');
        localStorage.setItem('osd_sound_enabled', 'false');
      });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('main-menu')).toBeVisible();
      await page.getByTestId('start-local-btn').click();
      await expect(page.getByTestId('hud')).toBeVisible();
      await expect(page.getByTestId('joypad-container')).toBeVisible();

      const soundBtn = page.getByTestId('hud-sound-btn');
      await expect(soundBtn).toBeVisible();
      const soundBox = await soundBtn.boundingBox();
      expect(soundBox).not.toBeNull();
      expect(soundBox.width).toBeGreaterThanOrEqual(44);
      expect(soundBox.height).toBeGreaterThanOrEqual(44);

      const soundHit = await soundBtn.evaluate(el => {
        const r = el.getBoundingClientRect();
        return [
          [r.left + 4, r.top + r.height / 2],
          [r.left + r.width / 2, r.top + r.height / 2],
          [r.right - 4, r.top + r.height / 2],
        ].every(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit === el || (hit !== null && el.contains(hit));
        });
      });
      expect(soundHit).toBe(true);

      const fsBtn = page.getByTestId('fullscreen-btn');
      if (await fsBtn.isVisible()) {
        const fsBox = await fsBtn.boundingBox();
        expect(fsBox).not.toBeNull();
        expect(fsBox.width).toBeGreaterThanOrEqual(44);
        expect(fsBox.height).toBeGreaterThanOrEqual(44);
        const fsHit = await fsBtn.evaluate(el => {
          const r = el.getBoundingClientRect();
          return [
            [r.left + 4, r.top + r.height / 2],
            [r.left + r.width / 2, r.top + r.height / 2],
            [r.right - 4, r.top + r.height / 2],
          ].every(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit === el || (hit !== null && el.contains(hit));
          });
        });
        expect(fsHit).toBe(true);

        const energyLabel = page.locator('[data-testid="hud"] div', { hasText: /^ENERGY$/ }).first();
        const energyParentBox = await energyLabel.evaluate(el => {
          const p = el.parentElement;
          if (!p) return null;
          const r = p.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom };
        });
        expect(energyParentBox).not.toBeNull();
        expect(energyParentBox.bottom).toBeLessThanOrEqual(fsBox.y);
      }

      await soundBtn.tap();
      await expect(soundBtn).toHaveAccessibleName('Mute game audio');

      await page.screenshot({ path: info.outputPath(`public-hud-${vp.name}.png`) });
      expect(errors).toEqual([]);
    });
  }
});
