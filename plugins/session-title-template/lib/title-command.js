/**
 * `/title` command grammar and its human-readable status text.
 *
 * Pure functions only: parsing a command line and rendering a snapshot are
 * decisions a caller can test without a session, a route or a browser. The
 * registration half that touches Cordis lives in `lib/commands.js`.
 *
 * @module session-title-template/title-command
 */

/**
 * Verbs the command accepts, in the order the help line lists them.
 *
 * They mirror the session menu: `status` is 查看状态, `refresh` is 自动生成
 * (regenerate and unpin), and `pin` is 固定当前 with an optional title, so the
 * same verb also covers 重命名. There is no separate "restore automatic naming"
 * verb because regenerating already unpins — a second verb would do the same
 * work under a different label.
 */
const VERBS = ['status', 'refresh', 'pin'];

/** Verb that needs no further input, used when the line carries nothing. */
const DEFAULT_VERB = 'status';

/**
 * Split a `/title` argument line into a verb and its input.
 *
 * The bare command is a status request: a person who types `/title` is asking
 * about the title, not invoking nothing.
 *
 * @param rawInput - Text after the command name.
 * @returns `{ verb }`, `{ verb, title }` (pin only), or `{ error, message }`.
 */
export function parseTitleCommand(rawInput) {
  const text = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (text === '') return { verb: DEFAULT_VERB };
  const space = text.search(/\s/u);
  const verb = space === -1 ? text : text.slice(0, space);
  const rest = space === -1 ? '' : text.slice(space + 1).trim();
  if (!VERBS.includes(verb)) {
    return {
      error: 'unknown-verb',
      message: `请用 /title status、refresh 或 /title pin [完整标题]；「${verb}」不是可用的子命令。`,
    };
  }
  if (verb === 'pin') {
    // Pin the current title when no argument is given; a title argument also
    // renames, which is what the menu's 重命名 does.
    return rest === '' ? { verb } : { verb, title: rest };
  }
  // The other verbs take no input; silently ignoring arguments would hide a typo.
  if (rest !== '') {
    return {
      error: 'unexpected-argument',
      message: `请用 /title ${verb}（该子命令不接受参数）；「${rest}」是多余的。`,
    };
  }
  return { verb };
}

/**
 * One actionable sentence per failure category.
 *
 * The keys are exactly the categories `describeTitleFailure` produces, so a real
 * failure always gets advice instead of the generic fallback.
 */
const FAILURE_ADVICE = {
  'invalid-title-format': '模型返回的内容不符合标题格式，可重试一次。',
  'input-budget': '输入超出 maxInputBytes 预算，可调大该值或缩短会话首条消息。',
  'stream-failure': '流式响应中断，检查端点连通性与稳定性。',
  'tool-output': '模型返回了工具调用而非标题文本，检查该端点是否被错误地当作标题模型。',
  timeout: '标题请求超时，检查端点响应速度或适当调大 timeoutMs。',
  'output-truncated': '模型输出被 maxOutputTokens 截断，请调大该值或关闭该端点的深度推理。',
  'provider-failure': '端点返回错误，检查 provider/model 配置、凭据与网络。',
};

/** Format a diagnostic timestamp in the configured time zone when valid. */
function formatFailureTime(at, timezone) {
  if (!Number.isFinite(at)) return undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(at));
    const pick = type => parts.find(part => part.type === type)?.value ?? '';
    const month = pick('month');
    const day = pick('day');
    const hour = pick('hour') === '24' ? '00' : pick('hour');
    const minute = pick('minute');
    if (month && day && hour && minute) return `${month}-${day} ${hour}:${minute}`;
  } catch {
    // Invalid time zone: omit formatted clock time rather than failing status rendering.
  }
  return undefined;
}

/**
 * Turn a failure category into advice a person can act on.
 *
 * @param failure - Snapshot failure description, or null.
 * @returns The advice sentence, or undefined when there is nothing to advise.
 */
export function formatTitleFailure(failure) {
  if (failure === null || failure === undefined) return undefined;
  const category = failure.category;
  if (typeof category !== 'string') return '上一次生成失败，类别未知。';
  return FAILURE_ADVICE[category] ?? `上一次生成失败（类别：${category}）。`;
}

/**
 * Render the status snapshot as compact plain text.
 *
 * Built-in rules and supplements are printed as separate blocks so a
 * `AGENTS.md` excerpt can never be mistaken for the whole rule set. The
 * function never receives provider text, so nothing here can leak a prompt or a
 * response.
 *
 * @param snapshot - Snapshot from `describeTitleState`.
 * @returns Multi-line status text.
 */
export function renderTitleStatus(snapshot) {
  const { summary, builtin = {}, supplemental = {}, title = {}, lastFailure, probe } = snapshot ?? {};
  const lines = [];
  lines.push(`命名规则：${summary ?? '内置规则'}`);

  const rules = [];
  if (builtin.template !== undefined) rules.push(`  标题格式    ${builtin.template}`);
  if (builtin.dateFormat !== undefined || builtin.timezone !== undefined) {
    rules.push(`  日期来源    会话创建时间 · ${builtin.dateFormat ?? ''}${builtin.dateFormat !== undefined && builtin.timezone !== undefined ? ' · ' : ''}${builtin.timezone ?? ''}`);
  }
  if (Array.isArray(builtin.types) && builtin.types.length > 0) rules.push(`  类型词表    ${builtin.types.join('、')}`);
  if (builtin.topicMaxChars !== undefined) rules.push(`  主题长度    ${builtin.topicMinChars ?? 0}-${builtin.topicMaxChars} 字宽`);
  rules.push('  命名素材    仅你发出的消息（助理回复与定时提醒不计入）');
  if (rules.length > 0) lines.push('内置规则', ...rules);

  const count = supplemental.count ?? 0;
  if (count > 0) {
    lines.push(`补充规则（${count}）`);
    for (const source of supplemental.sources ?? []) lines.push(`  ${source}`);
  }

  lines.push('当前标题');
  const value = title.value;
  lines.push(typeof value === 'string' && value.trim() !== '' ? `  ${value}` : '  尚无标题');
  if (title.preset === true) {
    lines.push(`  来源：${title.presetKind === 'schedule' ? '定时任务预设' : '外部预设'}`);
    lines.push('  状态：预设（自动命名不会覆盖）');
  } else {
    if (title.source !== undefined) lines.push(`  来源：${describeSource(title.source)}`);
    lines.push(`  状态：${title.pinned === true ? '已固定（自动命名不再覆盖）' : '未固定'}`);
  }

  if (lastFailure !== null && lastFailure !== undefined) {
    const where = typeof lastFailure.route === 'string' ? `，路由 ${lastFailure.route}` : '';
    const attempt = Number.isSafeInteger(lastFailure.attempt) ? `，第 ${lastFailure.attempt} 次尝试` : '';
    const whenText = formatFailureTime(lastFailure.at, builtin.timezone);
    const when = whenText === undefined ? '' : `，时间 ${whenText}`;
    lines.push(`最近失败：${lastFailure.category ?? '未知'}${where}${attempt}${when}`);
    const advice = formatTitleFailure(lastFailure);
    if (advice !== undefined) lines.push(`  建议：${advice}`);
  }

  if (probe !== null && probe !== undefined) {
    lines.push(`探针结论：${probe.verdict === 'supported'
      ? '开发者角色正常，该端点能读到标题指令块'
      : '该端点丢弃了指令块，标题指令可能未送达'}`);
  }

  return lines.join('\n');
}

/**
 * Name a title source in user terms.
 *
 * @param source - Source kind from the title snapshot.
 * @returns Human description.
 */
function describeSource(source) {
  if (source === 'user') return '手动固定';
  if (source === 'provider') return '自动生成';
  if (source === 'fallback') return '临时回退（尚未生成正式标题）';
  return String(source);
}
