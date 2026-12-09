import assert from 'node:assert/strict';
import { test } from 'node:test';

const { callWithRetry } = await import('../lib/title-runtime.js');
const { resolveConfig } = await import('../lib/config.js');
const { compileTitlePattern } = await import('../lib/title.js');

const baseConfig = resolveConfig({ language: 'zh' });
const pattern = compileTitlePattern(baseConfig.template, baseConfig.types.map(entry => entry.key));
const stop = () => ({ type: 'finish', reason: { kind: 'stop' } });

/** Run one title refresh through the real retry loop with a scripted reply. */
function run({ forceRoleless, reply }) {
  const calls = [];
  const notes = [];
  const events = [];
  let probeCalls = 0;
  const ctx = {
    llm: {
      async prepareCall(base, signal, select) {
        const controls = select ? select(base, { reasoning: { efforts: [{ id: 'low' }] } }) : base;
        return {
          config: { ...controls, provider: 'primary', model: 'flash' },
          stream(options) {
            calls.push(options);
            return (async function* () {
              yield { type: 'text-delta', index: 0, text: reply };
              yield stop();
            })();
          },
        };
      },
    },
  };
  return {
    calls,
    notes,
    events,
    probeCalls: () => probeCalls,
    run: () => callWithRetry({
      routes: [{ provider: 'primary', model: 'flash' }],
      prompt: { system: 'system instructions', input: 'Update the title from this JSON object.' },
      messageSeqs: [1],
      context: {
        options: {
          pattern, date: '1207', template: baseConfig.template, types: baseConfig.types,
          cjkSpacing: baseConfig.cjkSpacing, topicMaxChars: baseConfig.topicMaxChars,
        },
        sessionId: 'S1',
      },
      config: { ...baseConfig, forceRoleless, retryAttempts: 1, retryDelayMs: 0 },
      request: { session: { id: 'S1', append: (type, data) => events.push({ type, data }) } },
      signal: new AbortController().signal,
      deps: {
        ctx,
        state: { note: line => notes.push(line), record() {} },
        roleProbe: { async ensure() { probeCalls += 1; }, verdictOf: () => ({ verdict: 'supported' }) },
        providerId: 'session-title-template',
      },
    }),
  };
}

test('roleless mode delivers every title instruction in the user message', async () => {
  const f = run({ forceRoleless: true, reply: '[1207][修复] 修复登录超时' });
  const result = await f.run();
  assert.equal(result.title, '[1207][修复] 修复登录超时');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].system, undefined);
  assert.match(f.calls[0].messages[0].content[0].text, /^system instructions\n\nUpdate the title/u);
  assert.ok(f.notes.some(line => line.includes('title-call-roleless') && line.includes('result=ok')));
  assert.equal(f.probeCalls(), 0, 'roleless mode does not start the role probe');
  assert.deepEqual(f.events, [], 'roleless delivery cannot use the canonical replay event');
});

test('roleless mode off keeps normal delivery and does not auto-retry a malformed reply', async () => {
  const f = run({ forceRoleless: false, reply: 'not a title' });
  await assert.rejects(f.run(), /did not match the title template/u);
  assert.equal(f.calls.length, 1, 'roleless is opt-in, not an automatic recovery path');
  assert.notEqual(f.calls[0].system, undefined, 'normal delivery still sends the system prompt');
  assert.equal(f.probeCalls(), 1, 'normal mode still observes the route with the probe');
});
