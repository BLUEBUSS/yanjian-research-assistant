import { escapeHtml as h, normalizeWatchlist, makeWatchItem, buildResearchRequest, buildResearchHistory, modeLabel, formatDate, defaultResearchMode } from './ui/state.js';
import { renderResearch, renderEvidence } from './ui/render.js';

const $ = (selector) => document.querySelector(selector);
const storageKey = 'yanjian.watchlist.v1';
const state = { mode: 'replay', modeSelected: false, stage: 'initial', horizon: 'unspecified', position: 'unspecified', turns: [], view: 'home', watches: [], pending: false, controller: null, lastRequest: null, currentWatch: null, status: null };
let toastTimer;
try { state.watches = normalizeWatchlist(localStorage.getItem(storageKey)); } catch { /* Browsers can disable local storage. Saving remains an explicit operation. */ }

function notify(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function latest() { return state.turns.at(-1); }

function setView(view) {
  state.view = view;
  $('#welcome').hidden = view !== 'home';
  $('#thread-layout').hidden = view !== 'research';
  $('#watchlist-view').hidden = view !== 'watchlist';
  $('#composer-area').hidden = view === 'watchlist';
  $('#page-name').textContent = view === 'watchlist' ? '我的关注' : '研究工作台';
  document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('active', view === 'watchlist' ? button.dataset.action === 'watchlist' : button.dataset.action === 'home'));
  $('#sidebar').classList.remove('open');
  $('[data-action="menu"]').setAttribute('aria-expanded', 'false');
}

function setMode(mode, clear = false) {
  state.mode = ['live', 'preview'].includes(mode) ? 'live' : 'replay';
  $('#mode-select').value = state.mode;
  const displayMode = state.mode === 'live' && state.status?.modelConfigured === false ? 'preview' : state.mode;
  $('#mode-note').innerHTML = `<span class="status-dot"></span> ${h(state.mode === 'live' && !state.status ? '自由研究 · 正在确认模型配置' : modeLabel(displayMode))}`;
  if (clear) {
    state.turns = [];
    state.stage = 'initial';
    state.currentWatch = null;
    $('#error-panel').hidden = true;
    setView('home');
    notify(state.mode === 'live' ? state.status?.modelConfigured ? '已切换自由研究：公开资料检索 + 真实模型，来源日期会单独标明。' : '已切换自由研究。当前可预览公开资料，配置模型后可生成 AI 分析。' : '已切换历史案例回放。使用固定历史材料，不是实时研究。');
  }
}

function setHorizon(horizon) {
  state.horizon = ['short', 'half-year'].includes(horizon) ? horizon : 'unspecified';
  document.querySelectorAll('[data-horizon]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.horizon === state.horizon)));
  $('#horizon-context').textContent = state.horizon === 'half-year' ? '关注经营兑现与判断失效条件' : state.horizon === 'short' ? '关注近期事件，不把波动当作因果' : '可随时调整研究视角';
}

function setPosition(position) {
  state.position = ['held', 'considering'].includes(position) ? position : 'unspecified';
  document.querySelectorAll('[data-position]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.position === state.position)));
  $('#position-context').textContent = state.position === 'held' ? '以持有和复盘为视角' : state.position === 'considering' ? '以买入前核查为视角' : '关注不等于持仓';
}

function renderConversation(pendingQuery = '') {
  $('#conversation').innerHTML = state.turns.map((turn, index) => {
    const query = `<div class="user-message"><span class="user-avatar" aria-hidden="true">我</span><p>${h(turn.query)}</p></div>`;
    if (index < state.turns.length - 1) return `<div class="previous-turn">${query}<details class="previous-answer"><summary>展开上一轮结论 · ${h(turn.result.title)}</summary><p>${h(turn.result.summary)}</p></details></div>`;
    return `${query}${renderResearch(turn.result, index)}`;
  }).join('') + (pendingQuery ? `<div class="user-message pending-query"><span class="user-avatar" aria-hidden="true">我</span><p>${h(pendingQuery)}</p></div>` : '');
  const current = latest();
  $('#evidence-root').innerHTML = current ? renderEvidence(current.result, state.turns.length - 1) : '';
  if (state.currentWatch && current) {
    const actions = $('.report-actions');
    if (actions && current.result.mode === 'replay') actions.insertAdjacentHTML('beforeend', '<button class="button button-subtle" data-action="update"><span aria-hidden="true">↻</span> 演示新证据更新</button>');
  }
}

function renderWatches() {
  $('#watch-count').textContent = String(state.watches.length);
  $('#saved-list').innerHTML = state.watches.length ? state.watches.map((watch) => `<button class="saved-item" data-watch="${h(watch.id)}"><span class="saved-symbol" aria-hidden="true">⌑</span><span><strong>${h(watch.ticker)}</strong><small>${h(watch.title)}</small></span></button>`).join('') : '<p class="saved-empty">值得关注的，不只是价格。<br>研究后保存一条判断，<br>看看什么会让它改变。</p>';
  $('#watchlist-cards').innerHTML = state.watches.length ? state.watches.map((watch) => `<article class="watchlist-card"><div class="watchlist-card-top"><span class="watch-ticker">${h(watch.ticker)}</span><span class="watch-date">保存于 ${h(formatDate(watch.savedAt))}</span></div><h2>${h(watch.title)}</h2><p>${h(watch.summary)}</p><div class="watch-card-actions"><button class="button button-primary" data-watch="${h(watch.id)}">打开保存的研究</button><button class="button button-subtle" data-watch-update="${h(watch.id)}">${watch.mode === 'replay' ? '↻ 演示新证据更新' : '↻ 重新研究'}</button><button class="button delete-watch" data-watch-delete="${h(watch.id)}">移除关注</button></div></article>`).join('') : '<div class="watch-empty-large"><p>还没有保存的判断。完成一次研究后，<br>点击“保存判断并关注变化”开始追踪。</p><button class="button button-primary" data-action="new">开始一次研究 ↗</button></div>';
}

function writeWatches(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    state.watches = next;
    renderWatches();
    return true;
  } catch {
    notify('浏览器暂时无法保存。你可以导出研究 JSON，保留这次判断。');
    return false;
  }
}

function openWatch(id) {
  const watch = state.watches.find((item) => item.id === id);
  if (!watch) return;
  state.turns = [{ query: watch.query || '打开已保存的研究', result: watch.result }];
  state.stage = watch.result.change ? 'update' : 'initial';
  state.currentWatch = id;
  setMode(watch.mode);
  state.modeSelected = true;
  setHorizon(watch.horizon);
  setPosition(watch.position);
  setView('research');
  $('#error-panel').hidden = true;
  renderConversation();
  $('#workspace-scroll').scrollTop = 0;
}

function newResearch() {
  if (state.pending) return;
  state.turns = [];
  state.stage = 'initial';
  state.currentWatch = null;
  state.lastRequest = null;
  state.modeSelected = true;
  setMode('live');
  $('#query-input').value = '';
  $('#error-panel').hidden = true;
  setView('home');
  setHorizon('unspecified');
  setPosition('unspecified');
  $('#workspace-scroll').scrollTop = 0;
  $('#query-input').focus();
}

function setBusy(busy) {
  state.pending = busy;
  $('#loading').hidden = !busy;
  $('#send-button').disabled = busy;
  $('#mode-select').disabled = busy;
  $('#query-input').readOnly = busy;
  document.querySelectorAll('[data-horizon], [data-position]').forEach((button) => { button.disabled = busy; });
  $('#research-form').setAttribute('aria-busy', String(busy));
  $('#send-button .send-label').textContent = busy ? '分析中' : state.turns.length ? '继续提问' : '开始研究';
}

async function requestResearch(query, stage = state.stage, retryPayload = null) {
  if (state.pending || !String(query).trim()) return;
  const history = buildResearchHistory(state.turns);
  const payload = retryPayload || buildResearchRequest({ query, mode: state.mode, stage, history, horizon: state.horizon, position: state.position });
  state.modeSelected = true;
  state.lastRequest = payload;
  state.controller = new AbortController();
  const controller = state.controller;
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
  $('#error-panel').hidden = true;
  setView('research');
  renderConversation(payload.query);
  setBusy(true);
  $('#loading-message').textContent = payload.mode === 'replay' ? '读取固定历史案例，整理事实、判断与更新条件。' : state.status?.modelConfigured ? '检索公开资料并请求真实模型。每条材料保留来源日期。' : '检索公开资料。当前未配置模型，仅展示资料预览，不生成 AI 判断。';
  $('#loading').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  try {
    const response = await fetch('/api/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : '服务暂时不可用，请稍后重试。');
    if (!result || typeof result.summary !== 'string' || !Array.isArray(result.claims) || !Array.isArray(result.sources)) throw new Error('服务返回的研究结果不完整。未展示不完整的分析，请重试。');
    state.turns.push({ query: payload.query, result });
    state.stage = payload.stage;
    if (payload.mode === 'live') void loadStatus();
    if (state.turns.length > 12) state.turns.shift();
    $('#query-input').value = '';
    renderConversation();
    const report = $('.research-report');
    if (report) report.scrollIntoView({ block: 'start', behavior: 'smooth' });
  } catch (error) {
    renderConversation();
    if (error.name === 'AbortError' && !timedOut) {
      notify('已取消这次分析，没有保存新的判断。');
      if (!state.turns.length) setView('home');
    } else {
      $('#error-message').textContent = timedOut ? '本次请求超过 90 秒。你可以重试，或切换到历史案例回放完整体验。' : error instanceof SyntaxError ? '服务响应格式异常，请检查本地服务或切换案例回放。' : error.message || '网络连接失败，请确认本地服务仍在运行。';
      $('#error-panel').hidden = false;
      $('#error-panel').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  } finally {
    clearTimeout(timeout);
    setBusy(false);
    state.controller = null;
  }
}

function promptSave() {
  const current = latest();
  if (!current) return;
  $('#watch-dialog-title').textContent = current.result.mode === 'preview' ? '保存这次资料预览？' : '保存这次判断？';
  $('#save-description').textContent = current.result.mode === 'preview' ? '保留公开资料和你的研究问题，配置模型后可以继续分析。本次没有 AI 生成的判断。' : '保存当前证据、判断与改变条件，之后可以对比新的研究结果。';
  $('#save-preview').innerHTML = `<strong>${h(current.result.ticker)} · ${h(current.result.title)}</strong><p>${h(current.result.summary)}</p>`;
  $('#watch-dialog').showModal();
}

function confirmSave() {
  const current = latest();
  if (!current) return;
  const watch = makeWatchItem(current.result, current.query, state.horizon, undefined, state.position);
  const next = [watch, ...state.watches.filter((item) => item.id !== watch.id)].slice(0, 12);
  if (writeWatches(next)) {
    state.currentWatch = watch.id;
    renderConversation();
    notify(watch.mode === 'replay' ? '已保存。点击“演示新证据更新”，看看判断如何改变。' : '已保存到当前浏览器，可在“我的关注”中重新研究。');
  }
}

function exportResearch() {
  const current = latest();
  if (!current) return;
  const output = { product: '研见', exportedAt: new Date().toISOString(), query: current.query, horizon: state.horizon, position: state.position, result: current.result, note: '研究辅助材料，不是交易指令；数据范围以来源日期和 limitations 为准。' };
  const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  const ticker = String(current.result.ticker || 'research').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20);
  link.download = `yanjian-${ticker}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('已导出当前研究，包含证据、判断和数据边界。');
}

function revealSource(id, turn) {
  const source = Array.from(document.querySelectorAll('.source-card')).find((card) => card.dataset.sourceId === id && card.dataset.turnId === turn);
  if (!source) return;
  source.open = true;
  source.classList.add('highlight');
  source.scrollIntoView({ behavior: 'smooth', block: 'center' });
  source.querySelector('summary').focus({ preventScroll: true });
  setTimeout(() => source.classList.remove('highlight'), 2200);
}

function updateCurrentWatch() {
  const current = latest();
  if (!current) return;
  const isReplay = current.result.mode === 'replay';
  requestResearch(isReplay ? '演示新的官方证据进入后，哪些判断需要更新？请对比此前判断、现在判断和变化原因。' : current.query, isReplay ? 'update' : 'initial');
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button, [data-source]');
  if (!target) return;
  const { action, prompt, query, horizon, position, watch, watchUpdate, watchDelete, source, turn } = target.dataset;
  if (action === 'cancel') { state.controller?.abort(); return; }
  if (state.pending) return;
  if (prompt) { if (target.dataset.mode === 'live') { state.modeSelected = true; setMode('live'); } $('#query-input').value = prompt; $('#query-input').focus(); return; }
  if (query) {
    if (target.classList.contains('case-banner')) { state.modeSelected = true; setMode('replay', false); state.turns = []; state.stage = 'initial'; state.currentWatch = null; }
    requestResearch(query); return;
  }
  if (horizon) { setHorizon(horizon); return; }
  if (position) { setPosition(position); return; }
  if (watch) { openWatch(watch); return; }
  if (watchUpdate) { openWatch(watchUpdate); updateCurrentWatch(); return; }
  if (watchDelete) { if (writeWatches(state.watches.filter((item) => item.id !== watchDelete))) notify('已移除这条本地关注记录。'); return; }
  if (source) { revealSource(source, turn); return; }
  const actions = {
    new: newResearch,
    home: () => { setView(state.turns.length ? 'research' : 'home'); },
    watchlist: () => { renderWatches(); $('#error-panel').hidden = true; setView('watchlist'); $('#workspace-scroll').scrollTop = 0; },
    watch: promptSave,
    update: updateCurrentWatch,
    export: exportResearch,
    about: () => $('#about-dialog').showModal(),
    retry: () => { if (state.lastRequest) requestResearch(state.lastRequest.query, state.lastRequest.stage, state.lastRequest); },
    menu: () => { const open = $('#sidebar').classList.toggle('open'); target.setAttribute('aria-expanded', String(open)); },
  };
  actions[action]?.();
});

$('#research-form').addEventListener('submit', (event) => { event.preventDefault(); requestResearch($('#query-input').value); });
$('#query-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!state.pending && $('#query-input').value.trim()) $('#research-form').requestSubmit(); }
});
$('#mode-select').addEventListener('change', (event) => { state.modeSelected = true; setMode(event.target.value, true); });
$('#confirm-save').addEventListener('click', confirmSave);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { $('#sidebar').classList.remove('open'); $('[data-action="menu"]').setAttribute('aria-expanded', 'false'); }
});
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (event) => { if (event.target === dialog) { const bounds = dialog.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close(); } });

async function loadStatus() {
  try {
    const response = await fetch('/api/status', { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('unavailable');
    const status = await response.json();
    state.status = status;
    const text = status.modelVerified ? '模型连接已验证' : status.modelConfigured ? '模型已配置 · 未验活' : '公开资料预览可用';
    $('#connection-status').innerHTML = `<span class="status-dot ${status.modelConfigured ? '' : 'neutral'}"></span> ${h(text)}`;
    $('#connection-status').title = `${status.modelConfigured ? '模型服务已配置' : '真实模型问答尚未配置'}；${status.dataLabel || '数据服务状态以实际请求为准'}。案例回放不需要密钥。`;
    $('#research-availability').textContent = status.modelConfigured ? `公开资料检索 + 真实模型分析。${status.dataLabel || '资料可用性以实际请求为准'}，内容时点见来源。` : '当前未配置模型：自由研究可预览公开资料；AI 综合分析需要配置模型。历史案例无需配置。';
    if (!state.modeSelected && !state.pending && !state.turns.length) setMode(defaultResearchMode(status));
    else setMode(state.mode);
  } catch { $('#connection-status').innerHTML = '<span class="status-dot warning"></span> 服务暂未连接'; $('#connection-status').title = '请确认通过项目启动命令打开本地服务，而不是直接双击 HTML 文件。'; $('#research-availability').textContent = '暂时未能连接研究服务，请通过本地启动命令打开页面后重试。'; }
}

renderWatches();
setMode('replay');
loadStatus();
