import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  titleStateProjectionDefinition, presetFactsOfEvents, SESSION_TITLE_STATE_KEY,
} = await import('../lib/projection.js');

/** Fold a list of events over the definition's unit, returning the final state. */
function fold(events, header = {}) {
  const { init, apply } = titleStateProjectionDefinition;
  return events.reduce((state, event) => apply(state, event), init(header, 0));
}

/** One `session/title` event with the given source kind. */
function titleEvent(title, kind = 'provider', seq = 1) {
  return {
    seq,
    type: 'session/title',
    data: { title, messageSeqs: [1], source: kind === 'provider' ? { kind, provider: 'p', model: { provider: 'p', model: 'm' } } : { kind } },
  };
}

/** One user message with the given source kind. */
function messageEvent(seq, source = 'user') {
  return { seq, type: 'user/message', data: { source: { kind: source }, content: [{ type: 'text', text: 'x' }] } };
}

test('the projection key is the plugin-owned name, not a host key', () => {
  assert.equal(SESSION_TITLE_STATE_KEY, 'sessionTitleState');
  assert.equal(titleStateProjectionDefinition.key, SESSION_TITLE_STATE_KEY);
});

test('a session with no title event reports an empty state', () => {
  const state = fold([]);
  assert.equal(state.title, null);
  assert.equal(state.source, null);
  assert.equal(state.pinned, false);
  assert.equal(state.preset, false);
  assert.equal(state.schedule, false);
});

test('a title event becomes the current title and reports its source', () => {
  const state = fold([messageEvent(1), titleEvent('[1124][修复] 修复登录超时', 'provider', 2)]);
  assert.equal(state.title, '[1124][修复] 修复登录超时');
  assert.equal(state.source, 'provider');
  assert.equal(state.pinned, false);
  assert.equal(state.preset, false);
});

test('the newest title event wins, matching the host fold', () => {
  const state = fold([titleEvent('[1124][探索] 第一次', 'provider', 2), titleEvent('[1124][修复] 第二次', 'provider', 4)]);
  assert.equal(state.title, '[1124][修复] 第二次');
});

test('a user title written after a human message is reported as manually pinned', () => {
  const state = fold([messageEvent(1), titleEvent('[1124][文档] 我的标题', 'user', 2)]);
  assert.equal(state.source, 'user');
  assert.equal(state.pinned, true);
  assert.equal(state.preset, false);
});

test('a user title that predates every human message is a preset, not a manual pin', () => {
  const state = fold([titleEvent('[1124][运维] 任务名', 'user', 3), messageEvent(9, 'schedule')]);
  assert.equal(state.pinned, true, 'the host still treats it as a pinned user title');
  assert.equal(state.preset, true);
  assert.equal(state.schedule, true);
});

test('a preset remains a preset after the session later receives a human message', () => {
  const state = fold([
    titleEvent('[1124][运维] 任务名', 'user', 3),
    messageEvent(9, 'schedule'),
    messageEvent(40, 'user'),
  ]);
  assert.equal(state.preset, true);
});

test('a manual pin after a human message clears the preset flag', () => {
  const state = fold([
    titleEvent('[1124][运维] 任务名', 'user', 3),
    messageEvent(40, 'user'),
    titleEvent('[1124][文档] 用户自己改的', 'user', 41),
  ]);
  assert.equal(state.preset, false);
  assert.equal(state.pinned, true);
});

test('a later automatic title releases the pin and the preset', () => {
  const state = fold([titleEvent('[1124][文档] 我的标题', 'user', 2), messageEvent(3), titleEvent('[1124][修复] 自动改名', 'provider', 4)]);
  assert.equal(state.pinned, false);
  assert.equal(state.preset, false);
  assert.equal(state.source, 'provider');
});

test('events the unit does not own return the same state reference', () => {
  const before = fold([messageEvent(1), titleEvent('[1124][修复] 修复登录超时', 'provider', 2)]);
  const { apply } = titleStateProjectionDefinition;
  const after = apply(before, { type: 'turn/start', data: { turn: 1 } });
  assert.equal(after, before, 'an unchanged reference means zero downstream work');
});

test('presetFactsOfEvents derives the same facts from a cold log', () => {
  const facts = presetFactsOfEvents([
    titleEvent('[1124][运维] 任务名', 'user', 3),
    messageEvent(9, 'schedule'),
  ]);
  assert.deepEqual(facts, { preset: true, schedule: true });
  assert.equal(presetFactsOfEvents([messageEvent(1), titleEvent('人工标题', 'user', 2)]).preset, false);
  assert.equal(presetFactsOfEvents([{ type: 'turn/start' }]), undefined);
});

test('a later scheduled reminder does not relabel an externally preset session', () => {
  const state = fold([
    titleEvent('[1124][文档] 外部入口预设', 'user', 2),
    messageEvent(5, 'user'),
    messageEvent(9, 'schedule'),
  ]);
  assert.equal(state.preset, true);
  assert.equal(state.schedule, false, 'the first message was human, so the preset is external');
});

test('the wire view carries only log-derived fields', () => {
  const { wire } = titleStateProjectionDefinition;
  const state = fold([messageEvent(1), titleEvent('[1124][修复] 修复登录超时', 'provider', 2)]);
  const view = wire.view(state);
  assert.deepEqual(Object.keys(view).sort(), ['pinned', 'preset', 'schedule', 'source', 'title']);
  assert.equal('firstUserSeq' in view, false, 'ordering evidence stays on the host');
  assert.equal(wire.summary, true, 'session list rows must carry this key');
});

test('the wire view is reference-stable for unchanged state', () => {
  const { wire } = titleStateProjectionDefinition;
  const state = fold([messageEvent(1), titleEvent('[1124][修复] 修复登录超时', 'provider', 2)]);
  assert.equal(wire.view(state), wire.view(state));
});

test('the state is plain JSON so the projection cache can checkpoint it', () => {
  const state = fold([messageEvent(1), titleEvent('[1124][修复] 修复登录超时', 'provider', 2)]);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test('both schemas accept the real shapes and reject wrong ones', () => {
  const { stateSchema, wire } = titleStateProjectionDefinition;
  const empty = { title: null, source: null, pinned: false, preset: false, schedule: false, firstUserSeq: null, firstMessageSource: null };
  assert.doesNotThrow(() => stateSchema.parse(empty));
  assert.doesNotThrow(() => stateSchema.parse({ title: '[1124][修复] x', source: 'provider', pinned: false, preset: false, schedule: false, firstUserSeq: 1, firstMessageSource: 'user' }));
  assert.throws(() => stateSchema.parse({ title: 42, source: null, pinned: false, preset: false, schedule: false, firstUserSeq: null, firstMessageSource: null }));
  assert.throws(() => stateSchema.parse({ title: null, source: 'nonsense', pinned: false, preset: false, schedule: false, firstUserSeq: null, firstMessageSource: null }));
  const state = fold([messageEvent(1), titleEvent('[1124][修复] 修复登录超时', 'provider', 2)]);
  assert.doesNotThrow(() => wire.viewSchema.parse(wire.view(state)));
});

test('the projection declares a non-negative state version', () => {
  assert.ok(Number.isSafeInteger(titleStateProjectionDefinition.stateVersion));
  assert.ok(titleStateProjectionDefinition.stateVersion >= 2);
});
