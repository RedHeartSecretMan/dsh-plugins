/**
 * The one explicit-refresh entry point shared by every surface.
 *
 * `/title refresh`, the sidebar's silent POST route, and the
 * `refresh_current_session_title` tool all need the same answer: what did this
 * call actually change? Keeping the wrapper here means the outcome rule and the
 * forced-refresh bookkeeping cannot drift between the three callers again.
 *
 * @module session-title-template/refresh
 */

import { classifyRefresh } from './refresh-outcome.js';

/**
 * Build the shared refresh function for one plugin activation.
 *
 * The forced-refresh set is the plugin's signal to its own provider that the
 * model must be called even when the normal stability rules would keep the
 * current title. It is released even when the Host call throws.
 *
 * @param options - Plugin collaborators.
 * @param options.ctx - Plugin context exposing `sessionTitle`.
 * @param options.forcedRefreshes - Set of session ids marked as explicit.
 * @returns Async function `(session, signal) => { before, after, outcome, reason }`.
 */
export function createRefresh({ ctx, forcedRefreshes }) {
  return async function refreshSession(session, signal) {
    const id = String(session.id);
    const before = ctx.sessionTitle.get(session);
    forcedRefreshes.add(id);
    let accepted;
    try {
      accepted = await ctx.sessionTitle.refresh(session, signal);
    } finally {
      forcedRefreshes.delete(id);
    }
    const after = ctx.sessionTitle.get(session);
    return { before, accepted, after, ...classifyRefresh({ before, accepted, after }) };
  };
}
