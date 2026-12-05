import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickModel, isEnglishOnly, modelKey, CPU_ENGLISH, CPU_MULTILINGUAL, GPU_MODEL } from '../../assets/lib/whisper-models.js';

test('with a GPU, the GPU model is used for every language', () => {
  for (const language of ['auto', 'english', 'urdu']) assert.equal(pickModel({ gpu: true, language }).device, 'webgpu');
});
test('on CPU: English uses the fast English-only model; auto-detect and other languages use multilingual base', () => {
  assert.equal(pickModel({ gpu: false, language: 'english' }).model, CPU_ENGLISH.model);
  for (const language of ['auto', 'urdu', 'spanish', 'arabic']) assert.equal(pickModel({ gpu: false, language }).model, CPU_MULTILINGUAL.model);
  assert.equal(pickModel().model, CPU_MULTILINGUAL.model, 'default is the safe multilingual choice');
});
test('the weak multilingual tiny model is never selected', () => {
  for (const gpu of [true, false]) for (const language of ['auto', 'english', 'urdu']) assert.ok(!/whisper-tiny$/.test(pickModel({ gpu, language }).model));
});
test('English-only models are recognised (they must not be given a language or task)', () => {
  assert.equal(isEnglishOnly('Xenova/whisper-tiny.en'), true); assert.equal(isEnglishOnly('Xenova/whisper-base'), false);
});
test('modelKey differs when the model, device or dtype differs, and is stable otherwise', () => {
  assert.notEqual(modelKey(CPU_ENGLISH), modelKey(CPU_MULTILINGUAL)); assert.notEqual(modelKey(GPU_MODEL), modelKey(CPU_MULTILINGUAL));
  assert.equal(modelKey(pickModel({ language: 'english' })), modelKey(pickModel({ language: 'english' })));
});
test('pickModel returns a copy (callers cannot corrupt the defaults)', () => { const a = pickModel({ language: 'english' }); a.model = 'x'; assert.equal(pickModel({ language: 'english' }).model, CPU_ENGLISH.model); });
