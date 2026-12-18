// Runs the matrix: node tests/matrix/run.mjs [--engines chromium,firefox,webkit] [--tiers simple,advanced,bulk,extreme] [--grep text] [--workers 3]
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { cases, launch, makeCtx } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const engines = arg('engines', 'chromium').split(',');
const tiers = arg('tiers', 'simple,advanced,bulk,extreme').split(',');
const grep = arg('grep', '');
const workers = Number(arg('workers', 3));
const OUT = fileURLToPath(new URL('./results/', import.meta.url)); mkdirSync(OUT, { recursive: true });
for (const f of ['cases-simple', 'cases-advanced', 'cases-bulk', 'cases-extreme']) await import(`./${f}.mjs`).catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`TIMEOUT after ${ms / 1000}s: ${what}`)), ms))]);
const ids = arg('ids', ''); const idSet = ids ? new Set(ids.split(',')) : null;   // --ids s086,s102: run just these cases
const todo = cases.filter((c) => tiers.includes(c.tier) && c.name.includes(grep) && (!idSet || idSet.has(c.id)));
console.log(`${todo.length} cases x ${engines.length} engine(s), ${workers} workers`);
const all = [];
for (const engine of engines) {
  const L = await launch(engine);
  const mine = todo.filter((c) => !c.engines || c.engines.includes(engine));
  const queue = mine.filter((c) => !c.serial), serial = mine.filter((c) => c.serial);
  const runOne = async (cs) => {
    await L.ensure(); const crashesBefore = L.crashes; const t0 = Date.now(); const ctx = makeCtx(L, cs); let status = 'pass', error = '';
    try { await withTimeout(cs.fn(ctx), cs.timeout ?? 90_000, cs.name); }
    catch (e) { if (e.skip) { status = 'skip'; error = e.message; } else { status = 'fail'; error = String(e.message ?? e).split('\n').slice(0, 14).join(' ').slice(0, 700); } }
    await ctx.cleanup(); if (!L.browser.isConnected()) { await L.ensure(); ctx.note('THE BROWSER PROCESS CRASHED during this case and was restarted'); if (status === 'pass') { status = 'fail'; error = 'browser crashed'; } }
    const r = { id: cs.id, tier: cs.tier, area: cs.area, name: cs.name, engine, status, ms: Date.now() - t0, error, notes: ctx.notes.join(' ; ') };
    all.push(r); console.log(`${status === 'pass' ? 'ok  ' : status === 'skip' ? 'skip' : 'FAIL'} [${engine}] ${cs.id} ${cs.name}${status === 'fail' ? '\n      ' + error.slice(0, 220) : ''}`);
  };
  let i = 0; await Promise.all(Array.from({ length: workers }, async () => { while (i < queue.length) await runOne(queue[i++]); }));
  for (const cs of serial) await runOne(cs);
  await L.close();
}
const tag = arg('tag', 'run');
writeFileSync(join(OUT, `${tag}.json`), JSON.stringify(all, null, 1));
const c = (s) => all.filter((r) => r.status === s).length;
console.log(`\nTOTAL ${all.length}: ${c('pass')} passed, ${c('fail')} failed, ${c('skip')} skipped`);
process.exit(0);
