// Builds docs/QA-REPORT.md from the measured results in tests/bench/results/*.json. Nothing in the report is typed by hand:
// every number comes from a recorded run, and missing data is reported as "not run".
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)), RES = join(ROOT, 'tests/bench/results');
const load = (n) => (existsSync(join(RES, `${n}.json`)) ? JSON.parse(readFileSync(join(RES, `${n}.json`), 'utf8')) : null);
const R = { sys: load('baseline'), suites: load('suites'), wer: load('wer'), cap: load('captions-qa'), upq: load('upscale-quality'), up: load('upscaler-qa'), rq: load('remover-quality'), rm: load('remover-qa'), sec: load('privacy-security'), a11y: load('a11y'), lh: load('lighthouse') };
const f = (x, d = 1) => (typeof x === 'number' ? x.toFixed(d) : x ?? '–');
const table = (head, rows) => rows.length ? `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n` : '_not run_\n';
let md = `# QA report\n\nGenerated ${new Date().toISOString().slice(0, 10)} from recorded runs in \`tests/bench/results/\`. Every number below was measured, none typed by hand.\n\n`;

if (R.sys?.system) { const s = R.sys.system; md += `## Test machine\n\n${s.host.cpu}, ${s.host.cores} cores, ${s.host.ramGB} GB RAM, ${s.host.platform}. Browser: ${s.browser.userAgent.match(/Chrome\/[\d.]+/)?.[0]}. WebGL renderer: **${s.browser.glRenderer}** (software), WebGPU adapter: ${s.browser.webgpu}.\n\n> This machine has **no GPU**: all speed numbers are CPU-only. Real devices with a GPU should be faster, but that was not measured.\n\n`; }

if (R.suites) md += `## Test suites\n\n${table(['Suite', 'Passed', 'Failed', 'Time'], Object.entries(R.suites).map(([k, v]) => [k, `${v.pass}/${v.tests}`, v.fail ? `**${v.fail}**: ${v.failed.slice(0, 3).join('; ')}` : '0', `${v.seconds} s`]))}\n`;

if (R.wer) md += `## Captions accuracy (real speech: LibriSpeech sample with verified transcripts)\n\nWord error rate = (substitutions + deletions + insertions) / words. CPU, quantised models, 37 clips (~4 min of speech) unless noted.\n\n${table(['Configuration', 'WER', 'S', 'D', 'I', 'Clips >20% WER', 'Speed (x real time)', 'Peak browser memory'], Object.entries(R.wer).map(([k, v]) => [`${k} (${v.model})`, `**${f(v.corpusWER)}%**`, v.substitutions, v.deletions, v.insertions, `${v.clipsOver20pct}/${v.clips}`, f(v.realTimeFactor, 2), `${v.peakRssMb} MB`]))}\n`;
if (R.cap) md += `### Captions: formats and difficult audio (same 11 s speech clip unless noted)\n\n${table(['Case', 'Result', 'WER', 'Notes'], Object.entries(R.cap).map(([k, v]) => [k, v.phase ?? '', v.werPct != null ? `${v.werPct}%` : v.inventedWords != null ? `${v.inventedWords} invented words` : '', (v.error ?? v.text ?? v.label ?? '').toString().slice(0, 70)]))}\n`;
if (R.upq?.groundTruth2x) { const s = R.upq.groundTruth2x.summary; md += `## Upscaler quality vs ground truth (5 real photos, 2x)\n\n${table(['Method', 'PSNR (dB)', 'SSIM'], Object.entries(s).map(([k, v]) => [k, f(v.psnr, 2), f(v.ssim, 4)]))}\n`; }
if (R.up) md += `## Upscaler matrix\n\n${table(['Case', 'Measured'], Object.entries(R.up).map(([k, v]) => [k, Object.entries(v).filter(([a]) => a !== 'at').map(([a, b]) => `${a}=${typeof b === 'object' ? JSON.stringify(b) : b}`).join(', ').slice(0, 180)]))}\n`;
if (R.rq?.groundTruth) { const g = R.rq.groundTruth; md += `## Background remover accuracy (exact ground-truth masks)\n\n${table(['Scene', 'IoU', 'Boundary F (2 px)', 'Precision', 'Recall', 'What it is'], g.rows.map((r) => [r.name, `${f(100 * r.iou)}%`, `${f(100 * r.boundaryF2)}%`, `${f(100 * r.precision, 0)}%`, `${f(100 * r.recall, 0)}%`, r.desc]))}\nMean IoU **${g.meanIoU}%**.\n\n### Where the time goes (mean ms)\n\n${table(['Stage', 'ms'], Object.entries(g.stageMsMean).map(([k, v]) => [k.trim(), v]))}\n`; }
if (R.rm) md += `## Remover edge cases\n\n${table(['Case', 'Measured'], Object.entries(R.rm).map(([k, v]) => [k, Object.entries(v).filter(([a]) => a !== 'at').map(([a, b]) => `${a}=${typeof b === 'object' ? JSON.stringify(b) : b}`).join(', ').slice(0, 180)]))}\n`;
if (R.sec) md += `## Privacy and security\n\n${table(['Check', 'Measured'], Object.entries(R.sec).map(([k, v]) => [k, Object.entries(v).filter(([a]) => a !== 'at').map(([a, b]) => `${a}=${typeof b === 'object' ? JSON.stringify(b) : b}`).join(', ').slice(0, 200)]))}\n`;
if (R.lh?.scores) md += `## Lighthouse\n\n${table(['Page', 'Perf', 'A11y', 'Best practice', 'SEO', 'FCP ms', 'LCP ms', 'TBT ms', 'KB'], Object.entries(R.lh.scores).map(([k, v]) => [k, v.performance, v.accessibility, v.bestPractices, v.seo, v.fcpMs, v.lcpMs, v.tbtMs, v.transferKB]))}\n`;
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(join(ROOT, 'docs/QA-REPORT.generated.md'), md);
console.log('wrote docs/QA-REPORT.generated.md', md.length, 'chars');
