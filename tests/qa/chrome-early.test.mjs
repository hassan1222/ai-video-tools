// The header and footer must appear with the page, even when the tool's own script is slow to arrive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startServer } from '../serve.mjs';

for (const path of ['/captions/', '/upscaler/', '/remover/', '/diagnostics/', '/privacy/', '/']) {
  test(`header and footer show before the tool script loads: ${path}`, async () => {
    const srv = await startServer(); const br = await chromium.launch(); const pg = await br.newPage();
    await pg.route('**/app.js', async (r) => { await new Promise((x) => setTimeout(x, 3000)); r.continue(); });
    await pg.goto(srv.url + path, { waitUntil: 'domcontentloaded' });
    await pg.waitForSelector('header.site', { timeout: 1500 });
    await pg.waitForSelector('footer.site', { timeout: 1500, state: 'attached' });
    assert.equal(await pg.evaluate(() => document.body.hasAttribute('data-pending')), false);
    await br.close(); await srv.close();
  });
}
