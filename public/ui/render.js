import { escapeHtml as h, safeHref, formatDate, modeLabel } from './state.js';

const list = (items) => Array.isArray(items) ? items : [];
const textList = (items) => `<ul>${list(items).map((text) => `<li>${h(text)}</li>`).join('')}</ul>`;
const citations = (sourceIds, turn, sources) => list(sourceIds).map((id) => { const index = list(sources).findIndex((source) => source.id === id); return `<button type="button" class="citation" data-source="${h(id)}" data-turn="${turn}" aria-label="查看证据 ${h(id)}">${index >= 0 ? `S${index + 1}` : h(id)}</button>`; }).join('');

function renderClaimChanges(result, turn) {
  const changes = list(result.change?.claimChanges);
  if (!changes.length) return '';
  const labels = { strengthened: '支持增强', strengthened_with_conditions: '有条件增强', remains_unconfirmed: '仍未确认', weakened: '支持减弱' };
  return `<details class="claim-changes"><summary>逐项查看判断变化 <span aria-hidden="true">＋</span></summary>${changes.map((item) => `<div class="claim-change-item"><div><strong>${h(list(result.claims).find((claim) => claim.id === item.claimId)?.title || item.title || '判断变化')}</strong>${item.change ? `<span>${h(labels[item.change] || item.change)}</span>` : ''}</div><p>${h(item.explanation)} ${citations(item.sourceIds, turn, result.sources)}</p>${item.calculation ? `<div class="calculation-note"><span>报告口径：<code>${h(item.calculation.reportedPercentagePoints)}</code> 个百分点</span><span>剔除 H20 影响：<code>${h(item.calculation.adjustedPercentagePoints)}</code> 个百分点</span><small>历史口径的确定性计算，不是预测。</small></div>` : ''}</div>`).join('')}</details>`;
}

export function renderResearch(result, turn) {
  const change = result.change;
  const cite = (ids) => citations(ids, turn, result.sources);
  return `<article class="research-report" aria-label="${h(result.title)}">
    <div class="report-byline"><span class="brand-seal small" aria-hidden="true">研</span><span>研见研究</span><span class="mode-badge ${result.mode === 'live' ? 'live' : ''}">${h(modeLabel(result.mode))}</span></div>
    ${list(result.limitations)[0] ? `<p class="evidence-scope">${h(result.limitations[0])}</p>` : ''}
    <div class="report-heading"><div><div class="eyebrow">${h(result.ticker || 'RESEARCH')} <span class="eyebrow-divider">/</span> 证据截至 ${h(formatDate(result.asOf))}</div><h2>${h(result.title || '研究结果')}</h2></div><button class="icon-button" data-action="export" aria-label="导出这份研究" title="导出研究 JSON">↗</button></div>
    <p class="report-summary">${h(result.summary)}</p>
    ${typeof result.takeaway === 'string' && result.takeaway.trim() ? `<section class="research-takeaway" aria-label="本次研究收获"><div class="section-kicker"><span aria-hidden="true">↗</span> 本次研究收获</div><p>${h(result.takeaway)}</p>${list(result.nextChecks).length ? `<div class="takeaway-next"><h3>下一步核对什么</h3>${textList(result.nextChecks)}</div>` : ''}</section>` : ''}
    ${change ? `<section class="change-panel"><div class="section-kicker"><span class="status-dot"></span> 判断更新 · 新证据进入</div><div class="change-grid"><div><span class="micro-label">此前判断</span><p>${h(change.before)}</p></div><div><span class="micro-label">现在判断</span><p>${h(change.after)}</p></div></div><p class="change-reason"><strong>为什么改变：</strong>${h(change.reason)} ${cite(change.sourceIds)}</p>${renderClaimChanges(result, turn)}</section>` : ''}
    ${renderMarket(result.market)}
    <section class="report-section"><div class="section-title"><span class="section-index">01</span><h3>${result.mode !== 'replay' ? '来源中的事实与指引' : '披露事实与管理层指引'}</h3><span class="section-note">指引是预期，不是已实现结果</span></div><div class="fact-list">${list(result.facts).map((fact) => `<div class="fact-row"><span class="fact-check" aria-hidden="true">✓</span><p>${h(fact.text)} ${cite(fact.sourceIds)}</p></div>`).join('') || '<p class="muted">尚无足够证据支持事实陈述。</p>'}</div></section>
    <section class="report-section"><div class="section-title"><span class="section-index">02</span><h3>分析判断</h3><span class="section-note">推断，不是确定的未来</span></div><div class="claim-list">${list(result.claims).map((claim, index) => `<article class="claim-card"><div class="claim-number">${String(index + 1).padStart(2, '0')}</div><div class="claim-content"><h4>${h(claim.title)}</h4><p class="claim-assessment">${h(claim.assessment)} ${cite(claim.sourceIds)}</p><div class="condition-grid"><div class="condition-block"><h5><span aria-hidden="true">↳</span> 成立条件</h5>${textList(claim.conditions)}</div><div class="condition-block trigger-block"><h5><span aria-hidden="true">↻</span> 改变判断的条件</h5>${textList(claim.changeTriggers)}</div></div></div></article>`).join('') || (result.mode === 'preview' ? '<p class="muted">当前未配置模型，尚未生成 AI 分析判断。你可以先查看来源，或配置模型后继续研究。</p>' : '<p class="muted">证据不足，暂不形成判断。</p>')}</div></section>
    <section class="unknown-section"><div class="section-title"><span class="section-index">03</span><h3>仍然未知</h3></div>${textList(result.unknowns)}</section>
    ${list(result.limitations).length ? `<details class="limitations"><summary>数据边界与使用说明 <span aria-hidden="true">＋</span></summary>${textList(result.limitations)}</details>` : ''}
    <div class="report-actions"><button class="button button-primary" data-action="watch"><span aria-hidden="true">＋</span> ${result.mode === 'preview' ? '保存资料并关注' : '保存判断并关注变化'}</button><button class="button button-subtle" data-action="export">导出研究 <span aria-hidden="true">↗</span></button></div>
    ${list(result.followUps).length ? `<div class="followup-section"><span class="micro-label">继续把问题问清楚</span><div class="followups">${list(result.followUps).map((query) => `<button class="followup" data-query="${h(query)}">${h(query)} <span aria-hidden="true">↗</span></button>`).join('')}</div></div>` : ''}
  </article>`;
}

export function renderEvidence(result, turn) {
  const metrics = result.metrics || {};
  const actions = { merged: '合并重复', merge: '合并重复', downranked: '降低权重', downrank: '降低权重', excluded: '不作为依据', exclude: '不作为依据', retained: '保留证据', keep: '保留证据', kept: '保留证据' };
  const count = (value) => Number.isFinite(value) && value >= 0 ? value : '—';
  return `<aside class="evidence-panel" aria-label="证据与降噪"><div class="evidence-heading"><div><span class="eyebrow">EVIDENCE DESK</span><h3>让判断有出处</h3></div><span class="evidence-count">${list(result.sources).length}</span></div>
    <div class="filter-summary"><div><strong>${count(metrics.input)}</strong><span>输入材料</span></div><span class="filter-arrow" aria-hidden="true">→</span><div><strong>${count(metrics.events)}</strong><span>${result.mode !== 'replay' ? '保留资讯' : '保留事件'}</span></div><p>${result.mode !== 'replay' ? '资讯条数不代表独立证据数量；仅展示本次返回的材料。' : '案例事件归并 · 预先标注，非算法测评。'}</p></div>
    <div class="source-list">${list(result.sources).map((source, index) => { const url = safeHref(source.url); return `<details class="source-card" id="source-${turn}-${index}" data-source-id="${h(source.id)}" data-turn-id="${turn}"><summary><span class="source-index">S${index + 1}</span><span><span class="source-kind">${h(source.publisher || '来源未提供')}</span><strong>${h(source.title)}</strong><span class="source-date">${h(formatDate(source.publishedAt))}</span></span><span class="source-toggle" aria-hidden="true">＋</span></summary><div class="source-detail"><p>${h(source.summary || '打开原始材料核对完整上下文。')}</p>${url ? `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">查看原始来源 <span aria-hidden="true">↗</span></a>` : '<span class="muted">来源链接暂不可用</span>'}</div></details>`; }).join('')}</div>
    <details class="noise-log" open><summary><span>降噪记录</span><span class="noise-count">${list(result.noise).length} 条处理</span></summary><p class="noise-intro">过滤重复和低相关信息，不过滤重要反对意见。</p>${list(result.noise).map((item) => `<div class="noise-item"><span class="noise-tag">${h(actions[item.action] || item.action || '已处理')}</span><h4>${h(item.title)}</h4><p>${h(item.reason)}</p></div>`).join('') || '<p class="muted">本次没有额外降噪记录。</p>'}</details>
    <div class="evidence-footer"><span class="tiny-cross" aria-hidden="true">✳</span><p>事实有来源，推断有条件。<br>保留那些可能让我们改观的证据。</p></div></aside>`;
}

export function renderMarket(market) {
  const points = list(market?.points).filter((point) => Number.isFinite(point.close) && point.close >= 0 && typeof point.date === 'string');
  if (points.length < 2) return '';
  const values = points.map((point) => point.close);
  const low = Math.min(...values), high = Math.max(...values), spread = high - low || 1;
  const line = values.map((value, index) => `${12 + index * 676 / (values.length - 1)},${122 - (value - low) / spread * 94}`).join(' ');
  return `<section class="market-card" aria-label="${h(market.label || '历史价格')}"><div class="market-heading"><div><span class="micro-label">${h(market.label || '历史价格')}</span><strong>${values.at(-1).toFixed(2)} <span>${h(market.currency || '')}</span></strong></div><span class="market-note">价格变化不等于原因验证</span></div><svg viewBox="0 0 700 148" role="img" aria-label="${h(market.label || '历史价格')}，区间 ${low.toFixed(2)} 至 ${high.toFixed(2)}"><line x1="12" y1="122" x2="688" y2="122" stroke="currentColor" opacity="0.1"/><line x1="12" y1="75" x2="688" y2="75" stroke="currentColor" opacity="0.1" stroke-dasharray="3 5"/><polyline points="${line}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg><div class="market-axis"><span>${h(points[0].date)} · ${low.toFixed(2)}–${high.toFixed(2)}</span><span>${h(points.at(-1).date)}</span></div><p class="market-source">${h(typeof market.source === 'string' ? market.source : market.source?.name || '数据来源未提供')} · 截至 ${h(formatDate(market.asOf))}</p></section>`;
}
