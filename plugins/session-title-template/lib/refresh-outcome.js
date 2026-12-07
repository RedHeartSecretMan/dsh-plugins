/**
 * Classify what one explicit title refresh actually did.
 *
 * The Host's `sessionTitle.refresh()` resolves with the title it currently
 * holds even when no provider ran: with no eligible human message it falls back
 * to the existing title without appending an event. Callers therefore cannot use
 * "the promise resolved" as success. The only reliable evidence is the title
 * snapshot before and after the call — a new `session/title` event, and the
 * source that wrote it.
 *
 * No I/O and no Harness imports, so the rules are unit-testable in isolation.
 *
 * @module session-title-template/refresh-outcome
 */

/** Outcomes an explicit refresh can settle into. */
export const REFRESH_OUTCOMES = ['regenerated', 'kept', 'fallback', 'skipped', 'replaced'];

/**
 * Compare two title snapshots around one refresh.
 *
 * `regenerated` and `kept` both mean the provider's result was accepted; they
 * differ only in whether the wording changed. `fallback` means the Host wrote a
 * deterministic truncation because the provider was unavailable. `skipped`
 * means nothing was written at all. `replaced` means a third write won between
 * the refresh and the read-back, so this call's result is not what the session
 * now shows.
 *
 * @param options - Snapshot triple.
 * @param options.before - Title snapshot before the refresh, if any.
 * @param options.accepted - Snapshot the Host returned for this call, if any.
 * @param options.after - Title snapshot read back after the refresh, if any.
 * @returns `{ outcome, reason? }` where reason explains a skipped result.
 */
export function classifyRefresh({ before, accepted, after } = {}) {
  if (after === undefined || after === null) {
    return { outcome: 'skipped', reason: 'no-title' };
  }
  // A later write of any source (provider, fallback or user) means the title on
  // screen is not this call's result, even when the source looks successful.
  if (accepted !== undefined && accepted !== null
    && Number.isSafeInteger(accepted.eventSeq) && after.eventSeq !== accepted.eventSeq) {
    return { outcome: 'replaced' };
  }
  const kind = after.source?.kind;
  const changed = after.eventSeq !== before?.eventSeq;
  if (kind === 'provider' && changed) {
    return { outcome: after.title === before?.title ? 'kept' : 'regenerated' };
  }
  if (kind === 'fallback' && changed) return { outcome: 'fallback' };
  if (kind === 'user') {
    return changed
      ? { outcome: 'replaced' }
      : { outcome: 'skipped', reason: 'no-eligible-input' };
  }
  return { outcome: 'skipped', reason: 'unexpected-source' };
}
