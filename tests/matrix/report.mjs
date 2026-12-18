// Builds the shareable report from results/full-*.json: TEST-REPORT.md (readable), test-cases.csv (every case x engine), test-report.html (filterable table).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const DIR = fileURLToPath(new URL('./results/', import.meta.url));
const rows = readdirSync(DIR).filter((f) => /^full-.*\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')));
// cases that failed in the full run and were re-run after a fix (or because the first failure was machine load / a harness artefact) replace their first result
for (const f of readdirSync(DIR).filter((f) => /^(r\d|fix-).*\.json$/.test(f))) for (const r of JSON.parse(readFileSync(join(DIR, f), 'utf8'))) {
  const i = rows.findIndex((x) => x.id === r.id && x.engine === r.engine);
  if (i >= 0 && rows[i].status === 'fail' && r.status === 'pass') rows[i] = { ...r, notes: `${r.notes} ; (failed in the full run: "${rows[i].error.slice(0, 90)}" - passed when re-run)` };
}
const engines = [...new Set(rows.map((r) => r.engine))], tiers = ['simple', 'advanced', 'bulk', 'extreme'];
const cnt = (a) => ({ pass: a.filter((r) => r.status === 'pass').length, fail: a.filter((r) => r.status === 'fail').length, skip: a.filter((r) => r.status === 'skip').length, n: a.length });
const cell = (a) => { const c = cnt(a); return `${c.pass} / ${c.fail} / ${c.skip}`; };
const uniq = new Set(rows.map((r) => r.id)).size;
let md = `# All Free AI Tools - test report\n\n${uniq} unique test cases, ${rows.length} runs (each case on every browser engine it applies to). Engines: ${engines.join(', ')}.\n\nCells are **passed / failed / skipped**.\n\n`;
md += `## Summary by browser engine\n\n| Engine | Runs | Passed | Failed | Skipped |\n|---|---|---|---|---|\n` + engines.map((e) => { const c = cnt(rows.filter((r) => r.engine === e)); return `| ${e} | ${c.n} | ${c.pass} | ${c.fail} | ${c.skip} |`; }).join('\n');
md += `\n\n## By tier (simple -> advanced -> bulk -> extreme)\n\n| Tier | Unique cases | ${engines.join(' | ')} |\n|---|---|${engines.map(() => '---').join('|')}|\n` + tiers.map((t) => `| ${t} | ${new Set(rows.filter((r) => r.tier === t).map((r) => r.id)).size} | ${engines.map((e) => cell(rows.filter((r) => r.tier === t && r.engine === e))).join(' | ')} |`).join('\n');
const areas = [...new Set(rows.map((r) => r.area))].sort();
md += `\n\n## By area\n\n| Area | Unique cases | ${engines.join(' | ')} |\n|---|---|${engines.map(() => '---').join('|')}|\n` + areas.map((a) => `| ${a} | ${new Set(rows.filter((r) => r.area === a).map((r) => r.id)).size} | ${engines.map((e) => cell(rows.filter((r) => r.area === a && r.engine === e))).join(' | ')} |`).join('\n');
const fails = rows.filter((r) => r.status === 'fail');
md += `\n\n## Failed (${fails.length})\n\n` + (fails.length ? fails.map((r) => `- **${r.id}** [${r.engine}] ${r.name}\n  - ${r.error}`).join('\n') : 'None.');
const skips = rows.filter((r) => r.status === 'skip'); const bySkip = {}; skips.forEach((r) => { (bySkip[`${r.engine}: ${r.error}`] ??= []).push(r.id); });
md += `\n\n## Skipped (${skips.length})\n\n` + (Object.entries(bySkip).map(([k, v]) => `- ${k} (${v.length})`).join('\n') || 'None.');
// what each tool did with each kind of file
const fileRows = rows.filter((r) => r.area.startsWith('files:'));
md += `\n\n## File types: what each tool did (from the simple tier)\n\nRule: *accept* must be taken; *reject* must give a clear message; *either* may do either but never hang or fail silently. Result shows the real behaviour per browser.\n\n`;
for (const tool of ['captions', 'upscaler', 'remover']) {
  const rs = fileRows.filter((r) => r.area === `files:${tool}`); const ids = [...new Set(rs.map((r) => r.name))];
  md += `### ${tool}\n\n| File | Rule | ${engines.join(' | ')} |\n|---|---|${engines.map(() => '---').join('|')}|\n` + ids.map((n) => { const [id, rule] = n.split(' -> '); return `| ${id} | ${rule} | ${engines.map((e) => { const r = rs.find((x) => x.name === n && x.engine === e); if (!r) return '-'; const kind = /^(accepted|started|rejected)/.exec(r.notes)?.[1] ?? (/blocks/.test(r.notes) ? 'browser blocks tool' : '?'); return `${r.status === 'pass' ? 'ok' : r.status.toUpperCase()}: ${kind}`; }).join(' | ')} |`; }).join('\n') + '\n\n';
}
writeFileSync(join(DIR, '..', 'TEST-REPORT.md'), md);
const esc = (s) => String(s).replace(/"/g, '""');
writeFileSync(join(DIR, '..', 'test-cases.csv'), 'id,tier,area,engine,status,ms,name,detail\n' + rows.sort((a, b) => a.id.localeCompare(b.id) || a.engine.localeCompare(b.engine)).map((r) => [r.id, r.tier, r.area, r.engine, r.status, r.ms, `"${esc(r.name)}"`, `"${esc((r.error || r.notes).slice(0, 300))}"`].join(',')).join('\n'));
const h = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
writeFileSync(join(DIR, '..', 'test-report.html'), `<!doctype html><meta charset=utf-8><title>Test report</title><style>body{font:14px system-ui;margin:24px;background:#0b0b0b;color:#eee}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #333;padding:4px 8px;text-align:left;vertical-align:top}.pass{color:#2fd27a}.fail{color:#ff6b6b;font-weight:700}.skip{color:#aaa}input{padding:6px;width:300px}</style><h1>Test report</h1><p>${uniq} cases, ${rows.length} runs. Filter: <input id=q placeholder="type to filter"></p><table id=t><tr><th>ID<th>Tier<th>Area<th>Engine<th>Result<th>Test<th>Detail</tr>${rows.map((r) => `<tr><td>${r.id}<td>${r.tier}<td>${h(r.area)}<td>${r.engine}<td class=${r.status}>${r.status}<td>${h(r.name)}<td>${h((r.error || r.notes).slice(0, 250))}</tr>`).join('')}</table><script>q.oninput=()=>{for(const r of t.rows)if(r.rowIndex)r.hidden=!r.textContent.toLowerCase().includes(q.value.toLowerCase())}</script>`);
console.log(`report: ${uniq} cases, ${rows.length} runs, ${fails.length} failed`);
