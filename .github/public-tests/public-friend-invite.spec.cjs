// Ordinary public UI acceptance using the configured Nostr relays and real RTC.
// Only disposable browser profiles participate. No app hooks or mock signaling.
const { test, expect, chromium, firefox } = require('@playwright/test');
const { focusGameplay } = require('./gameplay-focus.cjs');

// Pilot IDs, relay payloads and RTC credentials must not enter public artifacts.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
const types = { chromium, firefox };
const base = process.env.DEPLOYED_BASE_URL;

async function prepare(context) {
  await context.addInitScript(() => {
    localStorage.setItem('osd_tutorial_dismissed', 'true');
    localStorage.setItem('osd_sound_enabled', 'false');
    const Original = window.RTCPeerConnection;
    window.__publicFriendRtcProbe = [];
    window.RTCPeerConnection = class extends Original {
      constructor(...args) {
        super(...args);
        window.__publicFriendRtcProbe.push(this);
      }
    };
  });
}

async function connectionStates(page) {
  return page.evaluate(() => (window.__publicFriendRtcProbe || []).map(pc => ({
    connection: pc.connectionState,
    ice: pc.iceConnectionState,
    gathering: pc.iceGatheringState,
  })));
}

async function coarseConnectionState(page) {
  if (!page || page.isClosed()) return { inspection: 'page-unavailable' };
  try {
    const states = await connectionStates(page);
    const histograms = { connection: {}, ice: {}, gathering: {} };
    for (const state of states) {
      for (const key of Object.keys(histograms)) {
        const value = state[key];
        histograms[key][value] = (histograms[key][value] || 0) + 1;
      }
    }
    return { peerConnectionCount: states.length, histograms };
  } catch { return { inspection: 'unavailable' }; }
}

async function coarseSurfaceState(page) {
  if (!page || page.isClosed()) return { inspection: 'page-unavailable' };
  try {
    return await page.evaluate(() => {
      const visible = element => !!element && element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== 'hidden';
      const active = document.activeElement;
      const canvas = document.getElementById('game-canvas');
      const rect = canvas?.getBoundingClientRect();
      const labels = [...document.querySelectorAll('[data-testid="propulsion-state"]')]
        .map(element => element.textContent || '');
      return {
        documentFocused: document.hasFocus(),
        visibility: document.visibilityState,
        activeTag: active?.tagName || null,
        focusInControl: !!active?.closest('button,input,select,textarea,a[href],[contenteditable]:not([contenteditable="false"]),[role="dialog"]'),
        visibleDialogs: [...document.querySelectorAll('[role="dialog"]')].filter(visible).length,
        menuVisible: visible(document.querySelector('[data-testid="main-menu"]')),
        hudVisible: visible(document.querySelector('[data-testid="hud"]')),
        canvasExposed: !!rect && [0.65, 0.75, 0.55, 0.85].some(xf =>
          [0.35, 0.50, 0.65, 0.25, 0.75].some(yf =>
            document.elementFromPoint(rect.left + rect.width * xf, rect.top + rect.height * yf) === canvas)),
        propulsionCount: labels.length,
        turnLeftVisible: labels.some(text => text.includes('TURN LEFT')),
        turnRightVisible: labels.some(text => text.includes('TURN RIGHT')),
      };
    });
  } catch { return { inspection: 'unavailable' }; }
}

function friendCard(page, id) {
  // IDs are obtained from the ordinary pilot-ID display and checked below.
  return page.locator('[data-testid="friend-card"][data-player-id="' + id + '"]');
}

async function addFriend(page, id) {
  const input = page.locator('#add-friend-input');
  await input.fill(id);
  await expect(input).toHaveValue(id);
  const prompt = page.waitForEvent('dialog');
  const click = page.getByTestId('add-friend-btn').click();
  const dialog = await prompt;
  expect(dialog.type()).toBe('prompt');
  await dialog.accept('Browser qualification pilot');
  await click;
  await expect(friendCard(page, id)).toHaveCount(1);
}

for (const [hostEngine, guestEngine] of [['chromium', 'firefox'], ['firefox', 'chromium']]) {
  test(`friend invite host:${hostEngine} guest:${guestEngine} selected pilot reaches gameplay`, async () => {
    test.setTimeout(240_000);
    let hostBrowser, guestBrowser, hostContext, guestContext, observerContext;
    let host, guest, observer;
    let currentStage = 'launch';
    const errors = { host: 0, guest: 0, observer: 0 };
    const stage = label => {
      currentStage = label;
      console.log(JSON.stringify({ scenario: 'public-friend-invite', hostEngine, guestEngine, stage: label }));
    };
    try {
      hostBrowser = await types[hostEngine].launch({ timeout: 20_000 });
      guestBrowser = await types[guestEngine].launch({ timeout: 20_000 });
      hostContext = await hostBrowser.newContext({ viewport: { width: 1120, height: 780 } });
      guestContext = await guestBrowser.newContext({ viewport: { width: 1120, height: 780 } });
      observerContext = await hostBrowser.newContext({ viewport: { width: 1120, height: 780 } });
      for (const context of [hostContext, guestContext, observerContext]) await prepare(context);
      host = await hostContext.newPage();
      guest = await guestContext.newPage();
      observer = await observerContext.newPage();
      for (const [role, page] of [['host', host], ['guest', guest], ['observer', observer]]) {
        page.setDefaultTimeout(15_000);
        page.setDefaultNavigationTimeout(20_000);
        page.on('pageerror', () => errors[role]++);
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await page.getByRole('tab', { name: 'ONLINE', exact: true }).click();
      }

      stage('exchange displayed pilot IDs through Add Friend');
      const ids = [];
      for (const page of [host, guest, observer]) {
        const id = (await page.locator('#friend-code-value').innerText()).trim();
        expect(id).toMatch(/^[a-z0-9]{7,128}$/);
        ids.push(id);
      }
      expect(new Set(ids).size).toBe(3);
      await addFriend(host, ids[1]);
      await addFriend(host, ids[2]);
      await addFriend(guest, ids[0]);
      await addFriend(observer, ids[0]);

      stage('wait for real friend presence');
      await Promise.all([
        expect(friendCard(host, ids[1]).getByTestId('friend-invite')).toBeEnabled({ timeout: 90_000 }),
        expect(friendCard(host, ids[2]).getByTestId('friend-invite')).toBeEnabled({ timeout: 90_000 }),
        expect(friendCard(guest, ids[0]).getByTestId('friend-status')).toHaveText('ONLINE', { timeout: 90_000 }),
        expect(friendCard(observer, ids[0]).getByTestId('friend-status')).toHaveText('ONLINE', { timeout: 90_000 }),
      ]);

      stage('invite only the selected pilot');
      await friendCard(host, ids[1]).getByTestId('friend-invite').click();
      await expect(host.getByTestId('hosting-match-title')).toHaveText('INVITE SENT ✉️', { timeout: 30_000 });
      await expect(guest.getByTestId('duel-invite-dialog')).toBeVisible({ timeout: 30_000 });
      await expect(observer.getByTestId('duel-invite-dialog')).toHaveCount(0);

      stage('accept actual duel and complete handshake');
      await guest.locator('#btn-invite-accept').click();
      await Promise.all([host, guest].map(async page => {
        await expect(page.getByTestId('main-menu')).toBeHidden({ timeout: 45_000 });
        await expect(page.getByTestId('hud')).toBeVisible();
        await expect(page.getByTestId('p1-stats')).toHaveCount(1);
        await expect(page.getByTestId('p2-stats')).toHaveCount(1);
        expect((await connectionStates(page)).some(pc => pc.connection === 'connected')).toBe(true);
      }));

      stage('both pilots control the live duel');
      for (const [role, page, key, label] of [['host', host, 'ArrowLeft', 'TURN LEFT'], ['guest', guest, 'ArrowRight', 'TURN RIGHT']]) {
        stage(role + ' gameplay focus');
        await focusGameplay(page);
        stage(role + ' steering');
        await page.keyboard.down(key);
        try { await expect(page.getByTestId('propulsion-state')).toContainText(label); }
        finally { await page.keyboard.up(key); }
      }
      stage('unselected observer remains outside duel');
      await host.waitForTimeout(800);
      await expect(observer.getByTestId('main-menu')).toBeVisible();
      await expect(observer.getByTestId('duel-invite-dialog')).toHaveCount(0);
      await expect(observer.getByTestId('hud')).toBeHidden();
      stage('both duel surfaces remain connected');
      for (const page of [host, guest]) {
        await expect(page.getByTestId('hud')).toBeVisible();
        expect((await connectionStates(page)).some(pc => pc.connection === 'connected')).toBe(true);
      }
      expect(errors).toEqual({ host: 0, guest: 0, observer: 0 });
      stage('selected friend gameplay complete');
      console.log(JSON.stringify({ scenario: 'public-friend-invite', hostEngine, guestEngine, exceptions: errors, result: 'PASS' }));
    } catch (error) {
      const failureClass = error?.name === 'TimeoutError' ? 'TimeoutError' : 'AssertionOrRuntimeFailure';
      const connections = await Promise.all([host, guest, observer].map(coarseConnectionState));
      const surfaces = await Promise.all([host, guest, observer].map(coarseSurfaceState));
      console.error(JSON.stringify({ scenario: 'public-friend-invite', hostEngine, guestEngine, stage: currentStage, failureClass, connections, surfaces, exceptions: errors }));
      throw new Error('Friend invite acceptance failed at ' + currentStage + ' (' + failureClass + ')');
    } finally {
      await hostContext?.close();
      await guestContext?.close();
      await observerContext?.close();
      await hostBrowser?.close();
      await guestBrowser?.close();
    }
  });
}
