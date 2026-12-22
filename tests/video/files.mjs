// Every video tool x every kind of file.   node tests/video/files.mjs --tools vbg,vnoise [--files mp4,mov] [--name shard]
import { writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { makeFixtures, sizeOf } from './fixtures.mjs';
import { TOOLS, start, openPage, use, check } from './lib.mjs';
import { OUT } from '../e2e/helpers.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const G = makeFixtures(), tools = arg('tools', Object.keys(TOOLS).join(',')).split(','), pick = arg('files')?.split(','), name = arg('name', tools.join('_')), DIR = new URL('./results/', import.meta.url).pathname; mkdirSync(DIR, { recursive: true });
const store = join(DIR, `files-${name}.json`), rows = existsSync(store) ? JSON.parse(readFileSync(store)) : [];
const FULL = new Set(['mp4', 'mov', 'webm', 'mkv', 'vp8', 'mono-8k', 'surround', 'late-sound', 'no-sound', 'silent-track', 'audio-in-mp4', 'wav', 'half']);        // the translator's long road (speech model + translation) only where the sound matters
const TECH = /Something went wrong|undefined|null|NaN|\[object|Error:|TypeError|at \w+ \(/;
let ctx = await start({ profile: join(OUT, `profile-v-${name}`) });
for (const tool of tools) for (const f of Object.values(G)) {
  if (f.big || (pick && !pick.includes(f.id))) continue; const T = TOOLS[tool], t0 = Date.now(); let status = 'pass', actual = '', want, page = null;
  const speechOk = f.audioOnly && tool === 'subtr' && f.id === 'wav', capWav = f.audioOnly && tool === 'captions';
  const max = tool === 'upscaler' && f.id === '4k';                                                  // 4K is the largest size it makes, so it has to say so
  want = max ? 'A clear message: already 4K' : f.reject || (f.audioOnly && !speechOk) ? 'A clear message' : f.noAudio && T.sound ? 'A clear message: no sound' : f.either ? 'Works, or a clear message' : 'Works';
  try {
    const o = await openPage(ctx, `/${T.path}/`); page = o.page; const r = await use(page, tool, f.file, { full: FULL.has(f.id) });
    if (r.kind === 'message') { actual = `Message: “${r.text}”`; if (!r.text || TECH.test(r.text)) { status = 'fail'; actual += ' (not clear to a user)'; } else if (want === 'Works' && !(tool === 'subtr' && f.noSpeech) && !(tool === 'fps' && /already plays|too short|one frame|single/i.test(r.text))) status = 'fail'; }
    else if (r.kind === 'nothing') { actual = `Opened. “${r.text}”`; if (/^A clear/.test(want) && !(tool === 'subtr' && f.noAudio && !FULL.has(f.id))) status = 'fail'; }
    else if (tool === 'subtr') { const s = readFileSync(r.file, 'utf8'); actual = `Translated: ${s.split('\n').filter((l) => l && !/^\d+$|-->/.test(l)).join(' / ').slice(0, 80)}`; if (!/-->/.test(s) || /^A clear/.test(want)) status = 'fail'; }
    else { const c = check(tool, f.file, r.file); actual = `Made: ${c.say}`; if (/^A clear/.test(want)) { status = 'fail'; } if (c.bad.length) { if (f.either) actual += ` (source is damaged: ${c.bad.join('; ')})`; else { status = 'fail'; actual += `. Problem: ${c.bad.join('; ')}`; } } }
    const boom = o.errors.filter((e) => /pageerror/.test(e)); if (boom.length) { status = 'fail'; actual += ` Page error: ${boom[0].slice(0, 120)}`; }
    if (r.file) rmSync(r.file, { force: true });
  } catch (e) { status = 'fail'; const p = await page?.evaluate(() => `${document.querySelector('#app').dataset.phase}: ${document.querySelector('#status')?.textContent ?? ''}`).catch(() => 'the page is gone'); actual = `No answer (${/Timeout/.test(e.message) ? 'timed out' : e.message.split('\n')[0].slice(0, 120)}), stuck at “${p}”`; if (!ctx.context.browser()?.isConnected?.() && /closed/.test(e.message)) { try { await ctx.close(); } catch { /* gone */ } ctx = await start({ profile: join(OUT, `profile-v-${name}`) }); } }
  await page?.close().catch(() => {});
  const row = { id: `${tool}/${f.id}`, tool: T.name, group: f.reject || f.audioOnly ? 'Wrong or broken files' : f.either && /half|scram|rot|broken/.test(f.id) ? 'Wrong or broken files' : 'File types and sizes', test: f.note, input: `${basename(f.file).slice(0, 48)} (${sizeOf(f.file)})`, expected: want, actual, status, seconds: Number(((Date.now() - t0) / 1000).toFixed(1)) };
  const i = rows.findIndex((x) => x.id === row.id); if (i >= 0) { if (rows[i].status === 'fail' && status === 'pass') row.fixed = rows[i].fixed ?? rows[i].actual; rows[i] = row; } else rows.push(row);
  writeFileSync(store, JSON.stringify(rows, null, 1)); if (status === 'fail' || process.env.V) console.log(status.toUpperCase(), row.id, '|', want, '|', actual, `${row.seconds}s`);
}
await ctx.close(); console.log(name, 'pass', rows.filter((r) => r.status === 'pass').length, 'fail', rows.filter((r) => r.status === 'fail').length);
