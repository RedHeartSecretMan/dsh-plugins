import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRefresh } from '../lib/refresh.js';

/** Minimal title service double with a mutable snapshot. */
function fixture({ refresh, snapshot = { title: '旧标题', source: { kind: 'user' }, eventSeq: 3 } } = {}) {
  let current = snapshot;
  const forced = new Set();
  const ctx = {
    sessionTitle: {
      get: () => current,
      async refresh(session, signal) {
        if (refresh !== undefined) return refresh({ session, signal, set: value => { current = value; } });
        current = { title: '新标题', source: { kind: 'provider' }, eventSeq: 4 };
        return current;
      },
    },
  };
  return { refresh: createRefresh({ ctx, forcedRefreshes: forced }), forced, session: { id: 'S1' } };
}

test('the shared refresh reports before and after snapshots plus the outcome', async () => {
  const f = fixture();
  const result = await f.refresh(f.session, new AbortController().signal);
  assert.equal(result.before.eventSeq, 3);
  assert.equal(result.after.eventSeq, 4);
  assert.equal(result.outcome, 'regenerated');
  assert.equal(f.forced.size, 0, 'the forced marker is released after the call');
});

test('the forced marker is visible during the call and released even on failure', async () => {
  const f = fixture({
    refresh: async ({ set }) => {
      assert.equal(f.forced.has('S1'), true, 'the provider must see the explicit-refresh marker');
      set({ title: '改', source: { kind: 'provider' }, eventSeq: 5 });
      throw new Error('route failed');
    },
  });
  await assert.rejects(f.refresh(f.session, undefined), /route failed/);
  assert.equal(f.forced.size, 0);
});

test('a no-op refresh is classified as skipped through the shared wrapper', async () => {
  const f = fixture({
    snapshot: { title: '任务名', source: { kind: 'user' }, eventSeq: 3 },
    refresh: async () => undefined,
  });
  const result = await f.refresh(f.session, undefined);
  assert.equal(result.outcome, 'skipped');
  assert.equal(result.reason, 'no-eligible-input');
});
