// Browser check for the two sibling Pages sites. No GitHub credentials needed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const origin = process.env.DEMO_URL || 'http://127.0.0.1:8000/';
const sandbox = new URL('demo_stellar_collision/merger/?renderer=webgl', origin);
const flight = '/demo_GRKit_first_person/';
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || process.env.SRG_CHROMIUM,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage({viewport: {width: 900, height: 620}});
    const errors = [];
    page.setDefaultTimeout(45000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(sandbox.href);
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Reference');
    assert.equal(await page.locator('#cockpit, #exterior').count(), 0);
    assert.equal(await page.evaluate(() => typeof globalThis.SRKitCockpit), 'undefined');
    assert.equal(await page.locator('script[integrity^="sha384-"]').count(), 1);
    for (const [id, name] of [['start','Inspiral'],['merge','Merger'],['end','Remnant']]) {
      await page.locator('[data-cue='+id+']').click();
      await page.waitForFunction(phase => document.getElementById('era').textContent === phase, name);
    }
    await page.keyboard.press('i');
    await page.locator('#inspector').waitFor();
    await page.locator('#shift').uncheck();
    await page.keyboard.press('Shift+f');
    await page.locator('#shift:checked').waitFor();
    await page.locator('#s-scale').selectOption('0.75');
    await page.waitForFunction(() => document.getElementById('view').width === 675);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
    const png = await readFile(await download.path());
    assert.equal(png.subarray(1,4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), 675);
    assert(png.length>15000, 'image must contain a rendered sky');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+h');
    await page.locator('#time').waitFor({state:'hidden'});
    await page.keyboard.press('Escape');
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('#settings').click();
    assert(await page.locator('#inspector').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
    await page.locator('#inspector .dismiss').click();
    await page.locator('#pilot').click();
    await page.locator('#cockpit #activeScene').waitFor();
    const url = new URL(page.url());
    assert.equal(url.pathname, flight);
    assert.equal(url.searchParams.get('scene'), 'merger');
    assert.deepEqual(errors, []);
    // Reject any script outside the renderer contract, even on a local mirror.
    await page.route('**/merger-runtime.json', r => r.fulfill({ json: {
      version: 1, script: '../other.js', integrity: 'sha384-' + 'a'.repeat(64)
    }}));
    await page.goto(sandbox.href);
    await page.locator('#fail').waitFor();
    assert.match(await page.locator('#error').textContent(), /Unsupported renderer/);
    assert.equal(await page.locator('script[integrity]').count(), 0);
    console.log('Merger playback, all phases, controls, clean PNG, flight link and invalid manifest passed.');
  } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode = 1;});
