// V1 public black-box-only interaction checks. No private repo read, QA hooks, or hidden fixtures.
const { test, expect } = require('@playwright/test');

const viewports = [
  { name: 'narrow-portrait', width: 320, height: 568 },
  { name: 'phone-portrait', width: 390, height: 844 },
  { name: 'phone-landscape', width: 568, height: 320 },
  { name: 'tall-phone', width: 430, height: 932 },
];

for (const viewport of viewports) {
  test('public onboarding can be dismissed and menu used: ' + viewport.name, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const response = await page.goto('?__osd_public_menu_rdte=' + viewport.name, {
      waitUntil: 'domcontentloaded',
    });
    expect(response).not.toBeNull();
    expect(response.status()).toBeLessThan(400);

    // The earlier smoke passed with onboarding still obscuring the menu.
    // Require this real, user-visible interaction instead of only DOM presence.
    const dismiss = page.getByRole('button', { name: /got it/i });
    await expect(dismiss).toBeVisible();
    const closeRect = await dismiss.boundingBox();
    expect(closeRect).not.toBeNull();
    const touchViolations = [];
    console.log(JSON.stringify({control:'GOT IT', viewport: viewport.name, width: closeRect.width, height: closeRect.height, browser: testInfo.project.name}));
    if (closeRect.width < 44 || closeRect.height < 44) touchViolations.push('GOT IT: ' + Math.round(closeRect.width) + 'x' + Math.round(closeRect.height) + 'px');
    await dismiss.click();
    await expect(dismiss).toBeHidden();

    const menu = page.getByTestId('main-menu');
    await expect(menu).toBeVisible();
    if (viewport.height > viewport.width) {
      const panel = menu.getByRole('tabpanel', { name: 'PILOT 1', exact: true });
      await expect(panel.getByRole('heading', { name: 'PILOT 1 CONFIG', exact: true })).toBeVisible();
    }
    for (const title of ['SURVIVAL', 'LOCAL DUEL', 'ONLINE DUEL']) {
      const control = menu.getByRole('button', { name: title, exact: true });
      await expect(control).toBeVisible();
      const bounds = await control.boundingBox();
      expect(bounds).not.toBeNull();
      console.log(JSON.stringify({control:title, viewport: viewport.name, width:bounds.width, height:bounds.height, browser:testInfo.project.name}));
      if (bounds.width < 44 || bounds.height < 44) touchViolations.push(title + ': ' + Math.round(bounds.width) + 'x' + Math.round(bounds.height) + 'px');
    }

    const metrics = await page.evaluate(() => ({
      innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      innerHeight,
      documentHeight: document.documentElement.scrollHeight,
    }));
    console.log(JSON.stringify({ ...viewport, ...metrics, browser: testInfo.project.name }));
    expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    await page.screenshot({ path: testInfo.outputPath('menu-dismissed-' + viewport.name + '.png'), fullPage: true });
    // Preserve the 44px gate: collect all measurements before failing.
    expect(touchViolations, 'Public mobile touch targets below 44 CSS px').toEqual([]);
  });
}

// Separate action smoke: click a public first-player local mode. No network/login/state mutation.
test('public survival action is clickable after onboarding dismissal', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto('?__osd_public_menu_rdte=survival', { waitUntil: 'domcontentloaded' });
  expect(response).not.toBeNull();
  expect(response.status()).toBeLessThan(400);
  const dismiss = page.getByRole('button', { name: /got it/i });
  await expect(dismiss).toBeVisible();
  await dismiss.click();
  const survival = page.getByTestId('main-menu').getByRole('button', { name: 'SURVIVAL', exact: true });
  await expect(survival).toBeVisible();
  const menu = page.getByTestId('main-menu');
  await survival.click();
  if (await menu.isVisible()) {
    // Some configurations use selection followed by explicit launch.
    await survival.click();
  }
  await expect(menu, 'Pointer activation must leave the main menu').toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('survival-click-' + testInfo.project.name + '.png'), fullPage: true });
});


test('public compact landscape geometry does not obscure config behind title or launch bar', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 568, height: 320 });
  const response = await page.goto('?__osd_public_menu_rdte=landscape-geometry', { waitUntil: 'domcontentloaded' });
  expect(response).not.toBeNull();
  expect(response.status()).toBeLessThan(400);
  const dismiss = page.getByRole('button', { name: /got it/i });
  await expect(dismiss).toBeVisible();
  await dismiss.click();
  await expect(dismiss).toBeHidden();
  const menu = page.getByTestId('main-menu');
  const title = menu.getByTestId('game-title');
  // Setup is a tabbed interface; explicitly enter the panel being measured.
  // Record initial selection separately rather than treating an inert panel as visible.
  const pilot = menu.getByRole('tab', { name: 'PILOT 1', exact: true });
  await expect(pilot).toBeVisible();
  console.log('PUBLIC_INITIAL_SETUP_TAB ' + JSON.stringify(await menu.getByRole('tab', { selected: true }).allTextContents()));
  await pilot.click();
  await expect(pilot).toHaveAttribute('aria-selected', 'true');
  // Resolve the actual controlled panel independently of its accessible name.
  // Report semantic failures separately, so a naming defect cannot prevent
  // measurement of physical overlap or conceal a product defect.
  await expect(pilot).toHaveAttribute('aria-controls', 'setup-panel-0');
  const panel = menu.locator('#setup-panel-0');
  const panelState = await menu.evaluate(el => ({
    tabs: Array.from(el.querySelectorAll('[role=tab]')).map(t => ({
      id: t.id, text: t.textContent, selected: t.getAttribute('aria-selected'),
      controls: t.getAttribute('aria-controls')
    })),
    panels: Array.from(el.querySelectorAll('.menu-card')).map(p => ({
      id: p.id, role: p.getAttribute('role'), labelledby: p.getAttribute('aria-labelledby'),
      hidden: p.getAttribute('aria-hidden'), inert: p.inert,
      headings: Array.from(p.querySelectorAll('h1,h2,h3,[role=heading]')).map(h => h.textContent),
      rect: p.getBoundingClientRect().toJSON()
    }))
  }));
  console.log('PUBLIC_SETUP_PANEL_STATE ' + JSON.stringify(panelState));
  await testInfo.attach('setup-panel-state', { body: JSON.stringify(panelState, null, 2), contentType: 'application/json' });
  await expect(panel).toHaveCount(1);
  await expect.soft(panel).toHaveAttribute('role', 'tabpanel');
  await expect.soft(panel).toHaveAttribute('aria-labelledby', 'setup-tab-0');
  await expect.soft(panel).toHaveAttribute('aria-hidden', 'false');
  expect.soft(await panel.evaluate(el => el.inert), 'Selected panel must not be inert').toBe(false);
  await expect.soft(panel).toHaveAccessibleName('PILOT 1', { timeout: 3000 });
  // Compact landscape intentionally removes the duplicate h2 (menu.css).
  // The selected tab is the visible and accessible section title instead.
  // Measure that title AND the first actual config control, not a hidden h2.
  const heading = panel.locator('h2').filter({ hasText: /^PILOT 1 CONFIG$/ });
  await expect(heading).toHaveCount(1);
  await expect.soft(heading).toBeHidden();
  await expect.soft(pilot).toHaveAccessibleName('PILOT 1');
  const tabBar = menu.getByRole('tablist', { name: 'Game setup' });
  const firstControl = panel.getByRole('button', { name: 'Generate a new pilot call sign' });
  const slider = panel.getByTestId('stat-focus-slider');
  const launch = menu.getByTestId('start-local-btn').locator('..');
  await expect(title).toBeVisible();
  await expect(pilot).toBeVisible();
  await expect(firstControl).toBeVisible();
  await expect(slider).toBeVisible();
  const [titleBox, tabBox, tabBarBox, firstBox, initialLaunchBox] = await Promise.all([
    title.boundingBox(), pilot.boundingBox(), tabBar.boundingBox(),
    firstControl.boundingBox(), launch.boundingBox()
  ]);
  const centerHit = locator => locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  });
  const initialHit = { tab: await centerHit(pilot), firstControl: await centerHit(firstControl) };
  await slider.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await expect(slider).toBeInViewport();
  const [sliderBox, launchBox, scrolledTabBarBox] = await Promise.all([
    slider.boundingBox(), launch.boundingBox(), tabBar.boundingBox()
  ]);
  const sliderHit = await centerHit(slider);
  const geometry = {
    browser: testInfo.project.name, viewport: { width: 568, height: 320 },
    title: titleBox, pilotTab: tabBox, tabBar: tabBarBox, firstControl: firstBox,
    initialLaunchBar: initialLaunchBox, tuningSlider: sliderBox, launchBar: launchBox,
    scrolledTabBar: scrolledTabBarBox, initialHit, sliderHit
  };
  console.log('PUBLIC_LANDSCAPE_GEOMETRY ' + JSON.stringify(geometry));
  await testInfo.attach('landscape-geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: testInfo.outputPath('landscape-before-assert.png'), fullPage: true });
  for (const b of [titleBox, tabBox, tabBarBox, firstBox, initialLaunchBox, sliderBox, launchBox, scrolledTabBarBox]) expect(b).not.toBeNull();
  expect.soft(tabBox.y, 'Visible section title must clear game title').toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect.soft(firstBox.y, 'First config control must clear tabs').toBeGreaterThanOrEqual(tabBarBox.y + tabBarBox.height);
  expect.soft(firstBox.y + firstBox.height, 'First config control must clear launcher').toBeLessThanOrEqual(initialLaunchBox.y);
  expect.soft(sliderBox.y, 'Tuning control must clear tabs').toBeGreaterThanOrEqual(scrolledTabBarBox.y + scrolledTabBarBox.height);
  expect.soft(sliderBox.y + sliderBox.height, 'Tuning control must remain above bottom launcher').toBeLessThanOrEqual(launchBox.y);
  expect.soft(initialHit.tab, 'Selected tab center must be unobscured').toBe(true);
  expect.soft(initialHit.firstControl, 'First config control center must be unobscured').toBe(true);
  expect.soft(sliderHit, 'Tuning control center must be unobscured').toBe(true);
});


test('public keyboard-only route reaches and activates Survival', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto('?__osd_public_menu_rdte=keyboard-only', { waitUntil: 'domcontentloaded' });
  expect(response).not.toBeNull();
  expect(response.status()).toBeLessThan(400);

  const dismiss = page.getByRole('button', { name: /got it/i });
  await expect(dismiss).toBeVisible();
  // Do not click, call focus(), or use locator.press(): those can mask a broken
  // real keyboard route. Permit an initially focused dialog action.
  let dismissReached = await dismiss.evaluate(el => document.activeElement === el);
  for (let i = 0; i < 80 && !dismissReached; i += 1) {
    await page.keyboard.press('Tab');
    dismissReached = await dismiss.evaluate(el => document.activeElement === el);
  }
  expect(dismissReached, 'Onboarding dismissal must be reachable using only Tab').toBe(true);
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dismiss).toBeHidden();

  const menu = page.getByTestId('main-menu');
  const survival = menu.getByRole('button', { name: 'SURVIVAL', exact: true });
  await expect(survival).toBeVisible();
  // Preserve the genuine keyboard gate; capture the actual focus sequence on
  // success or failure to distinguish browser traversal from app focus resets.
  const focusTrace = [];
  async function recordFocus(step) {
    focusTrace.push(await page.evaluate(step => {
      const el = document.activeElement;
      return { step, tag: el?.tagName, id: el?.id, role: el?.getAttribute('role'),
        label: el?.getAttribute('aria-label'), tabIndex: el?.tabIndex,
        inert: !!el?.closest('[inert]'), selected: Array.from(document.querySelectorAll('[role=tab][aria-selected=true]')).map(t => t.id),
        documentHasFocus: document.hasFocus() };
    }, step));
  }
  await recordFocus(0);
  let reached = await survival.evaluate(el => document.activeElement === el);
  for (let i = 1; i <= 80 && !reached; i += 1) {
    await page.keyboard.press('Tab');
    await recordFocus(i);
    reached = await survival.evaluate(el => document.activeElement === el);
  }
  await testInfo.attach('keyboard-focus-traversal', { body: JSON.stringify(focusTrace, null, 2), contentType: 'application/json' });
  console.log('PUBLIC_KEYBOARD_FOCUS ' + JSON.stringify(focusTrace));
  expect(reached, 'A keyboard-only user must reach the main Survival action by Tab').toBe(true);
  await expect(survival).toBeFocused();
  await expect(survival).toBeInViewport();
  expect(await survival.evaluate(el => el.matches(':focus-visible')), 'Keyboard focus must match :focus-visible').toBe(true);
  await page.screenshot({ path: testInfo.outputPath('keyboard-focus-survival.png') });
  await page.keyboard.press('Shift+Tab');
  expect(await survival.evaluate(el => document.activeElement === el), 'Reverse traversal must leave Survival').toBe(false);
  await page.keyboard.press('Tab');
  await expect(survival).toBeFocused();
  await page.keyboard.press('Enter');
  if (await menu.isVisible()) {
    // The current first-player quick-launch contract can require a second
    // explicit keyboard launch from the selected pilot card.
    await expect(survival).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(menu).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('keyboard-only-survival.png') });
});


// Bind the document and executable/style assets actually delivered to the browser,
// including a second navigation in the same context. HTTP probes alone cannot do this.
test('public browser consumes the qualified document and app assets on fresh and repeat navigation', async ({ page }, testInfo) => {
  const { execFileSync } = require('node:child_process');
  const { createHash } = require('node:crypto');
  const path = require('node:path');
  expect(process.env.RUNNER_TEMP, 'Canonical artifact directory is required').toBeTruthy();
  const archive = path.join(process.env.RUNNER_TEMP, 'osd-canonical', 'osd-spa.tar.gz');
  const manifest = JSON.parse(execFileSync('python3', [
    path.join(__dirname, 'verify-served-release.py'), '--manifest', archive
  ], { encoding: 'utf8' }));
  const base = new URL(process.env.DEPLOYED_BASE_URL || 'https://mark-e-deyoung.github.io/open-space-duel/');
  // The only alternative is the isolated exact-artifact runner origin.
  expect(['https://mark-e-deyoung.github.io/open-space-duel/', 'http://127.0.0.1:4173/open-space-duel/']).toContain(base.href);
  const appAssets = Object.keys(manifest).filter(name =>
    name.startsWith('assets/') && /\.(?:js|css)$/.test(name));
  expect(appAssets.some(name => name.endsWith('.js')), 'Canonical app script is required').toBe(true);
  expect(appAssets.some(name => name.endsWith('.css')), 'Canonical app stylesheet is required').toBe(true);

  async function observeNavigation(label, navigate) {
    const pending = [];
    const observe = response => {
      const url = new URL(response.url());
      const kind = response.request().resourceType();
      if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
          !['document', 'script', 'stylesheet'].includes(kind)) return;
      const name = decodeURIComponent(url.pathname.slice(base.pathname.length)) || 'index.html';
      // Capture immediately; do not rely on resource timing metadata or an extra fetch.
      pending.push((async () => {
        try {
          const body = await response.body();
          return { name, kind, status: response.status(), serviceWorker: response.fromServiceWorker(),
            size: body.length, sha256: createHash('sha256').update(body).digest('hex') };
        } catch (error) {
          return { name, kind, status: response.status(), error: String(error) };
        }
      })());
    };
    page.on('response', observe);
    try {
      await navigate();
      await page.waitForLoadState('load');
      await expect(page.getByTestId('main-menu')).toBeVisible();
    } finally {
      page.off('response', observe);
    }
    const observed = await Promise.all(pending);
    await testInfo.attach('browser-consumed-' + label, {
      body: JSON.stringify(observed, null, 2), contentType: 'application/json'
    });
    for (const row of observed) {
      expect(row.error, label + ': body unavailable for ' + row.name).toBeUndefined();
      expect(row.status, label + ': response status for ' + row.name).toBeGreaterThanOrEqual(200);
      expect(row.status, label + ': response status for ' + row.name).toBeLessThan(400);
      expect(manifest[row.name], label + ': unexpected application resource ' + row.name).toBeDefined();
      expect([row.size, row.sha256], label + ': exact browser bytes for ' + row.name)
        .toEqual(manifest[row.name]);
    }
    const names = new Set(observed.map(row => row.name));
    for (const name of ['index.html', ...appAssets]) {
      expect(names.has(name), label + ': required browser response ' + name).toBe(true);
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await observeNavigation('fresh', async () => {
    await page.goto('?__osd_public_menu_rdte=browser-identity', { waitUntil: 'load' });
    const dismiss = page.getByRole('button', { name: /got it/i });
    await expect(dismiss).toBeVisible();
    await dismiss.click();
  });
  await observeNavigation('repeat', async () => {
    await page.reload({ waitUntil: 'load' });
    const dismiss = page.getByRole('button', { name: /got it/i });
    if (await dismiss.isVisible()) await dismiss.click();
  });
});


// True touch capability, not merely a narrow desktop viewport. Read-only
// public menu checks; no lobby creation, external invitations or backend writes.
for (const viewport of [{width:390,height:844}, {width:568,height:320}]) {
  test('public touch setup target census '+viewport.width+'x'+viewport.height, async ({browser}, testInfo) => {
    const context = await browser.newContext({viewport, hasTouch:true, reducedMotion:'reduce'});
    const page = await context.newPage();
    const evidence = [];
    const violations = [];
    let capabilities = null;
    let touchEvents = [];
    try {
      await page.goto(new URL('?__osd_public_menu_rdte=touch-census', process.env.DEPLOYED_BASE_URL || 'https://mark-e-deyoung.github.io/open-space-duel/').href);
      await expect(page.getByRole('button',{name:/got it/i})).toBeVisible();
      capabilities = await page.evaluate(()=>{
        window.__publicTouchObservation=[];
        for(const type of ['touchstart','pointerdown']) document.addEventListener(type,e=>{
          window.__publicTouchObservation.push({type:e.type,trusted:e.isTrusted,pointerType:e.pointerType||null});
        },{capture:true,passive:true});
        return {maxTouchPoints:navigator.maxTouchPoints,hasTouchStart:'ontouchstart' in window,
          coarse:matchMedia('(pointer: coarse)').matches,anyCoarse:matchMedia('(any-pointer: coarse)').matches};
      });
      await page.getByRole('button',{name:/got it/i}).tap();
      touchEvents = await page.evaluate(()=>window.__publicTouchObservation.slice());
      const menu = page.getByTestId('main-menu');
      await expect(menu).toBeVisible();
      // Match the public application's actual touch detection contract, while
      // requiring a genuine trusted input event independently. Do not spoof
      // missing browser capabilities or silently count a desktop path as touch.
      expect(touchEvents.some(e=>e.trusted&&(e.type==='touchstart'||e.pointerType==='touch')),
        'Native tap must deliver a trusted touch input event').toBe(true);
      expect(capabilities.hasTouchStart||capabilities.maxTouchPoints>0,
        'Browser must advertise at least one product-recognized touch capability').toBe(true);
      await expect(menu.getByRole('button',{name:'LOCAL DUEL',exact:true})).toHaveCount(0);
      const sections = [
        ['PILOT 1', ['regen-callsign-btn','stat-focus-slider']],
        ['MATCH RULES', ['preset-select','music-profile-select','density-slider','flight-model-select','series-select']],
        ['ONLINE', ['host-match-btn','host-manual-btn','manual-invite-input','join-manual-btn','add-friend-btn','leaderboard-btn']]
      ];
      for (const [section, ids] of sections) {
        const tab = menu.getByRole('tab',{name:section,exact:true});
        await tab.tap();
        await expect(tab).toHaveAttribute('aria-selected','true');
        const panel = menu.getByRole('tabpanel',{name:section,exact:true});
        await expect(panel).toBeVisible();
        for (const id of ids) {
          const control = panel.getByTestId(id);
          const count = await control.count();
          if (count !== 1) {
            evidence.push({section,id,count});
            violations.push(id+': expected exactly one target, found '+count);
            continue;
          }
          if (!(await control.isVisible())) {
            evidence.push({section,id,visible:false});
            violations.push(id+': not visible in selected panel');
            continue;
          }
          await control.scrollIntoViewIfNeeded();
          const row = await control.evaluate(el=>{
            const r=el.getBoundingClientRect();
            const x=r.x+r.width/2,y=r.y+r.height/2;
            const hit=document.elementFromPoint(x,y);
            return {width:el.offsetWidth,height:el.offsetHeight,rect:r.toJSON(),
              centerHit:!!hit&&(hit===el||el.contains(hit)),disabled:el.matches(':disabled')};
          });
          evidence.push({section,id,...row});
          if(row.width<44||row.height<44) violations.push(id+': '+row.width+'x'+row.height+' CSS px');
          if(!row.centerHit) violations.push(id+': center obscured after scrolling');
        }
        await page.screenshot({path:testInfo.outputPath('touch-'+section.replaceAll(' ','-')+'.png')});
      }
    } finally {
      const report={browser:testInfo.project.name,viewport,capabilities,touchEvents,evidence,violations};
      console.log('PUBLIC_TOUCH_TARGET_CENSUS '+JSON.stringify(report));
      await testInfo.attach('touch-target-census',{body:JSON.stringify(report,null,2),contentType:'application/json'});
      await context.close();
    }
    expect(violations,'44 CSS px project goal and center hit-testing (not WCAG certification)').toEqual([]);
  });
}


// In-game controls must retain identity and focus across HUD refreshes.
// This is a bounded public DOM observation, not a synthetic game-state hook.
// Explicit focus establishes the starting condition; it is not a claim of
// keyboard-only traversal (qualified independently in the menu).
for (const model of ['arcade', 'inertial']) {
  test('public in-game sound control retains focus during '+model+' gameplay', async ({page}, testInfo) => {
    await page.setViewportSize({width:900,height:700});
    await page.goto('?__osd_public_menu_rdte=hud-focus-'+model, {waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:/got it/i}).click();
    const menu=page.getByTestId('main-menu');
    await menu.getByRole('tab',{name:'MATCH RULES',exact:true}).click();
    const select=menu.getByTestId('flight-model-select');
    await select.selectOption(model);
    await expect(select).toHaveValue(model);
    await menu.getByRole('tab',{name:'PILOT 1',exact:true}).click();
    await menu.getByRole('button',{name:'SURVIVAL',exact:true}).click();
    await expect(menu).toBeHidden();
    const hud=page.getByTestId('hud');
    await expect(hud).toBeVisible();
    await expect(hud.getByTestId('wave-display')).toBeVisible();
    await expect(hud.getByTestId('hud-sound-btn')).toBeVisible();
    const receipt=await page.evaluate(async()=>{
      const hud=document.querySelector('[data-testid="hud"]');
      const selector='[data-testid="hud-sound-btn"]';
      const original=hud.querySelector(selector);
      original.focus();
      const initialFocused=document.activeElement===original;
      const frames=[];
      let mutations=0;
      const observer=new MutationObserver(records=>{mutations+=records.length;});
      observer.observe(hud,{childList:true,subtree:true,attributes:true,characterData:true});
      try {
        for(let i=0;i<20;i++){
          await new Promise(resolve=>requestAnimationFrame(resolve));
          const current=hud.querySelector(selector);
          frames.push({frame:i+1,connected:original.isConnected,sameNode:current===original,
            focused:document.activeElement===current,controlCount:hud.querySelectorAll(selector).length,
            activeId:document.activeElement?.id||null});
        }
        return {initialFocused,mutations,frames};
      } finally {observer.disconnect();}
    });
    console.log('PUBLIC_HUD_FOCUS '+JSON.stringify({model,browser:testInfo.project.name,...receipt}));
    await testInfo.attach('hud-focus-'+model,{body:JSON.stringify(receipt,null,2),contentType:'application/json'});
    await page.screenshot({path:testInfo.outputPath('hud-focus-'+model+'.png')});
    expect(receipt.initialFocused,'Precondition: sound control accepts focus').toBe(true);
    expect(receipt.mutations,'HUD must refresh during observation').toBeGreaterThan(0);
    expect(receipt.frames.filter(f=>!f.connected||!f.sameNode||!f.focused||f.controlCount!==1),
      'Unrelated HUD updates must not replace the focused sound control or lose focus').toEqual([]);
  });
}


// Exercise the public mobile in-game input surface, not just setup menus.
// Trusted native tap delivery and release feedback are distinct from proof of
// sustained thrust/fire, multitouch, sensor permission, or physical hardware.
for (const model of ['arcade','inertial']) {
  for (const viewport of [{width:390,height:844},{width:568,height:320}]) {
    test('public mobile gameplay controls '+model+' '+viewport.width+'x'+viewport.height, async ({browser},testInfo)=>{
      const context=await browser.newContext({viewport,hasTouch:true,reducedMotion:'reduce'});
      const page=await context.newPage();
      const report={model,viewport,browser:testInfo.project.name,controls:[],events:[],errors:[]};
      page.on('pageerror',e=>report.errors.push(String(e)));
      try {
        const base=process.env.DEPLOYED_BASE_URL || 'https://mark-e-deyoung.github.io/open-space-duel/';
        await page.goto(new URL('?__osd_public_menu_rdte=mobile-play',base).href);
        await page.getByRole('button',{name:/got it/i}).tap();
        const menu=page.getByTestId('main-menu');
        await menu.getByRole('tab',{name:'MATCH RULES',exact:true}).tap();
        const select=menu.getByTestId('flight-model-select');
        await select.selectOption(model);
        await expect(select).toHaveValue(model);
        await menu.getByRole('tab',{name:'PILOT 1',exact:true}).tap();
        await menu.getByRole('button',{name:'SURVIVAL',exact:true}).tap();
        if(await menu.isVisible()) await menu.getByRole('button',{name:'SURVIVAL',exact:true}).tap();
        await expect(menu).toBeHidden();
        await expect(page.getByTestId('hud').getByTestId('wave-display')).toBeVisible();
        const joy=page.getByTestId('joypad-container');
        await expect(joy).toBeVisible();
        await page.evaluate(()=>{
          window.__osdPublicJoyEvents=[];
          for(const type of ['touchstart','touchend','pointerdown','pointerup']) {
            document.addEventListener(type,e=>{
              const target=e.target?.closest?.('[data-testid]');
              window.__osdPublicJoyEvents.push({type,id:target?.getAttribute('data-testid')||null,
                trusted:e.isTrusted,pointerType:e.pointerType||null});
            },{capture:true,passive:true});
          }
        });
        const failures=[];
        for(const id of ['joy-fire-btn','joy-alt-btn','joy-shield-btn']) {
          const control=joy.getByTestId(id);
          await expect(control).toHaveCount(1);
          await expect(control).toBeVisible();
          const row=await control.evaluate(el=>{
            const r=el.getBoundingClientRect();
            const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
            return {rect:r.toJSON(),inside:r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
              centerHit:hit===el||el.contains(hit),name:el.textContent,disabled:el.disabled};
          });
          report.controls.push({id,...row});
          if(row.rect.width<44||row.rect.height<44||!row.inside||!row.centerHit||row.disabled) failures.push(id+': geometry or enabled-state violation');
          if(row.centerHit&&row.inside&&!row.disabled) {
            await control.tap();
            await expect(control).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
            report.events=await page.evaluate(()=>window.__osdPublicJoyEvents.slice());
            for(const type of ['touchstart','touchend']) {
              if(!report.events.some(e=>e.id===id&&e.type===type&&e.trusted)) failures.push(id+': missing trusted '+type);
            }
          }
        }
        await page.screenshot({path:testInfo.outputPath('mobile-gameplay-controls.png')});
        expect(failures,'Mobile gameplay controls must be visible, reachable and receive/release trusted touch').toEqual([]);
        expect(report.errors,'No page errors during mobile gameplay').toEqual([]);
      } finally {
        console.log('PUBLIC_MOBILE_GAMEPLAY '+JSON.stringify(report));
        await testInfo.attach('mobile-gameplay-controls',{body:JSON.stringify(report,null,2),contentType:'application/json'});
        await context.close();
      }
    });
  }
}


// Public automation identity contract during real local multiplayer.
// Collect adverse evidence from both visible panels before assertions; never
// resolve ambiguous IDs using .first()/.last() as that masks player identity.
for (const model of ['arcade','inertial']) {
  test('public local duel player panel identity '+model, async ({page},testInfo)=>{
    await page.setViewportSize({width:1100,height:800});
    const receipt={model,browser:testInfo.project.name,frames:[],errors:[]};
    page.on('pageerror',e=>receipt.errors.push(String(e)));
    try {
      await page.goto('?__osd_public_menu_rdte=local-panel-identity-'+model,{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:/got it/i}).click();
      const menu=page.getByTestId('main-menu');
      await menu.getByRole('tab',{name:'MATCH RULES',exact:true}).click();
      const select=menu.getByTestId('flight-model-select');
      await select.selectOption(model);
      await expect(select).toHaveValue(model);
      const launch=menu.getByRole('button',{name:'LOCAL DUEL',exact:true});
      await expect(launch).toBeVisible();
      await launch.click();
      if(await menu.isVisible()) await launch.click();
      await expect(menu).toBeHidden();
      const hud=page.getByTestId('hud');
      await expect(hud).toBeVisible();
      await expect(hud.getByTestId('wave-display')).toBeVisible();
      receipt.frames=await hud.evaluate(async root=>{
        const frames=[];
        for(let i=0;i<20;i++){
          await new Promise(resolve=>requestAnimationFrame(resolve));
          const panels=Array.from(root.querySelectorAll('[data-testid="p1-stats"],[data-testid="p2-stats"]')).map(el=>{
            const r=el.getBoundingClientRect();
            return {id:el.getAttribute('data-testid'),text:el.textContent.trim(),
              visible:r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden',x:r.x,width:r.width};
          });
          frames.push({frame:i+1,panels});
        }
        return frames;
      });
      await page.screenshot({path:testInfo.outputPath('local-duel-panel-identity.png')});
      expect(receipt.frames.every(f=>f.panels.filter(p=>p.visible).length===2),
        'Both player panels must be visible during actual local duel').toBe(true);
      expect(receipt.frames.filter(f=>{
        const visible=f.panels.filter(p=>p.visible);
        return visible.filter(p=>p.id==='p1-stats').length!==1||visible.filter(p=>p.id==='p2-stats').length!==1;
      }),'Each player must have a distinct stable automation locator').toEqual([]);
      expect(receipt.errors,'No page errors during local duel').toEqual([]);
    } finally {
      console.log('PUBLIC_LOCAL_DUEL_PANEL_IDENTITY '+JSON.stringify(receipt));
      await testInfo.attach('local-duel-panel-identity',{body:JSON.stringify(receipt,null,2),contentType:'application/json'});
    }
  });
}


// Black-box native keyboard pause/resume contract. Hold and repeat Escape
// through actual animation frames; each physical key cycle toggles only once.
// Exercise both public modes/models; never mutate game state through hooks.
for (const model of ['arcade','inertial']) {
  for (const mode of ['SURVIVAL','LOCAL DUEL']) {
    test('public native pause input cycle '+model+' '+mode, async ({page},testInfo)=>{
      await page.setViewportSize({width:1100,height:800});
      const report={model,mode,browser:testInfo.project.name,phases:[],events:[],errors:[]};
      page.on('pageerror',e=>report.errors.push(String(e)));
      try {
        await page.goto('?__osd_public_menu_rdte=pause-cycle-'+model+'-'+mode.replaceAll(' ','-'),{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:/got it/i}).click();
        const menu=page.getByTestId('main-menu');
        await menu.getByRole('tab',{name:'MATCH RULES',exact:true}).click();
        const select=menu.getByTestId('flight-model-select');
        await select.selectOption(model);
        await expect(select).toHaveValue(model);
        const launch=menu.getByRole('button',{name:mode,exact:true});
        await launch.click();
        if(await menu.isVisible()) await launch.click();
        await expect(menu).toBeHidden();
        const hud=page.getByTestId('hud');
        await expect(hud.getByTestId('wave-display')).toBeVisible();
        const banner=hud.getByTestId('paused-banner');
        await expect(banner).toBeHidden();
        // Gameplay focus, established with a real pointer interaction, not blur()
        // or a forced synthetic focus event. Do not click on HUD controls.
        await page.mouse.click(550,400);
        const focus=await page.evaluate(()=>{
          const el=document.activeElement;
          return {tag:el?.tagName,id:el?.id,nativeControl:!!el?.closest('button,input,select,textarea,a[href],[contenteditable],[role="dialog"]')};
        });
        report.focus=focus;
        expect(focus.nativeControl,'Gameplay focus must not belong to a native form control').toBe(false);
        await page.evaluate(()=>{
          window.__osdPublicPauseEvents=[];
          for(const type of ['keydown','keyup']) window.addEventListener(type,e=>{
            if(e.code==='Escape') window.__osdPublicPauseEvents.push({type,code:e.code,repeat:e.repeat,trusted:e.isTrusted});
          },{capture:true,passive:true});
        });
        const sample=async(name,paused)=>{
          const frames=await hud.evaluate(async root=>{
            const samples=[];
            for(let i=0;i<20;i++){
              await new Promise(resolve=>requestAnimationFrame(resolve));
              const el=root.querySelector('[data-testid="paused-banner"]');
              samples.push(!!el&&el.getBoundingClientRect().width>0&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none');
            }
            return samples;
          });
          report.phases.push({name,paused,frames});
          expect(frames.every(v=>v===paused),'Pause banner remains '+paused+' throughout '+name).toBe(true);
          await page.screenshot({path:testInfo.outputPath('pause-'+name+'.png')});
        };
        await page.keyboard.down('Escape');
        await expect(banner).toBeVisible();
        await sample('held',true);
        await page.keyboard.down('Escape'); // trusted native repeat while held
        await sample('repeated',true);
        await page.keyboard.up('Escape');
        await sample('released',true);
        await page.keyboard.down('Escape');
        await expect(banner).toBeHidden();
        await sample('resumed-held',false);
        await page.keyboard.up('Escape');
        await sample('resumed-released',false);
        report.events=await page.evaluate(()=>window.__osdPublicPauseEvents.slice());
        expect(report.events.filter(e=>e.trusted&&e.type==='keydown'&&!e.repeat)).toHaveLength(2);
        expect(report.events.some(e=>e.trusted&&e.type==='keydown'&&e.repeat)).toBe(true);
        expect(report.events.filter(e=>e.trusted&&e.type==='keyup')).toHaveLength(2);
        expect(report.errors).toEqual([]);
      } finally {
        await page.keyboard.up('Escape').catch(()=>{});
        report.events=await page.evaluate(()=>window.__osdPublicPauseEvents?.slice()||[]).catch(()=>[]);
        console.log('PUBLIC_PAUSE_INPUT_CYCLE '+JSON.stringify(report));
        await testInfo.attach('pause-input-cycle',{body:JSON.stringify(report,null,2),contentType:'application/json'});
      }
    });
  }
}


// Public visual regression: observe the transient, real initial-spawn HUD label
// against the real fullscreen control. No game-state injection or private hooks.
for (const model of ['arcade','inertial']) {
  for (const viewport of [{width:390,height:844},{width:568,height:320}]) {
    test('public mobile respawn label separation '+model+' '+viewport.width+'x'+viewport.height, async ({browser},testInfo)=>{
      const context=await browser.newContext({viewport,hasTouch:true,reducedMotion:'reduce'});
      const page=await context.newPage();
      const report={model,viewport,browser:testInfo.project.name,frames:[],errors:[]};
      page.on('pageerror',e=>report.errors.push(String(e)));
      try {
        const base=process.env.DEPLOYED_BASE_URL || 'https://mark-e-deyoung.github.io/open-space-duel/';
        await page.goto(new URL('?__osd_public_menu_rdte=respawn-layout',base).href);
        await page.getByRole('button',{name:/got it/i}).tap();
        const menu=page.getByTestId('main-menu');
        await menu.getByRole('tab',{name:'MATCH RULES',exact:true}).tap();
        const select=menu.getByTestId('flight-model-select');
        await select.selectOption(model);
        await expect(select).toHaveValue(model);
        await menu.getByRole('tab',{name:'PILOT 1',exact:true}).tap();
        // Start observing before launch so a short-lived initial spawn status
        // cannot be missed by a slow browser or by later locator waits.
        await page.evaluate(()=>{
          window.__osdPublicRespawnFrames=[];
          const rect=e=>{
            const r=e.getBoundingClientRect(),s=getComputedStyle(e);
            return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&s.opacity!=='0'?r.toJSON():null;
          };
          const sample=()=>{
            const root=document.querySelector('[data-testid="hud"]');
            if(root&&rect(root)){
              const button=root.querySelector('[data-testid="fullscreen-btn"]');
              const control=button&&rect(button);
              const labels=Array.from(root.querySelectorAll('div,span')).filter(e=>e.childElementCount===0&&/^(?:✨\s*)?RESPAWN$/i.test(e.textContent.trim())).map(e=>{
                if(!rect(e))return null;
                const range=document.createRange();range.selectNodeContents(e);
                const r=range.getBoundingClientRect();
                return r.width>0&&r.height>0?r.toJSON():null;
              }).filter(Boolean);
              if(labels.length&&window.__osdPublicRespawnFrames.length<120){
                const overlaps=control?labels.map(r=>Math.max(0,Math.min(r.right,control.right)-Math.max(r.left,control.left))*Math.max(0,Math.min(r.bottom,control.bottom)-Math.max(r.top,control.top))):[];
                window.__osdPublicRespawnFrames.push({control,labels,overlaps});
              }
            }
            requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        });
        const launch=menu.getByRole('button',{name:'SURVIVAL',exact:true});
        await launch.tap();
        if(await menu.isVisible())await launch.tap();
        await expect(menu).toBeHidden();
        await expect(page.getByTestId('hud').getByTestId('wave-display')).toBeVisible();
        await expect.poll(()=>page.evaluate(()=>window.__osdPublicRespawnFrames.length),{timeout:3500}).toBeGreaterThan(0);
        await page.screenshot({path:testInfo.outputPath('mobile-initial-respawn.png')});
        report.frames=await page.evaluate(()=>window.__osdPublicRespawnFrames.slice());
        report.fullscreenPresent=report.frames.some(f=>f.control);
        report.overlapFrames=report.frames.filter(f=>f.overlaps.some(area=>area>0));
        expect(report.fullscreenPresent,'Fullscreen capability not observed: separation is not qualified on this browser').toBe(true);
        expect(report.overlapFrames,'Visible respawn glyph bounds must not intersect fullscreen control').toEqual([]);
        expect(report.errors).toEqual([]);
      } finally {
        report.frames=await page.evaluate(()=>window.__osdPublicRespawnFrames?.slice()||[]).catch(()=>[]);
        console.log('PUBLIC_RESPAWN_LAYOUT '+JSON.stringify(report));
        await testInfo.attach('respawn-layout',{body:JSON.stringify(report,null,2),contentType:'application/json'});
        await context.close();
      }
    });
  }
}
