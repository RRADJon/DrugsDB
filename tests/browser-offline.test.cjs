/* Real Chromium checks for CI. Serve the complete saved snapshot locally.
 * External hosts remain blocked. Controls are operated through visible UI. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let chromium;
try { ({chromium} = require('playwright')); }
catch { ({chromium} = require('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')); }
const root = process.env.TEST_SITE_ROOT ? path.resolve(process.env.TEST_SITE_ROOT) : path.resolve(__dirname, '..');
const base = process.env.TEST_URL || 'http://127.0.0.1:8765/';
const results = [];
let activePage;

async function check(name, fn) {
  try {
    await fn();
    results.push({name, status: 'passed'});
    console.log('PASS', name);
  } catch (error) {
    let state;
    try {
      state = await activePage.evaluate(() => ({
        url: location.href,
        drug: document.querySelector('#drug-title')?.textContent,
        status: document.querySelector('#status')?.textContent,
        filtersOpen: document.querySelector('.filters')?.open,
        topic: document.querySelector('[data-domain][aria-pressed="true"]')?.dataset.domain,
        format: document.querySelector('#format-filter')?.value,
        search: document.querySelector('#evidence-search')?.value,
        drugSearch: document.querySelector('#drug-search')?.value,
        count: document.querySelector('#evidence-count')?.textContent,
        rows: [...document.querySelectorAll('.evidence-summary')].map(r => r.textContent),
        drugListBusy: document.querySelector('#drug-list')?.getAttribute('aria-busy'),
        drugPage: document.querySelector('#drug-page')?.textContent,
        viewportWidth: innerWidth,
        documentWidth: document.documentElement.scrollWidth
      }));
    } catch {}
    results.push({name, status: 'failed', error: String(error), page_state: state});
    console.error('FAILED CHECK:', name, JSON.stringify(state, null, 2));
    throw error;
  }
}

// Reset belongs to a native <details> panel. Open it through its summary,
// rather than force-clicking a hidden button or mutating the DOM in the test.
async function setFiltersOpen(page, open) {
  const current = await page.locator('.filters').evaluate(el => el.open);
  if (current !== open) await page.locator('.filters > summary').click();
  await page.waitForFunction(expected => document.querySelector('.filters')?.open === expected, open);
}

async function catalogIdle(page) {
  await page.waitForFunction(() => document.querySelector('#drug-list')?.getAttribute('aria-busy') === 'false');
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
    const blocked = [], errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(base).origin) return route.continue();
      blocked.push(url.href);
      return route.abort();
    });
    const page = await context.newPage();
    activePage = page;
    page.on('pageerror', error => errors.push(error.message));
    // Large record loads have their own generous timeout. Ordinary clicks fail
    // promptly with diagnostics rather than retrying a hidden control for 3 min.
    page.setDefaultTimeout(20000);

    await check('Complete local index opens Lipitor with its first table expanded', async () => {
      await page.goto(base + '?application=NDA020702');
      await page.waitForFunction(() => document.querySelector('#drug-title').textContent.toLowerCase() === 'lipitor' && document.querySelector('#status').hidden, null, {timeout: 180000});
      await catalogIdle(page);
      assert.equal(await page.locator('#alphabet button').count(), 28);
      assert(await page.locator('.evidence-detail .source-table-scroll table').count());
    });

    await check('Raw label and evidence downloads retain full data and provenance', async () => {
      const [raw] = await Promise.all([page.waitForEvent('download'), page.locator('#export-record').selectOption('raw-json')]);
      const record = JSON.parse(fs.readFileSync(await raw.path()));
      assert(record.openfda.application_number.includes('NDA020702'));
      assert(record.nonclinical_toxicology.length);
      const [evidence] = await Promise.all([page.waitForEvent('download'), page.locator('#export-json').click()]);
      const payload = JSON.parse(fs.readFileSync(await evidence.path()));
      assert(payload.items.length > 25);
      assert.equal(payload.provenance.record_sha256.length, 64);
      assert(payload.items.some(item => item.sources.length === 3));
    });

    await check('PK tables retain clean numeric cells and footnotes', async () => {
      await page.locator('[data-domain="pk"]').click();
      // 8.69 occurs in one table AND two text sections; this is a table check.
      await page.locator('#format-filter').selectOption('table');
      await page.locator('#evidence-search').fill('8.69');
      await page.waitForFunction(() => document.querySelector('#format-filter').value === 'table' && document.querySelectorAll('.evidence-summary').length === 1 && document.querySelector('.evidence-summary .type-label')?.textContent === 'Table' && document.querySelector('.evidence-detail .source-table-scroll')?.textContent.includes('8.69'));
      assert((await page.locator('.source-table-scroll').innerText()).includes('8.69'));
      assert(await page.locator('.table-footnotes li').count() > 0);
      const before = page.url();
      await page.locator('.footnote-marker').first().click();
      assert.equal(page.url(), before);
    });

    await check('A–Z list and pagination cover names across the complete catalog', async () => {
      await setFiltersOpen(page, true);
      assert(await page.locator('#reset-filters').isVisible());
      await page.locator('#reset-filters').click();
      // Reset does not itself close <details>. Close it so its popover cannot
      // obscure later controls, including evidence Source buttons.
      await setFiltersOpen(page, false);
      await catalogIdle(page);
      await page.waitForFunction(() => document.querySelector('#drug-search').value === '' && document.querySelector('#drug-page').textContent === '1–50' && document.querySelectorAll('.drug-button').length === 50);
      // Medicine scope applies to the complete result list and alphabet, not
      // just to the currently visible page. It is on by default.
      assert(await page.locator('#medicines-only').isChecked());
      const approvedCount = Number((await page.locator('#drug-count').innerText()).replace(/[^0-9]/g, ''));
      await page.locator('#medicines-only').uncheck();
      await catalogIdle(page);
      const allCount = Number((await page.locator('#drug-count').innerText()).replace(/[^0-9]/g, ''));
      assert(allCount > approvedCount);
      await page.locator('#medicines-only').check();
      await catalogIdle(page);
      assert.equal(Number((await page.locator('#drug-count').innerText()).replace(/[^0-9]/g, '')), approvedCount);
      assert(await page.locator('#next-drugs').isEnabled());
      await page.locator('#next-drugs').click();
      await catalogIdle(page);
      await page.waitForFunction(() => document.querySelector('#drug-page').textContent === '51–100');
      await page.locator('#alphabet button', {hasText: /^L$/}).click();
      await catalogIdle(page);
      await page.waitForFunction(() => document.querySelector('#drug-page').textContent === '1–50');
      assert(await page.locator('.drug-button strong').evaluateAll(nodes => nodes.every(node => /^L/i.test(node.textContent))));
    });

    await check('A second drug loads from saved records and its source dialog works', async () => {
      await setFiltersOpen(page, false);
      await page.locator('#alphabet button', {hasText: /^All$/}).click();
      await catalogIdle(page);
      await page.locator('#drug-search').fill('keytruda');
      // Enter clears the pending search debounce before issuing the query.
      await page.locator('#drug-search').press('Enter');
      await catalogIdle(page);
      await page.locator('.drug-button').filter({hasText: /keytruda/i}).first().click();
      await page.waitForFunction(() => document.querySelector('#drug-title').textContent.toLowerCase() === 'keytruda' && document.querySelector('#status').hidden, null, {timeout: 180000});
      // Nonclinical findings can be narrative: reset the preceding PK filters.
      await page.locator('#format-filter').selectOption('all');
      await page.locator('#evidence-search').fill('');
      await page.locator('[data-domain="nonclinical"]').click();
      await page.waitForFunction(() => document.querySelector('[data-domain="nonclinical"]')?.getAttribute('aria-pressed') === 'true' && document.querySelectorAll('.evidence-summary').length > 0 && !!document.querySelector('.source-text'));
      await page.locator('.source-button').first().click();
      assert(await page.locator('#source-dialog').isVisible());
      assert(await page.locator('.source-location').count() > 0);
      await page.locator('#close-source').click();
      assert.equal(await page.locator('#source-dialog').isVisible(), false);
    });

    await check('Desktop and mobile layouts keep page width within the viewport', async () => {
      await setFiltersOpen(page, false);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.setViewportSize({width: 390, height: 844});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({path: path.join(root, 'tests/mobile-clean.png'), fullPage: true});
      await page.setViewportSize({width: 1440, height: 1000});
      await page.screenshot({path: path.join(root, 'tests/desktop-clean.png'), fullPage: true});
    });

    await check('Success screen has no requested notes and makes no third-party requests', async () => {
      const text = await page.locator('body').innerText();
      for (const note of ['Company-submitted label content', 'Saved label verified', 'ORIGINAL LABEL SECTIONS', 'Independent research interface']) assert(!text.includes(note));
      assert.deepEqual(blocked, []);
      assert.deepEqual(errors, []);
    });
  } finally {
    try { await browser.close(); }
    finally {
      fs.mkdirSync(path.join(root, 'tests'), {recursive: true});
      fs.writeFileSync(path.join(root, 'tests/browser-offline-results.json'), JSON.stringify({run_at: new Date().toISOString(), passed: results.filter(r => r.status === 'passed').length, failed: results.filter(r => r.status === 'failed').length, results}, null, 2));
    }
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
