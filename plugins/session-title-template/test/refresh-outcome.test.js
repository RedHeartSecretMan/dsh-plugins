import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyRefresh, REFRESH_OUTCOMES } from '../lib/refresh-outcome.js';

const snapshot = (title, kind, eventSeq) => ({ title, source: { kind }, eventSeq });

test('the outcome vocabulary is the five states the UI renders', () => {
  assert.deepEqual(REFRESH_OUTCOMES, ['regenerated', 'kept', 'fallback', 'skipped', 'replaced']);
});

test('a provider title with new wording and a new event is regenerated', () => {
  assert.deepEqual(
    classifyRefresh({ before: snapshot('旧标题', 'provider', 1), after: snapshot('新标题', 'provider', 2) }),
    { outcome: 'regenerated' },
  );
});

test('a provider title with the same wording is kept', () => {
  assert.deepEqual(
    classifyRefresh({ before: snapshot('标题', 'provider', 1), after: snapshot('标题', 'provider', 2) }),
    { outcome: 'kept' },
  );
});

test('a fallback event is reported as fallback', () => {
  assert.deepEqual(
    classifyRefresh({ before: snapshot('旧标题', 'user', 1), after: snapshot('临时标题', 'fallback', 2) }),
    { outcome: 'fallback' },
  );
});

test('a user title with no new event means the refresh did not run', () => {
  const pinned = snapshot('运行 Everythings 异步知识园丁', 'user', 3);
  assert.deepEqual(classifyRefresh({ before: pinned, after: pinned }), {
    outcome: 'skipped',
    reason: 'no-eligible-input',
  });
});

test('a session with no title at all is skipped with its own reason', () => {
  assert.deepEqual(classifyRefresh({ before: undefined, after: undefined }), {
    outcome: 'skipped',
    reason: 'no-title',
  });
  assert.deepEqual(classifyRefresh({}), { outcome: 'skipped', reason: 'no-title' });
});

test('a user title that changed during the call is replaced', () => {
  assert.deepEqual(
    classifyRefresh({ before: snapshot('旧标题', 'user', 3), after: snapshot('别处改的标题', 'user', 4) }),
    { outcome: 'replaced' },
  );
});

test('a provider snapshot without a new event is not treated as success', () => {
  const same = snapshot('标题', 'provider', 4);
  assert.deepEqual(classifyRefresh({ before: same, after: same }), {
    outcome: 'skipped',
    reason: 'unexpected-source',
  });
});

test('a later provider write supersedes the accepted snapshot and is replaced', () => {
  assert.deepEqual(classifyRefresh({
    before: snapshot('旧标题', 'provider', 1),
    accepted: snapshot('本次标题', 'provider', 2),
    after: snapshot('并发写入的标题', 'provider', 3),
  }), { outcome: 'replaced' });
});

test('an accepted snapshot that still matches the read-back is classified normally', () => {
  const accepted = snapshot('本次标题', 'provider', 2);
  assert.deepEqual(
    classifyRefresh({ before: snapshot('旧标题', 'provider', 1), accepted, after: accepted }),
    { outcome: 'regenerated' },
  );
});
