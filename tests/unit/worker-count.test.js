import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultWorkerCount } from '../../assets/lib/transcriber.js';

const nav = (cores, mem, ua = 'Mozilla/5.0 (X11; Linux x86_64)') => ({ hardwareConcurrency: cores, deviceMemory: mem, userAgent: ua });
test('defaultWorkerCount: phones and small machines run one worker', () => {
  assert.equal(defaultWorkerCount(nav(8, 8, 'Mozilla/5.0 (Linux; Android 14) Mobile')), 1);
  assert.equal(defaultWorkerCount(nav(2, 8)), 1);
  assert.equal(defaultWorkerCount(nav(8, 2)), 1);
});
test('defaultWorkerCount: ordinary laptops get 2, only big machines get 3, never more', () => {
  assert.equal(defaultWorkerCount(nav(4, 8)), 2);
  assert.equal(defaultWorkerCount(nav(8, undefined)), 2);   // Firefox/Safari do not report memory: stay careful
  assert.equal(defaultWorkerCount(nav(8, 8)), 3);
  assert.equal(defaultWorkerCount(nav(64, 8)), 3);
});
