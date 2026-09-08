import test from 'node:test';
import assert from 'node:assert/strict';
import * as uiState from '../public/ui/state.js';
const { escapeHtml, safeHref, normalizeWatchlist, makeWatchItem, buildResearchRequest, buildResearchHistory, formatDate, modeLabel } = uiState;
import { detectTicker } from '../public/core/index.js';

test('HTML content is escaped instead of interpreted', () => {
  assert.equal(escapeHtml('<img src=x onerror="bad()"> & \'ok\''), '&lt;img src=x onerror=&quot;bad()&quot;&gt; &amp; &#39;ok&#39;');
});

test('source links accept only credential-free HTTP and HTTPS URLs', () => {
  assert.equal(safeHref('https://example.com/source?q=1'), 'https://example.com/source?q=1');
  for (const url of ['javascript:alert(1)', 'data:text/html,bad', 'file:///etc/passwd', 'https://user:pass@example.com', '//example.com', 'not a url']) assert.equal(safeHref(url), '');
});

test('watchlist input is constrained and rejects malformed persisted entries', () => {
  assert.deepEqual(normalizeWatchlist('bad JSON'), []);
  assert.deepEqual(normalizeWatchlist({}), []);
  const entries = [{ id: 'nvda', ticker: 'NVDA', title: 'Research', summary: 'A', savedAt: '2025-03-01', query: 'query', horizon: 'half-year', mode: 'replay', result: { mode: 'replay' } }, { title: 'missing id' }];
  const output = normalizeWatchlist(JSON.stringify(entries));
  assert.equal(output.length, 1);
  assert.equal(output[0].ticker, 'NVDA');
  assert.equal(normalizeWatchlist(JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ ...entries[0], id: String(i) })))).length, 12);
});

test('watch item preserves the accepted research baseline and explicit mode', () => {
  const result = { ticker: 'NVDA', title: '经营预期', summary: 'Evidence-based', mode: 'replay', asOf: '2025-02-26', claims: [] };
  const saved = makeWatchItem(result, '财报怎么看', 'half-year', '2025-03-01T00:00:00Z');
  assert.equal(saved.result.summary, 'Evidence-based');
  assert.equal(saved.query, '财报怎么看');
  assert.equal(saved.horizon, 'half-year');
  assert.equal(saved.mode, 'replay');
  assert.equal(saved.id, 'NVDA-replay');
});

test('research payload constrains roles, mode, horizon and history length', () => {
  const history = [{ role: 'system', content: 'bad' }, ...Array.from({ length: 25 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }))];
  const payload = buildResearchRequest({ query: '  test  ', mode: 'unknown', stage: 'bad', history, horizon: 'bad' });
  assert.equal(payload.query, 'test');
  assert.equal(payload.mode, 'replay');
  assert.equal(payload.stage, 'initial');
  assert.equal(payload.horizon, 'unspecified');
  assert.equal(payload.history.length, 12);
  assert.ok(payload.history.every((item) => ['user', 'assistant'].includes(item.role)));
});

test('replay mode and unknown dates never imply realtime verification', () => {
  assert.match(modeLabel('replay'), /非实时/);
  assert.equal(formatDate('not a date'), '时间未提供');
  assert.equal(formatDate(null), '时间未提供');
});

test('restored follow-up preserves its saved research object without changing user wording', () => {
  const result = { ticker: 'NVDA', mode: 'replay', title: '半年视角', summary: '根据现有证据继续跟踪' };
  const saved = makeWatchItem(result, '我考虑持有半年', 'half-year');
  const restored = normalizeWatchlist(JSON.stringify([saved]))[0];
  const turns = [{ query: restored.query, result: restored.result }];
  const history = buildResearchHistory(turns);
  const payload = buildResearchRequest({ query: '演示新证据更新', mode: 'replay', stage: 'update', history, horizon: restored.horizon });
  assert.equal(payload.query, '演示新证据更新');
  assert.equal(history[0].content, '我考虑持有半年');
  assert.ok(payload.history.some((item) => item.content.includes('当前研究对象：NVDA') && item.content.includes('不是用户新增陈述')));
  assert.equal(detectTicker(payload.query, payload.history), 'NVDA');
});

test('a newly named company overrides the restored research object', () => {
  const history = buildResearchHistory([{ query: '现在能买吗？', result: { ticker: 'NVDA', summary: '此前研究' } }]);
  const payload = buildResearchRequest({ query: '改为研究 MRVL', mode: 'live', history });
  assert.equal(payload.query, '改为研究 MRVL');
  assert.equal(detectTicker(payload.query, payload.history), 'MRVL');
});

test('a new conversation has no invented default research object', () => {
  assert.deepEqual(buildResearchHistory([]), []);
  const history = buildResearchHistory([{ query: '现在能买吗？', result: { ticker: '未指定标的', summary: '需要确认公司' } }]);
  assert.equal(history.length, 2);
  assert.ok(history.every((item) => !item.content.includes('当前研究对象：')));
});

test('known service status opens free research while unresolved service uses safe replay', () => {
  assert.equal(typeof uiState.defaultResearchMode, 'function');
  assert.equal(uiState.defaultResearchMode({ modelConfigured: true, modelVerified: false }), 'live');
  assert.equal(uiState.defaultResearchMode({ modelConfigured: false }), 'live');
  assert.equal(uiState.defaultResearchMode(null), 'replay');
});

test('explicit position reaches requests and survives save and restore without inferring holdings', () => {
  for (const position of ['held', 'considering', 'unspecified']) {
    const request = buildResearchRequest({ query: 'AMD 的增长质量如何？', mode: 'live', horizon: 'half-year', position });
    assert.equal(request.position, position);
    const saved = makeWatchItem({ ticker: 'AMD', title: '增长研究', summary: '待核实', mode: 'live' }, request.query, request.horizon, '2026-09-08', position);
    assert.equal(normalizeWatchlist([saved])[0].position, position);
  }
  assert.equal(buildResearchRequest({ query: '现在能买吗？', horizon: 'half-year' }).position, 'unspecified');
  assert.equal(buildResearchRequest({ query: 'AMD', position: 'made-up' }).position, 'unspecified');
  const legacy = { id: 'old', ticker: 'NVDA', title: '原有记录', horizon: 'half-year', result: {} };
  assert.equal(normalizeWatchlist([legacy])[0].position, 'unspecified');
  assert.equal(normalizeWatchlist([legacy])[0].title, '原有记录');
});

test('public-source previews never claim the model was called', () => {
  assert.match(modeLabel('preview'), /公开资料预览/);
  assert.match(modeLabel('preview'), /未调用模型/);
  assert.match(modeLabel('live'), /公开资料检索/);
  assert.match(modeLabel('live'), /真实模型/);
  assert.equal(buildResearchRequest({ query: '继续研究 AMD', mode: 'preview' }).mode, 'live');
});
