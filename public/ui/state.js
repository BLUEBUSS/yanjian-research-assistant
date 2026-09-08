export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

export function safeHref(value) {
  try {
    const url = new URL(String(value));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function normalizeWatchlist(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.id === 'string' && typeof item.ticker === 'string' && typeof item.title === 'string' && item.result && typeof item.result === 'object').slice(0, 12).map((item) => ({ ...item, position: normalizePosition(item.position) }));
  } catch { return []; }
}

function normalizePosition(position) {
  return ['held', 'considering'].includes(position) ? position : 'unspecified';
}

export function makeWatchItem(result, query, horizon, savedAt = new Date().toISOString(), position = 'unspecified') {
  return { id: `${result.ticker || 'research'}-${result.mode}`, ticker: result.ticker || '研究', title: result.title, summary: result.summary, mode: result.mode, savedAt, query, horizon, position: normalizePosition(position), result: structuredClone(result) };
}

export function buildResearchHistory(turns) {
  const entries = Array.isArray(turns) ? turns : [];
  const history = entries.flatMap((turn) => [
    { role: 'user', content: String(turn.query ?? '') },
    { role: 'assistant', content: String(turn.result?.summary ?? '') },
  ]);
  const ticker = String(entries.at(-1)?.result?.ticker ?? '').trim().toUpperCase();
  // A saved follow-up may omit the company name. Restore explicit application state,
  // without pretending the user supplied a holding, preference, or new statement.
  if (/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(ticker)) {
    history.push({ role: 'user', content: `【应用研究上下文，不是用户新增陈述】当前研究对象：${ticker}。最新问题若明确更换对象，以最新问题为准。` });
  }
  return history;
}

export function buildResearchRequest({ query, mode, stage, history, horizon, position }) {
  return {
    query: String(query ?? '').trim().slice(0, 4000),
    mode: ['live', 'preview'].includes(mode) ? 'live' : 'replay',
    stage: stage === 'update' ? 'update' : 'initial',
    horizon: ['short', 'half-year'].includes(horizon) ? horizon : 'unspecified',
    position: normalizePosition(position),
    history: (Array.isArray(history) ? history : []).filter((item) => ['user', 'assistant'].includes(item.role) && typeof item.content === 'string').slice(-12).map((item) => ({ role: item.role, content: item.content.slice(0, 6000) })),
  };
}

export function formatDate(value) {
  if (!value) return '时间未提供';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未提供' : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(date);
}

export function modeLabel(mode) {
  if (mode === 'preview') return '公开资料预览 · 未调用模型';
  return mode === 'live' ? '公开资料检索 + 真实模型 · 时点见来源' : '历史案例回放 · 非实时';
}

export function defaultResearchMode(status) {
  return status && typeof status.modelConfigured === 'boolean' ? 'live' : 'replay';
}
