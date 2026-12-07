/**
 * The session-title status projection: what the Client can see about a title.
 *
 * The Harness drives session projections for us: a pure `apply` folds committed
 * events into one plain-JSON state per session, and a `wire` block projects that
 * state to the Client. Declaring `summary: true` puts the key on every Session
 * list row, so a row can render a title-status icon without opening the session
 * and without any Remote method of our own.
 *
 * Only log-derived facts travel here. The failure category and probe verdict
 * stay on the Host because they are process-local observations, not history: a
 * restarted Harness has no basis for claiming them, and a cached value would
 * outlive the condition that produced it.
 *
 * The projection also separates two states the Host's `source` alone cannot:
 * a title the user pinned by hand, and a title some external owner wrote before
 * the first human message (a scheduled task reuses `sessionTitle.rename()`, so
 * both arrive as `source: 'user'`). `preset` and `schedule` are that
 * distinction, derived only from event order and message sources.
 *
 * @module session-title-template/projection
 */

/** Projection key owned by this plugin; no current host key occupies it. */
export const SESSION_TITLE_STATE_KEY = 'sessionTitleState';

/** Title sources a client can distinguish. Mirrors the host's SessionTitleSource kinds. */
const SOURCE_KINDS = ['fallback', 'provider', 'user'];

/**
 * A structural schema: the projection registry only ever calls `parse`, so a
 * tiny validator is enough and saves a `zod` dependency that a profile-installed
 * plugin cannot resolve anyway.
 *
 * @param check - Predicate deciding whether a value is acceptable.
 * @returns A schema object exposing `parse`, which throws on rejection.
 */
function schema(check) {
  return {
    parse(value) {
      if (!check(value)) throw new TypeError('session-title-template: projection value rejected');
      return value;
    },
  };
}

const isSource = value => value === null || SOURCE_KINDS.includes(value);
const isTitle = value => value === null || typeof value === 'string';
const isFlag = value => typeof value === 'boolean';
const isSeq = value => value === null || (Number.isSafeInteger(value) && value >= 0);
const isMessageSource = value => value === null || typeof value === 'string';

/** Written state: the folded title facts plus the preset evidence. */
const stateSchema = schema(value => value !== null
  && typeof value === 'object'
  && isTitle(value.title)
  && isSource(value.source)
  && isFlag(value.pinned)
  && isFlag(value.preset)
  && isFlag(value.schedule)
  && isSeq(value.firstUserSeq)
  && isMessageSource(value.firstMessageSource));

/** Client view: the fields a row needs, without the ordering evidence. */
const viewSchema = schema(value => value !== null
  && typeof value === 'object'
  && isTitle(value.title)
  && isSource(value.source)
  && isFlag(value.pinned)
  && isFlag(value.preset)
  && isFlag(value.schedule));

/**
 * Report whether a user-sourced title event predates every human message.
 *
 * The same predicate feeds the live fold and the cold-log scan, so a scheduled
 * or external preset cannot be classified two different ways.
 *
 * @param source - Title event source kind.
 * @param titleSeq - Title event sequence, when known.
 * @param firstUserSeq - First human message sequence, or null when none exists.
 * @returns `true` when the title was written before the session had a human message.
 */
function isPresetTitle(source, titleSeq, firstUserSeq) {
  if (source !== 'user') return false;
  if (firstUserSeq === null) return true;
  return Number.isSafeInteger(titleSeq) && titleSeq < firstUserSeq;
}

/** State before any relevant event lands. */
function initialState() {
  return {
    title: null, source: null, pinned: false, preset: false, schedule: false,
    firstUserSeq: null, firstMessageSource: null,
  };
}

/**
 * Fold one committed event into the title state.
 *
 * An unrelated event returns the same reference: the registry compares with
 * `Object.is` and does nothing when the reference is unchanged, so returning a
 * fresh object here would make every event look like a title change.
 *
 * @param state - State covering all prior events.
 * @param event - Next committed session event.
 * @returns The next state, or the same state when the event is not ours.
 */
function apply(state, event) {
  if (event?.type === 'user/message') {
    const source = event.data?.source?.kind ?? null;
    const first = state.firstMessageSource === null;
    const firstUserSeq = source === 'user' && state.firstUserSeq === null && Number.isSafeInteger(event.seq)
      ? event.seq
      : state.firstUserSeq;
    if (!first && firstUserSeq === state.firstUserSeq) return state;
    const firstMessageSource = first ? source : state.firstMessageSource;
    return {
      ...state,
      firstUserSeq,
      firstMessageSource,
      // Only the first message can identify a scheduled delivery: a reminder
      // arriving later in an externally preset session must not relabel it.
      schedule: firstMessageSource === 'schedule',
    };
  }
  if (event?.type !== 'session/title') return state;
  const source = event.data?.source?.kind;
  return {
    title: typeof event.data.title === 'string' ? event.data.title : null,
    source: isSource(source) ? source : null,
    // Pinning is the host's own rule: a user-sourced title pins the session.
    pinned: source === 'user',
    preset: isPresetTitle(source, event.seq, state.firstUserSeq),
    schedule: state.schedule,
    firstUserSeq: state.firstUserSeq,
    firstMessageSource: state.firstMessageSource,
  };
}

/**
 * Derive the preset facts from a complete event log.
 *
 * A cold session has no live projection handle, but its status still needs the
 * same distinction. The rule is the one `apply` implements: a user-sourced title
 * that predates every human message cannot have been pinned by the user.
 *
 * @param events - Complete ordered session events.
 * @returns `{ preset, schedule }`, or undefined when the log carries no title.
 */
export function presetFactsOfEvents(events) {
  if (!Array.isArray(events)) return undefined;
  let firstUserSeq = null;
  let firstMessageSource = null;
  let titleEvent;
  for (const event of events) {
    if (event?.type === 'user/message') {
      const source = event.data?.source?.kind ?? null;
      if (firstMessageSource === null) firstMessageSource = source;
      if (source === 'user' && firstUserSeq === null && Number.isSafeInteger(event.seq)) firstUserSeq = event.seq;
    } else if (event?.type === 'session/title') {
      titleEvent = event;
    }
  }
  if (titleEvent === undefined) return undefined;
  const source = titleEvent.data?.source?.kind;
  return {
    preset: isPresetTitle(source, titleEvent.seq, firstUserSeq),
    schedule: firstMessageSource === 'schedule',
  };
}

/** Cached client views, so one immutable state always maps to one view object. */
const viewCache = new WeakMap();

/** Build or reuse the client view for one state. */
function viewOf(state) {
  let view = viewCache.get(state);
  if (view === undefined) {
    view = {
      title: state.title,
      source: state.source,
      pinned: state.pinned,
      preset: state.preset,
      schedule: state.schedule,
    };
    viewCache.set(state, view);
  }
  return view;
}

/**
 * The projection definition handed to `ctx.sessionProjections.register()`.
 *
 * `stateVersion` must be bumped when the folded fields or their meaning change:
 * it invalidates persisted checkpoints that would otherwise seed a stale shape.
 */
export const titleStateProjectionDefinition = {
  key: SESSION_TITLE_STATE_KEY,
  stateVersion: 2,
  stateSchema,
  init: () => initialState(),
  apply,
  wire: {
    viewSchema,
    view: viewOf,
    summary: true,
  },
};
