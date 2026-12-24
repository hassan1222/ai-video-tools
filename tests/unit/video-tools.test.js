// The pure logic of the newer video tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { planKeep, partAfter, moveFrame, total } from '../../assets/lib/silence.js';
import { cropSize, newScene, targets, cameraPath, at, byHand } from '../../assets/lib/reframe-plan.js';
import { onlyPeople, fillHoles, shrink, steady, zoomOn } from '../../assets/lib/matte.js';
import { route, LANGS, guessLanguage, groupCues, sentences, shareOut, tidy, isPlain } from '../../assets/lib/translate-plan.js';
import { leave, greyOf, followAll } from '../../assets/lib/plate-track.js';
import { buildTracks } from '../../assets/lib/face-track.js';

const vadOf = (sec, ...speech) => { const v = new Float32Array(Math.round(sec * 100)); for (const [a, b] of speech) v.fill(1, Math.round(a * 100), Math.round(b * 100)); return v; };
const near = (a, b, e = 0.011) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('silence: long pauses go, short ones stay, quiet is kept around words', () => {
  const k = planKeep(vadOf(10, [1, 2], [2.3, 3], [6, 8]), { minPause: 0.5, pad: 0.15, duration: 10 });
  assert.equal(k.length, 2); near(k[0].start, 0.85); near(k[0].end, 3.15); near(k[1].start, 5.85); near(k[1].at, 2.3); near(total(k), 4.6);
});
test('silence: no speech keeps nothing, all speech keeps everything, a click is not speech', () => {
  assert.deepEqual(planKeep(vadOf(5), { duration: 5 }), []); assert.deepEqual(planKeep(vadOf(5, [2, 2.05]), { duration: 5 }), []); near(total(planKeep(vadOf(5, [0, 5]), { duration: 5 })), 5);
});
test('silence: sound that starts later than the picture is placed right', () => { const k = planKeep(vadOf(3, [1, 2]), { pad: 0.1, offset: 2, duration: 5 }); near(k[0].start, 2.9); near(k[0].end, 4.1); });
test('silence: whatever the settings, parts are in order, inside the video, and frames never overlap or go back', () => {
  fc.assert(fc.property(fc.array(fc.tuple(fc.double({ min: 0, max: 29, noNaN: true }), fc.double({ min: 0.02, max: 4, noNaN: true })), { maxLength: 12 }), fc.double({ min: 0.2, max: 3, noNaN: true }), fc.double({ min: 0, max: 0.5, noNaN: true }), (sp, minPause, pad) => {
    const k = planKeep(vadOf(30, ...sp.map(([a, l]) => [a, Math.min(30, a + l)])), { minPause, pad, duration: 30 }); let end = 0, last = -1;
    for (const p of k) { assert.ok(p.start >= end && p.end > p.start && p.end <= 30 + 1e-9); end = p.end; }
    for (let t = 0; t < 30; t += 0.04) { const m = moveFrame(k, t, t + 0.04); if (m) { assert.ok(m.start >= last - 1e-9); last = m.start + m.duration; } } assert.ok(last <= total(k) + 1e-6);
  }), { numRuns: 200 });
});
test('silence: partAfter finds the part that is running or comes next', () => { const k = [{ start: 1, end: 2, at: 0 }, { start: 4, end: 5, at: 1 }]; assert.equal(partAfter(k, 0), k[0]); assert.equal(partAfter(k, 1.5), k[0]); assert.equal(partAfter(k, 2), k[1]); assert.equal(partAfter(k, 5), null); });

test('reframe: the window has the right shape, even sizes, and fits', () => {
  assert.deepEqual(cropSize(1920, 1080, 9, 16), { w: 606, h: 1080 }); assert.deepEqual(cropSize(1080, 1920, 16, 9), { w: 1080, h: 606 }); assert.deepEqual(cropSize(1920, 1080, 1, 1), { w: 1080, h: 1080 });
  fc.assert(fc.property(fc.integer({ min: 16, max: 5000 }), fc.integer({ min: 16, max: 5000 }), fc.constantFrom([9, 16], [4, 5], [1, 1], [16, 9]), (w, h, [a, b]) => { const c = cropSize(w, h, a, b); assert.ok(c.w <= w && c.h <= h && c.w % 2 === 0 && c.h % 2 === 0 && c.w >= 2); }));
});
test('reframe: a cut is a cut, a moving camera is not', () => { assert.equal(newScene(0.4, [0.01, 0.02, 0.01]), true); assert.equal(newScene(0.2, [0.18, 0.2, 0.19]), false); assert.equal(newScene(0.05, []), false); });
test('reframe: follows the main person, or the chosen one, and never leaves the picture', () => {
  const looks = Array.from({ length: 20 }, (_, i) => ({ t: i * 0.25, faces: [{ id: 1, x: 100 + i * 40, y: 100, w: 120, h: 120 }, { id: 2, x: 1700, y: 100, w: 60, h: 60 }], body: null }));
  const p = targets(looks, []); assert.equal(p[0].p.x, 160); const path = cameraPath(p, 'x', 606, 1920); assert.ok(path.at(-1).v > path[0].v + 300); for (const q of path) assert.ok(q.v >= 0 && q.v <= 1920 - 606);
  assert.equal(targets(looks, [], 2)[3].p.x, 1730);
});
test('reframe: jumps at a cut instead of sliding; nobody there means the middle', () => {
  const looks = [0, 0.25, 0.5, 0.75].map((t) => ({ t, faces: [{ id: t < 0.5 ? 1 : 2, x: t < 0.5 ? 0 : 1800, y: 0, w: 100, h: 100 }], body: null })), path = cameraPath(targets(looks, [0.5]), 'x', 600, 1920);
  assert.equal(at(path, [0.5], 0.49), 0); near(at(path, [0.5], 0.5), 1320); assert.equal(cameraPath([{ t: 0, scene: 0, p: null }], 'x', 600, 1920)[0].v, 660);
});

test('translate: every offered pair has models, and other languages go through English', () => {
  for (const a of LANGS) for (const b of LANGS) if (a.id !== b.id && b.to) { const r = route(a.id, b.id); assert.equal(r.length, a.id === 'en' || b.id === 'en' ? 1 : 2); for (const m of r) assert.match(m.revision, /^[0-9a-f]{40}$/); }
  assert.deepEqual(route('en', 'en'), []); assert.throws(() => route('en', 'ja'));
});
test('translate: languages are recognised', () => {
  const T = { en: 'And so my fellow Americans, ask not what your country can do for you.', hi: 'आज मैं आपको चावल बनाना सिखाऊंगा।', ur: 'آج میں آپ کو چاول پکانا سکھاؤں گا۔', ar: 'سأريكم اليوم كيف تطبخون الأرز.', es: 'Hoy voy a enseñarles a cocinar el arroz con pollo.', fr: 'Aujourd’hui je vais vous montrer une recette avec du riz.', de: 'Heute zeige ich euch, wie man das macht und nicht verbrennt.', pt: 'Hoje eu vou mostrar para vocês como fazer isso, não é difícil.', it: 'Oggi vi mostro come si cucina il riso, che non è difficile.', nl: 'Vandaag laat ik je zien hoe het moet en dat is niet moeilijk.', ru: 'Сегодня я покажу вам, как готовить рис.', uk: 'Сьогодні я покажу вам, як готувати її.', zh: '今天我要教你们怎么煮米饭。', ja: '今日はご飯の炊き方を教えます。', ko: '오늘은 밥 짓는 법을 알려 드리겠습니다.', tr: 'Bugün size bir yemek göstereceğim ve bu çok kolay.', pl: 'Dziś pokażę wam jak to się robi, ale nie jest to trudne.', vi: 'Hôm nay tôi sẽ chỉ cho các bạn cách nấu cơm.', id: 'Hari ini saya akan menunjukkan cara memasak nasi yang enak untuk kita.' };
  for (const [k, v] of Object.entries(T)) assert.equal(guessLanguage(v), k, v); for (const [k, v] of Object.entries({ es: 'Hoy voy a enseñarles a cocinar arroz. ¿A dónde vas?', fr: 'Je vais vous montrer comment cuisiner le riz. Où vas-tu ?', de: 'Heute zeige ich euch, wie man Reis kocht. Wohin gehst du?', pt: 'Hoje vou mostrar como cozinhar arroz. Onde você vai?', it: 'Oggi vi mostro come cucinare il riso. Dove vai?', cs: 'Dnes vám ukážu, jak uvařit rýži. Kam jdeš? Příště budeme péct chléb, a to je těžké.', sv: 'Idag ska jag visa er hur man kokar ris. Vart ska du? Det är inte svårt.', da: 'I dag vil jeg vise jer, hvordan man koger ris. Hvor skal du hen? Det er ikke svært.', ro: 'Astăzi o să vă arăt cum să gătiți orez. Unde te duci?', tr: 'Bugün size pilav yapmayı göstereceğim. Nereye gidiyorsun?', pl: 'Dziś pokażę wam, jak ugotować ryż. Dokąd idziesz?', en: 'Today I am going to show you how to cook rice. Where are you going?' })) assert.equal(guessLanguage(v), k, v);
  assert.equal(guessLanguage('♪ 123 …'), null); assert.equal(guessLanguage(''), null);
});
const cue = (start, end, text) => ({ start, end, text });
test('translate: captions of one sentence are joined, others are not', () => {
  assert.deepEqual(groupCues([cue(0, 1, 'And so my fellow'), cue(1, 2, 'Americans, ask not.'), cue(2, 3, 'Yes.'), cue(6, 7, 'later on'), cue(9, 10, 'much later')]), [[0, 1], [2], [3], [4]]);
  assert.deepEqual(groupCues([cue(0, 1, '♪ ♪'), cue(1, 2, '100%'), cue(2, 3, 'Where are'), cue(3, 4, 'you?')]), [[0], [1], [2, 3]]);
  assert.deepEqual(groupCues([cue(0, 1, '- Hi'), cue(1, 2, '- Hello')]), [[0], [1]]);
});
test('translate: text is cut into sentences without losing anything', () => {
  assert.deepEqual(sentences('Hello there. How are you? It costs 3.5 dollars!'), ['Hello there.', 'How are you?', 'It costs 3.5 dollars!']); assert.deepEqual(sentences('Wait... what?'), ['Wait...', 'what?']); assert.deepEqual(sentences('今天好。明天见。'), ['今天好。', '明天见。']); assert.deepEqual(sentences(''), []); assert.deepEqual(sentences('John: I am here. At 5:30 we go.'), ['John:', 'I am here.', 'At 5:30 we go.']);
  fc.assert(fc.property(fc.string({ maxLength: 400 }), (x) => { const s = sentences(x, 60); assert.equal(s.join('').replace(/\s/g, ''), x.replace(/\s/g, '')); assert.ok(s.every((p) => p.length <= 60)); }), { numRuns: 500 });
});
test('translate: a translation is shared over its captions, in order and complete', () => {
  assert.deepEqual(shareOut('no lo que tu país puede hacer por ti, pregunta', [30, 8]), ['no lo que tu país puede hacer por ti,', 'pregunta']); assert.deepEqual(shareOut('uno', [5, 5]), ['uno', '']);
  fc.assert(fc.property(fc.array(fc.string({ minLength: 1, maxLength: 9 }).filter((x) => /^\S+$/.test(x)), { minLength: 1, maxLength: 40 }), fc.array(fc.integer({ min: 1, max: 80 }), { minLength: 1, maxLength: 6 }), (w, k) => { const r = shareOut(w.join(' '), k); assert.equal(r.length, k.length); assert.equal(r.join('').replace(/\s/g, ''), w.join('')); if (w.length >= k.length) assert.ok(r.every(Boolean)); }), { numRuns: 500 });
});
test('translate: rambling is trimmed, normal text is not touched', () => {
  assert.equal(tidy('Olá a todos. Olá. Olá. Olá.', 'Hello.'), 'Olá a todos. Olá.'); assert.equal(tidy('Este teléfono cuesta doscientos dólares...', 'It costs $200.'), 'Este teléfono cuesta doscientos dólares.'); assert.equal(tidy('Espera…', 'Wait...'), 'Espera…'); assert.equal(tidy('hasta luego.', 'see you'), 'hasta luego'); assert.equal(tidy('It is 10,000 and 100.', 'x 10,000 y 100.'), 'It is 10,000 and 100.'); assert.ok(isPlain('♪ 12 …')); assert.ok(!isPlain('hi'));
});

test('plates: one leaving the picture stays covered until it is gone; one in the middle is not moved', () => {
  const tr = { id: 1, first: 0, last: 1, samples: Array.from({ length: 11 }, (_, i) => ({ t: i / 10, x: 300 - 25 * i, y: 200, w: 100, h: 30, score: 1 })) }, l = leave(tr, 2000, 360);
  assert.ok(l.last >= 1.55 && l.last < 1.8, String(l.last)); assert.ok(l.samples.at(-1).x === 0 && l.samples.at(-1).w < 40); assert.equal(l.first, 0);
  const still = { ...tr, samples: tr.samples.map((s) => ({ ...s, x: 300 })) }; assert.equal(leave(still, 640, 360).samples.length, 11);
});
test('plates: a quick plate is one track, two plates side by side stay two', () => {
  const f = Array.from({ length: 8 }, (_, i) => ({ t: i / 10, faces: [{ x: i * 120, y: 50, w: 80, h: 25, score: 1 }] })); assert.equal(buildTracks(f, { reach: 2 }).length, 1);
  const g = Array.from({ length: 8 }, (_, i) => ({ t: i / 10, faces: [{ x: i * 30, y: 50, w: 80, h: 25, score: 1 }, { x: 130 + i * 30, y: 50, w: 80, h: 25, score: 1 }] })), t = buildTracks(g, { reach: 2 }); assert.equal(t.length, 2); assert.ok(t.every((k) => k.samples.every((p, i) => !i || Math.abs(p.x - k.samples[i - 1].x) === 30)));
});
test('plates: when the detector loses a plate, its look is followed both ways, not over a cut, and two halves are joined', () => {
  const W = 480, H = 270, times = Array.from({ length: 30 }, (_, i) => i / 10), at = (i) => ({ x: 60 + i * 6, y: 100 + i, w: 60, h: 18 });
  const pic = (i, other) => { const p = new Uint8ClampedArray(W * H * 4), b = at(i); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = x - b.x, v = y - b.y, inn = u >= 0 && v >= 0 && u < b.w && v < b.h, car = u > -30 && u < 90 && v > -30 && v < 45, g = other ? (x * 13 + y * 7) % 255 : inn ? (Math.floor(u / 5) * 7 % 3 ? 235 : 20) : car ? 110 + v : 60 + ((x >> 4) * 37 + (y >> 4) * 11) % 50, o = (y * W + x) * 4; p[o] = p[o + 1] = p[o + 2] = g; } return p; };
  const greys = times.map((_, i) => greyOf(pic(i, i >= 26), W, H)), tr = (id, a, b) => ({ id, samples: times.slice(a, b).map((t, i) => ({ t, ...at(a + i), score: 1 })), first: times[a], last: times[b - 1] });
  const r = followAll([tr(1, 8, 11), tr(2, 20, 22)], greys, times); assert.equal(r.length, 1); assert.equal(r[0].first, 0); assert.equal(r[0].last, 2.5);
  for (const p of r[0].samples) { const w = at(Math.round(p.t * 10)); assert.ok(Math.abs(p.x - w.x) < 4 && Math.abs(p.y - w.y) < 4, JSON.stringify([p, w])); }
});

test('reframe: the box can be moved by hand and never leaves the picture', () => {
  assert.equal(byHand(100, 200, 1000, null), 100); assert.equal(byHand(100, 200, 1000, { shift: 0.3 }), 400);
  assert.equal(byHand(700, 200, 1000, { shift: 0.3 }), 800); assert.equal(byHand(100, 200, 1000, { shift: -0.3 }), 0);
  assert.equal(byHand(100, 200, 1000, { centre: 0.5 }), 400); assert.equal(byHand(900, 200, 1000, { centre: 0 }), 0); assert.equal(byHand(5, 1000, 1000, { shift: 0.2 }), 0);
});
test('video background: a car is removed, the person next to it stays, a hole in the person is filled', () => {
  const w = 40, h = 20, S = 256, a = new Float32Array(w * h), body = new Float32Array(S * S);
  for (let y = 4; y < 20; y++) { for (let x = 4; x < 16; x++) a[y * w + x] = 1; for (let x = 24; x < 36; x++) a[y * w + x] = 1; }
  for (let y = 40; y < S; y++) for (let x = 16; x < 112; x++) body[y * S + x] = 0.98;
  a[12 * w + 10] = 0;
  const o = fillHoles(onlyPeople(a, w, h, body, S), w, h, body, S);
  assert.equal(o[10 * w + 8], 1); assert.ok(o[12 * w + 10] > 0.9); assert.equal(o[10 * w + 30], 0);
});
test('video background: the small copy for the body finder keeps colours and places, for big and tiny pictures', () => {
  for (const [w, h] of [[640, 384], [64, 32]]) for (const d of [256, 128]) {
    const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < w / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * w + x) * 4);
    const o = shrink(px, w, h, d, 256), n = 65536; for (const [x, r] of [[20, 1], [120, 1], [136, 0], [250, 0]]) { const i = 100 * 256 + x; assert.deepEqual([o[i], o[n + i], o[2 * n + i]], [r, 0, 1 - r], `${w}x${h} ${d} at ${x}`); }
  }
});
test('video background: a flicker is smoothed, but something that moves past quickly gets no holes', () => {
  const f = (a, colour, who = 0) => ({ w: 1, h: 1, body: new Float32Array(65536).fill(who), a: Float32Array.of(a), px: Uint8ClampedArray.of(colour, colour, colour, 255) });
  assert.equal(steady(f(1, 90), f(0, 92), f(1, 91))[0], 1);
  assert.equal(steady(f(0, 90), f(1, 200, 1), f(0, 91))[0], 1);
  assert.equal(steady(f(0, 90), f(1, 200, 0), f(0, 91))[0], 0);
  assert.equal(steady(null, f(1, 90), f(0, 90))[0], 1);
});
test('video background: zooms in on small people only, and keeps all of them inside the part', () => {
  const S = 256, w = 672, h = 384, box = (...r) => { const b = new Float32Array(S * S); for (const [x0, y0, x1, y1] of r) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) b[y * S + x] = 1; return b; };
  assert.equal(zoomOn(box(), S, w, h), null);
  assert.equal(zoomOn(box([20, 20, 230, 256]), S, w, h), null);
  for (const r of [[0, 0, 40, 60], [200, 180, 256, 256], [100, 90, 140, 170]]) {
    const z = zoomOn(box(r), S, w, h); assert.ok(z.x >= 0 && z.y >= 0 && z.x + z.w <= w && z.y + z.h <= h, JSON.stringify(z));
    assert.ok(z.x <= r[0] / S * w && z.y <= r[1] / S * h && z.x + z.w >= r[2] / S * w && z.y + z.h >= r[3] / S * h, JSON.stringify([r, z]));
  }
});
test('plates: following a lost plate does not slip along its digits', () => {
  // a small plate with thin digits that look alike, moving right 2.2 pixels a frame; the detector sees it only in the first 5 of 30 frames
  const w = 480, h = 270, at = (i) => 190 + 2.2 * i, digit = [[1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1], [0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0], [1, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 0]];
  const ink = (px, py) => { if (px >= 0 && px < 75 && py >= 0 && py < 32) { const k = Math.floor((px - 3) / 7.6), u = (px - 3) - k * 7.6; return k >= 0 && k < 9 && u < 5 && py >= 6 && py < 26 && digit[(k * 2 + (k >> 2)) % 3][Math.floor((py - 6) / 5) * 3 + Math.floor(u / 1.67)] ? 30 : 215; } return px >= -12 && px < 87 && py >= -14 && py < 46 ? 200 : 150; };
  const pic = (i) => { const d = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) v += ink(x - at(i) + a / 4, y - 120 + b / 4); d[y * w + x] = v / 16; } return { d, w, h, k: 1 }; };      // soft edges, as in a camera picture
  const greys = Array.from({ length: 30 }, (_, i) => pic(i)), times = greys.map((_, i) => i / 10), samples = times.slice(0, 5).map((t, i) => ({ t, x: at(i) + (i % 2 ? 3 : -3), y: 120, w: 75, h: 32, score: 0.8 }));
  const [k] = followAll([{ id: 1, samples, first: 0, last: 0.4 }], greys, times); assert.equal(k.samples.length, 30);
  const off = k.samples.map((p) => Math.abs(p.x + p.w / 2 - at(Math.round(p.t * 10)) - 37.5)); assert.ok(Math.max(...off) < 9, off.map((v) => v.toFixed(0)).join(' '));
});
