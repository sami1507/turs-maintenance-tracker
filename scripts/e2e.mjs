/**
 * Browser checks against a running Turs instance (default http://localhost:4000).
 *
 *   node scripts/e2e.mjs                 # walk the main user journey and assert on it
 *   node scripts/e2e.mjs --shots=ar      # capture README screenshots (Arabic UI)
 *   node scripts/e2e.mjs --shots=en      # capture README screenshots (English UI)
 *   node scripts/e2e.mjs --a11y          # axe-core scan of every screen, both themes
 *
 * Needs a Chrome/Chromium binary: set CHROME_PATH, or have one in a usual place.
 * The journey writes data (a fault, a note, a part movement), so run it against
 * a database you are happy to reset afterwards (`npm run db:reset`).
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:4000';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shotsDir = resolve(root, 'docs/screenshots');
const shotsArg = process.argv.find((a) => a.startsWith('--shots='))?.split('=')[1];
const a11yMode = process.argv.includes('--a11y');

const chromePath =
  process.env.CHROME_PATH ??
  [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].find((p) => existsSync(p));
if (!chromePath) {
  console.error('No Chrome found. Set CHROME_PATH to a Chrome or Chromium executable.');
  process.exit(2);
}

const browser = await chromium.launch({ executablePath: chromePath, args: ['--no-sandbox'] });
let failures = 0;
const consoleErrors = [];

function check(label, ok, detail = '') {
  if (ok) console.log(`  ✓ ${label}`);
  else {
    failures++;
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

/** True once the element shows up; false if it never does. Avoids racing the network. */
const seen = (locator) =>
  locator
    .first()
    .waitFor({ state: 'visible', timeout: 6000 })
    .then(() => true)
    .catch(() => false);

async function open({
  locale,
  role,
  viewport = { width: 1440, height: 900 },
  colorScheme = 'light',
  mobile = false,
}) {
  const context = await browser.newContext({
    locale,
    viewport,
    colorScheme,
    deviceScaleFactor: 2,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  await page.goto(`${BASE}/login`);
  if (role) {
    await page.locator(`.demo__buttons button >> nth=${role === 'supervisor' ? 0 : 1}`).click();
    await page.waitForURL(`${BASE}/`);
    await page.locator('.plate').first().waitFor();
  }
  return { context, page };
}

async function shot(page, name, { fullPage = false } = {}) {
  mkdirSync(shotsDir, { recursive: true });
  // Let entrance animations and web fonts settle.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  const original = page.viewportSize();
  if (fullPage) {
    // Grow the viewport to the page instead of stitching, so the sticky rail spans the whole shot.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: original.width, height: Math.max(original.height, height) });
    await page.waitForTimeout(150);
  }
  await page.screenshot({ path: resolve(shotsDir, `${name}.png`) });
  if (fullPage) await page.setViewportSize(original);
  console.log(`  ▸ docs/screenshots/${name}.png`);
}

// ---------------------------------------------------------------------------

async function captureScreenshots(lang) {
  const locale = lang === 'ar' ? 'ar' : 'en-GB';
  console.log(`Screenshots (${lang})`);

  {
    const { context, page } = await open({ locale });
    await shot(page, `login-${lang}`);
    await context.close();
  }
  {
    const { context, page } = await open({ locale, role: 'supervisor' });
    await shot(page, `floor-${lang}`, { fullPage: true });

    await page.locator('.plate__stop').first().click();
    await page.locator('.timeline').waitFor();
    await shot(page, `order-${lang}`, { fullPage: true });

    await page.goto(`${BASE}/insights`);
    await page.locator('.pareto').waitFor();
    await shot(page, `insights-${lang}`, { fullPage: true });

    await page.goto(`${BASE}/handover`);
    await page.locator('.shift-banner').waitFor();
    await shot(page, `handover-${lang}`, { fullPage: true });

    await page.goto(`${BASE}/parts`);
    await page.locator('.table').waitFor();
    await shot(page, `parts-${lang}`, { fullPage: true });

    await page.goto(`${BASE}/`);
    await page.locator('.page-head__actions .btn--primary').click();
    await page.locator('dialog[open] select').first().selectOption({ index: 1 });
    await shot(page, `report-${lang}`);
    await context.close();
  }
  {
    // Phone, dark scheme.
    const { context, page } = await open({
      locale,
      role: 'technician',
      viewport: { width: 390, height: 844 },
      colorScheme: 'dark',
      mobile: true,
    });
    await shot(page, `floor-${lang}-mobile-dark`);
    await page.locator('.plate__stop').first().click();
    await page.locator('.timeline').waitFor();
    await shot(page, `order-${lang}-mobile-dark`);
    await context.close();
  }
}

/** Run axe-core on every screen in both languages and colour schemes. */
async function accessibilityScan() {
  const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  const screens = [
    ['floor', '/'],
    ['faults', '/orders?status=all'],
    ['work order', null],
    ['parts', '/parts'],
    ['insights', '/insights'],
    ['handover', '/handover'],
  ];
  for (const [locale, colorScheme] of [
    ['en-GB', 'light'],
    ['ar', 'dark'],
  ]) {
    console.log(`Accessibility scan (${locale}, ${colorScheme})`);
    const scan = async (page, label) => {
      await page.waitForTimeout(700); // entrance animations fade content in
      await page.evaluate(axeSource);
      const { violations } = await page.evaluate(() =>
        window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] }),
      );
      check(`${label}: no axe violations`, violations.length === 0);
      for (const v of violations) {
        console.log(
          `      ${v.impact} · ${v.id} · ${v.nodes.length} node(s) · ${v.nodes[0].target.join(' ')}`,
        );
        console.log(`        ${v.nodes[0].failureSummary?.split('\n').slice(0, 2).join(' ')}`);
      }
    };
    const anon = await open({ locale, colorScheme });
    await anon.page.locator('.demo').waitFor();
    await scan(anon.page, 'sign in');
    await anon.context.close();

    const { context, page } = await open({ locale, colorScheme, role: 'supervisor' });
    for (const [label, path] of screens) {
      if (path) await page.goto(`${BASE}${path}`);
      else {
        await page.goto(`${BASE}/`);
        await page.locator('.plate__stop').first().click();
        await page.locator('.timeline').waitFor();
      }
      await page.locator('.page-head').waitFor();
      await page.waitForLoadState('networkidle');
      await scan(page, label);
    }
    // A dialog with a form.
    await page.goto(`${BASE}/`);
    await page.locator('.page-head__actions .btn--primary').click();
    await page.locator('dialog[open] form').waitFor();
    await scan(page, 'report dialog');
    await context.close();
  }
}

async function journey() {
  console.log('Journey: technician reports, fixes and closes a stoppage');
  const { context, page } = await open({ locale: 'en-GB', role: 'technician' });

  check('floor shows the seeded stoppage on CT-03', (await page.locator('.plate--down').count()) === 1);
  check('<html> is LTR in English', (await page.getAttribute('html', 'dir')) === 'ltr');

  // Report a line-stopping fault on FW-01.
  await page
    .locator('.plate', { hasText: 'FW-01' })
    .getByRole('button', { name: /Report a fault on FW-01/ })
    .click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByRole('button', { name: 'Report fault' }).click();
  check(
    'empty report is rejected with a field message',
    await seen(dialog.getByText('This field is required.')),
  );
  await dialog.getByLabel('What is happening?').fill('E2E: cross-seal jaw temperature dropping');
  await dialog.getByText('The machine is stopped').click();
  await dialog.getByRole('button', { name: 'Report fault' }).click();
  await page.waitForURL(/\/orders\/\d+$/);
  const orderUrl = page.url();
  check(
    'report opens the new work order',
    await seen(page.getByRole('heading', { name: /E2E: cross-seal/ })),
  );
  check(
    'downtime clock is running',
    /^\d{2}:\d{2}:\d{2}$/.test(await page.locator('.meter__value').innerText()),
  );

  // A second stoppage on the same machine must be refused.
  await page.goto(`${BASE}/`);
  await page
    .locator('.plate', { hasText: 'FW-01' })
    .getByRole('button', { name: /Report a fault on FW-01/ })
    .click();
  await dialog.getByLabel('What is happening?').fill('E2E: duplicate stoppage');
  await dialog.getByText('The machine is stopped').click();
  await dialog.getByRole('button', { name: 'Report fault' }).click();
  check(
    'second stoppage on the same machine is refused',
    await seen(dialog.getByText(/already has an open stoppage/)),
  );
  await dialog.getByRole('link', { name: /Open the existing stoppage/ }).click();
  await page.waitForURL(orderUrl);

  // Pick it up, leave a note, use a part.
  await page.getByRole('button', { name: 'Pick up this job' }).click();
  await page.getByText('In progress').first().waitFor();
  await page.getByLabel('Add a note').fill('Lower jaw heater reads open circuit.');
  await page.getByRole('button', { name: 'Post note' }).click();
  await page.locator('.timeline__note', { hasText: 'open circuit' }).waitFor();
  check('note appears in the timeline', true);

  await page
    .getByLabel('Part', { exact: true })
    .selectOption({ label: 'HTR-CRT-500 · Cartridge heater 500 W (4 in stock)' })
    .catch(() => undefined);
  const partSelect = page.getByLabel('Part', { exact: true });
  const heater = await partSelect.locator('option', { hasText: 'HTR-CRT-500' }).getAttribute('value');
  await partSelect.selectOption(heater);
  await page.getByLabel('Quantity').fill('999');
  await page.getByRole('button', { name: 'Take from stock' }).click();
  check(
    'taking more than the shelf holds is refused',
    await seen(page.getByText(/Not enough in stock\. Only \d+ available\./)),
  );
  await partSelect.selectOption(heater);
  await page.getByLabel('Quantity').fill('1');
  await page.getByRole('button', { name: 'Take from stock' }).click();
  await page.locator('.used-list', { hasText: 'HTR-CRT-500' }).waitFor();
  check('part is listed on the work order', true);

  // Close it out.
  await page.getByRole('button', { name: 'Close out' }).click();
  await dialog.getByLabel('Cause category').selectOption('electrical');
  await dialog.getByLabel('Root cause').fill('Open-circuit cartridge heater in the lower jaw');
  await dialog.getByLabel('What fixed it').fill('Replaced the heater');
  await dialog.getByRole('button', { name: 'Close fault' }).click();
  await page.locator('.meter--done').waitFor();
  check('work order is closed with its downtime recorded', await seen(page.getByText('Was down for')));

  // The data really changed: stock went down, and survives a full reload.
  await page.goto(`${BASE}/parts`);
  const heaterRow = page.locator('tr', { hasText: 'HTR-CRT-500' });
  await heaterRow.waitFor();
  const stockAfter = (await heaterRow.locator('.qty').first().innerText()).trim();
  check('heater stock dropped from 4 to 3', stockAfter === '3', `got ${stockAfter}`);
  check(
    'technician sees no stock-management buttons',
    (await page.getByRole('button', { name: 'Adjust stock' }).count()) === 0,
  );

  // Other screens render with data.
  await page.goto(`${BASE}/insights`);
  await page.locator('.pareto').waitFor();
  check('insights show a Pareto chart', (await page.locator('.pareto__bar').count()) > 3);
  await page.goto(`${BASE}/handover`);
  await page.locator('.shift-banner').waitFor();
  check('handover lists the closed fault', await seen(page.getByText(/E2E: cross-seal/).first()));

  // Arabic + RTL.
  await page.goto(`${BASE}/`);
  await page.getByRole('button', { name: 'العربية' }).first().click();
  check('switching to Arabic flips the document to RTL', (await page.getAttribute('html', 'dir')) === 'rtl');
  check('Arabic navigation is shown', await seen(page.getByRole('link', { name: 'قطع الغيار' })));
  await page.reload();
  check('language choice survives a reload', (await page.getAttribute('html', 'lang')) === 'ar');

  // Unknown route.
  await page.goto(`${BASE}/nowhere`);
  check('unknown routes show a 404 page', await seen(page.getByText('404')));
  await context.close();

  console.log('Journey: supervisor manages stock');
  const sup = await open({ locale: 'en-GB', role: 'supervisor' });
  await sup.page.goto(`${BASE}/parts`);
  const row = sup.page.locator('tr', { hasText: 'HTR-CRT-500' });
  await row.getByRole('button', { name: 'Adjust stock' }).click();
  const supDialog = sup.page.locator('dialog[open]');
  await supDialog.getByLabel('Quantity received').fill('5');
  await supDialog.getByRole('button', { name: 'Save' }).click();
  await sup.page.getByText(/Stock of HTR-CRT-500 is now 8\./).waitFor();
  check('supervisor restock is applied (3 + 5 = 8)', true);
  await row.getByRole('button', { name: 'History' }).click();
  // The ledger loads after the dialog opens: wait for its rows before counting them.
  await supDialog.locator('tbody tr').first().waitFor();
  check('ledger shows the consumption and the receipt', (await supDialog.locator('tbody tr').count()) >= 3);
  await sup.context.close();

  // Session gate.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto(`${BASE}/parts`);
  await anonPage.waitForURL(/\/login$/);
  check('signed-out visitors are sent to the sign-in page', true);
  await anon.close();
}

try {
  if (shotsArg) await captureScreenshots(shotsArg);
  else if (a11yMode) await accessibilityScan();
  else await journey();
} catch (error) {
  failures++;
  console.error('\nUnexpected failure:', error);
} finally {
  await browser.close();
}

const realErrors = consoleErrors.filter((e) => !/401|404|409|400 \(/.test(e));
if (realErrors.length) {
  failures++;
  console.log(`\nBrowser console errors:\n  ${[...new Set(realErrors)].join('\n  ')}`);
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
