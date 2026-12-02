// Capture every Talk2Me screen from the web build at a phone-sized viewport.
// Usage: node scripts/screenshots/capture.js [outDir=docs/screens] [baseUrl]
// Needs the web build served with the cross-origin isolation headers (see docs/SPEC.md).
const { chromium } = require('playwright');
const path = require('path');
const { install } = require('./mock');

const here = path.dirname(require.resolve('./mock'));

const out = process.argv[2] || 'docs/screens';
const base = process.argv[3] || 'http://localhost:8081';
const W = 390;
const H = 844;

(async () => {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  let offline = false;

  async function newCtx() {
    const ctx = await browser.newContext({
      viewport: { width: W, height: H },
      deviceScaleFactor: 2,
      hasTouch: true,
      permissions: ['camera'],
    });
    await install(ctx, { offline: () => offline });
    const page = await ctx.newPage();
    page.on('dialog', (d) => {
      console.log('dialog:', d.message().replace(/\n+/g, ' | '));
      return d.type() === 'confirm' ? d.dismiss() : d.accept();
    });
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    return { ctx, page };
  }

  const settle = (page, ms = 900) => page.waitForTimeout(ms);
  const btn = (page, name) => page.getByRole('button', { name, exact: true }).first();

  async function shot(page, name) {
    await settle(page, 500);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    console.log('saved', name);
  }

  /** Grow the viewport to the scroll content so a long carer screen fits in one image. */
  async function fullShot(page, name) {
    await settle(page, 500);
    const extra = await page.evaluate(() => {
      let best = 0;
      for (const el of document.querySelectorAll('div')) {
        const over = el.scrollHeight - el.clientHeight;
        const style = getComputedStyle(el);
        if (over > best && /(auto|scroll)/.test(style.overflowY)) best = over;
      }
      return best;
    });
    if (extra > 0) await page.setViewportSize({ width: W, height: H + extra });
    await settle(page, 600);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    if (extra > 0) await page.setViewportSize({ width: W, height: H });
    console.log('saved', name, extra > 0 ? `(full length, +${extra}px)` : '');
  }

  // ---- First run offline: word-only tiles ----
  offline = true;
  {
    const { ctx, page } = await newCtx();
    await page.goto(base);
    await settle(page, 5000);
    await shot(page, 'board-first-run-offline');
    await ctx.close();
  }
  offline = false;

  // ---- Communicator journey ----
  const { page } = await newCtx();
  await page.goto(base);
  await page.getByRole('button', { name: 'Drink', exact: true }).waitFor();
  await settle(page, 4000); // pictures fill in the background
  await shot(page, 'board-home');

  await btn(page, 'Drink').click();
  await shot(page, 'board-home-spoken');

  await btn(page, 'Carer settings').click();
  await shot(page, 'board-carer-hint');
  await settle(page, 2500);

  await btn(page, 'Food and drink').click();
  await page.getByRole('button', { name: 'Biscuit', exact: true }).waitFor();
  await btn(page, 'Water').click();
  await shot(page, 'board-food');

  await btn(page, 'Home').click();
  await btn(page, 'Feelings').waitFor();
  await btn(page, 'Feelings').click();
  await btn(page, 'Happy').waitFor();
  await shot(page, 'board-feelings');
  await btn(page, 'Home').click();
  await btn(page, 'Drink').waitFor();

  // ---- Into the carer area: press and hold ⚙ ----
  const gear = btn(page, 'Carer settings');
  const box = await gear.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await settle(page, 1900);
  await page.mouse.up();
  await settle(page, 800);
  if (!page.url().includes('/carer')) {
    console.log('long press did not navigate, going directly');
    await page.goto(`${base}/carer`);
  }
  await btn(page, 'Back to talking').waitFor();
  await fullShot(page, 'carer-settings');

  // ---- Edit the Home board ----
  await btn(page, 'Edit Home').click();
  await btn(page, 'Add a picture').waitFor();
  await fullShot(page, 'carer-edit-board');

  // ---- Add a picture: empty form shows what is missing ----
  await btn(page, 'Add a picture').click();
  await btn(page, 'Search symbols').waitFor();
  await fullShot(page, 'carer-add-picture');

  // ---- Search ARASAAC (mocked) ----
  await page.getByLabel('Word on the button', { exact: true }).fill('Cup');
  await btn(page, 'Search symbols').click();
  await page.getByRole('button', { name: 'Use picture: cup', exact: true }).waitFor();
  await shot(page, 'carer-arasaac-picker');
  await btn(page, 'Use picture: cup').click();
  await settle(page);
  await page.getByLabel('What it says (optional)', { exact: true }).fill('Can I have a cup please');
  await fullShot(page, 'carer-add-picture-arasaac');
  await btn(page, 'Save').click();
  await btn(page, 'Add a picture').waitFor();

  // ---- Add a picture from the photo library ----
  await btn(page, 'Add a picture').click();
  await btn(page, 'Choose a photo').waitFor();
  {
    const chooser = page.waitForEvent('filechooser', { timeout: 8000 });
    await btn(page, 'Choose a photo').click();
    const fc = await chooser;
    await fc.setFiles(path.join(here, 'mug.jpg'));
  }
  await settle(page, 2500);
  await page.getByLabel('Word on the button', { exact: true }).fill('My mug');
  await page.getByRole('radio', { name: 'Orange (things)' }).click();
  await fullShot(page, 'carer-add-picture-photo');
  await btn(page, 'Save').click();
  await btn(page, 'Add a picture').waitFor();

  // ---- Take a photo (web: browser camera / file capture) ----
  await btn(page, 'Add a picture').click();
  await btn(page, 'Take a photo').waitFor();
  {
    const chooser = page.waitForEvent('filechooser', { timeout: 8000 }).catch(() => null);
    await btn(page, 'Take a photo').click();
    const fc = await chooser;
    if (fc) {
      console.log(
        'camera opened a file chooser, capture attr:',
        await fc.element().getAttribute('capture'),
      );
      await fc.setFiles(path.join(here, 'tv.jpg'));
    } else console.log('camera: no file chooser');
  }
  await settle(page, 2500);
  await page.getByLabel('Word on the button', { exact: true }).fill('YouTube');
  await page.getByRole('radio', { name: 'Open an app or website' }).click();
  await page.getByLabel('Web address or app link', { exact: true }).fill('youtube.com');
  await page.getByRole('radio', { name: 'Red (stop/urgent)' }).click();
  await fullShot(page, 'carer-add-picture-link');
  await btn(page, 'Save').click();
  await btn(page, 'Add a picture').waitFor();
  await fullShot(page, 'carer-edit-board-after');

  // ---- Edit an existing folder tile ----
  await btn(page, 'Edit Food and drink').click();
  await btn(page, 'Search symbols').waitFor();
  await fullShot(page, 'carer-edit-picture-folder');
  await page.goBack();
  await btn(page, 'Add a picture').waitFor();

  // ---- Try the board ----
  await btn(page, 'Try this board').click();
  await btn(page, 'Drink').waitFor();
  await settle(page, 1500);
  await shot(page, 'board-home-edited');
  await page.goBack();
  await btn(page, 'Add a picture').waitFor();

  // ---- Grid size: presets and how they look on the board ----
  const preset = (name) => page.getByRole('radio', { name: new RegExp(`^${name}:`) }).click();
  await preset('Extra large');
  await settle(page);
  await fullShot(page, 'carer-edit-board-grid');
  await btn(page, 'Try this board').click();
  await btn(page, 'Drink').waitFor();
  await settle(page, 1500);
  await shot(page, 'board-grid-extra-large');
  await page.goBack();
  await btn(page, 'Add a picture').waitFor();
  await preset('Small');
  await settle(page);
  await btn(page, 'Try this board').click();
  await btn(page, 'Drink').waitFor();
  await settle(page, 1500);
  await shot(page, 'board-grid-small');
  // A narrow, low-end Android phone: the 6 × 5 board drops columns to stay pressable.
  await page.setViewportSize({ width: 320, height: 568 });
  await settle(page, 1200);
  await shot(page, 'board-grid-small-narrow-phone');
  await page.setViewportSize({ width: W, height: H });
  await page.goBack();
  await btn(page, 'Add a picture').waitFor();
  await preset('Medium');
  await settle(page);

  // ---- ARASAAC picker when offline ----
  offline = true;
  await btn(page, 'Add a picture').click();
  await page.getByLabel('Word on the button', { exact: true }).fill('Bus');
  await btn(page, 'Search symbols').click();
  await page.getByText('Could not reach ARASAAC').waitFor();
  await shot(page, 'carer-arasaac-picker-offline');
  offline = false;
  await btn(page, 'Close').click();
  await page.goBack();
  await btn(page, 'Add a picture').waitFor();
  await page.goBack();
  await btn(page, 'Back to talking').waitFor();

  // ---- New empty board ----
  await page.getByLabel('New board', { exact: true }).fill('School');
  await btn(page, 'Create').click();
  await btn(page, 'Add a picture').waitFor();
  await fullShot(page, 'carer-edit-board-new');
  await btn(page, 'Try this board').click();
  await settle(page, 1200);
  await shot(page, 'board-empty');
  await page.goBack();
  await btn(page, 'Add a picture').waitFor();
  await page.goBack();
  await btn(page, 'Back to talking').waitFor();

  // ---- Activity ----
  await btn(page, 'See activity').click();
  await page.getByText('Most used').waitFor();
  await fullShot(page, 'carer-activity');
  await page.goBack();
  await btn(page, 'Back to talking').waitFor();

  // ---- Several people on one device ----
  await page.getByLabel('Add a person', { exact: true }).fill('Sam');
  await btn(page, 'Add').click();
  await page.getByRole('radio', { name: 'Sam' }).waitFor();
  await settle(page, 1000);
  await fullShot(page, 'carer-settings-add-person');

  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
