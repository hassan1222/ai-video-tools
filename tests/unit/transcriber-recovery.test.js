import test from 'node:test';
import assert from 'node:assert/strict';
import { Transcriber } from '../../assets/lib/transcriber.js';
import { speechRuns, uncoveredSpeech } from '../../assets/lib/audio-chunks.js';

const SR = 16000;
/** audio: tone bursts [startSec, endSec] on silence */
const audio = (sec, bursts) => { const a = new Float32Array(sec * SR); for (const [s, e] of bursts) for (let i = Math.floor(s * SR); i < Math.floor(e * SR); i++) a[i] = 0.2 * Math.sin(i * 0.3); return a; };

test('speechRuns and uncoveredSpeech find stretches nobody captioned', () => {
  const a = audio(30, [[2, 5], [5.3, 8], [20, 24]]);
  const runs = speechRuns(a).map(([s, e]) => [s / SR, e / SR]);
  assert.equal(runs.length, 2, 'the two bursts 0.3 s apart are one run'); assert.ok(Math.abs(runs[0][0] - 2) < 0.1 && Math.abs(runs[0][1] - 8) < 0.1);
  assert.deepEqual(uncoveredSpeech(runs, [{ start: 2, end: 8 }, { start: 20, end: 24 }]), []);
  const holes = uncoveredSpeech(runs, [{ start: 2, end: 3.5 }]);
  assert.equal(holes.length, 2); assert.ok(Math.abs(holes[0][0] - 3.9) < 0.1 && Math.abs(holes[0][1] - 8) < 0.1, JSON.stringify(holes));
  assert.deepEqual(uncoveredSpeech([[10, 11]], []), [], 'holes shorter than 2 s are ignored');
});

/** A fake AI worker. One caption per speech burst. `stopAfter`: a window longer than 15 s is only transcribed up to that many seconds (the AI giving up early). */
function fakeFactory({ stopAfter = Infinity, crash = () => false, sparse = false } = {}) {
  let calls = 0; const made = [];
  const factory = () => {
    const w = { onmessage: null, onerror: null, terminated: false, runs: 0,
      postMessage(msg) {
        setTimeout(() => {
          if (w.terminated) return;
          if (msg.type === 'load') return w.onmessage({ data: { type: 'ready', device: 'wasm', model: 'fake' } });
          const n = ++calls; w.runs++;
          if (crash(n, made.indexOf(w))) { w.onerror({ message: 'out of memory' }); return; }
          const a = msg.audio, runs = speechRuns(a, 0, a.length, { mergeGap: 0.6 }).map(([s, e]) => [s / SR, e / SR]);
          const dur = a.length / SR, chunks = runs.filter(([s]) => dur <= 15 || s < stopAfter).map(([s, e]) => ({ text: `word${Math.round(s * 10)}`, timestamp: [s, e] }));
          // sparse: a long window comes back as ONE caption stretching over all of it, with a single word (what a skimming model does)
          w.onmessage({ data: { type: 'result', id: msg.id, chunks: sparse && dur > 15 ? [{ text: ' hello', timestamp: [0, dur] }] : chunks } });
        }, 0);
      },
      terminate() { w.terminated = true; } };
    made.push(w); return w;
  };
  return { factory, made };
}
const starts = (segs) => segs.map((s) => Math.round(s.start));

test('window the AI gave up on early: the skipped speech is found and transcribed again', async () => {
  const bursts = [[1, 3], [5, 7], [9, 11], [13, 15], [17, 19], [21, 23], [25, 27]];
  const { factory } = fakeFactory({ stopAfter: 8 });
  const tr = new Transcriber('x', { maxWorkers: 1, workerFactory: factory }); await tr.load({});
  const segs = await tr.transcribe(audio(30, bursts));
  assert.deepEqual(starts(segs), bursts.map(([s]) => s), 'every burst has a caption, at the right time, in order');
});

test('a helper worker that crashes: its window is done by another worker, nothing is lost', async () => {
  const bursts = Array.from({ length: 12 }, (_, i) => [i * 10 + 1, i * 10 + 4]);
  const { factory, made } = fakeFactory({ crash: (n, who) => who === 1 && n === 3 });
  const tr = new Transcriber('x', { maxWorkers: 2, minParallelSec: 5, workerFactory: factory }); await tr.load({});
  const segs = await tr.transcribe(audio(120, bursts));
  assert.deepEqual(starts(segs), bursts.map(([s]) => s));
  assert.ok(made.length >= 2);
});

test('the main worker crashing once is survived; crashing every time is reported, not hidden', async () => {
  const bursts = [[1, 3], [35, 38], [65, 68]];
  let crashes = 0;
  const f1 = fakeFactory({ crash: (n) => n === 2 && ++crashes > 0 });
  const t1 = new Transcriber('x', { maxWorkers: 1, workerFactory: f1.factory }); await t1.load({});
  assert.deepEqual(starts(await t1.transcribe(audio(90, bursts))), [1, 35, 65]);
  const f2 = fakeFactory({ crash: (n) => n >= 2 });
  const t2 = new Transcriber('x', { maxWorkers: 1, workerFactory: f2.factory }); await t2.load({});
  await assert.rejects(t2.transcribe(audio(90, bursts)), /out of memory|crashed/);
});

test('extra work for skipped speech is limited (loud non-speech must not make long files crawl)', async () => {
  const { factory, made } = fakeFactory({ stopAfter: 0.5 });          // the AI "hears" almost nothing
  const tr = new Transcriber('x', { maxWorkers: 1, workerFactory: factory }); await tr.load({});
  await tr.transcribe(audio(30, [[1, 3], [5, 7], [9, 11], [13, 15], [17, 19], [21, 23], [25, 27]]));
  assert.ok(made.reduce((n, w) => n + w.runs, 0) <= 8, `${made.reduce((n, w) => n + w.runs, 0)} runs`);
});

test('one long caption with a single word over 25 s is not trusted: that speech is transcribed again', async () => {
  const bursts = [[1, 3], [5, 7], [9, 11], [13, 15], [17, 19], [21, 23], [25, 27]];
  const { factory } = fakeFactory({ sparse: true });
  const tr = new Transcriber('x', { maxWorkers: 1, workerFactory: factory }); await tr.load({});
  const segs = await tr.transcribe(audio(30, bursts));
  assert.deepEqual(starts(segs), bursts.map(([s]) => s));
});
