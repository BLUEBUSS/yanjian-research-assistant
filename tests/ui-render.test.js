import test from 'node:test';
import assert from 'node:assert/strict';
import { renderResearch, renderEvidence, renderMarket } from '../public/ui/render.js';

const result = {
  mode: 'replay', asOf: '2025-02-26', ticker: 'NVDA', title: '财报研究', summary: '好公司不等于确定收益',
  facts: [{ text: '已披露事实', sourceIds: ['s1'] }],
  claims: [{ id: 'c1', title: '需求判断', assessment: '经营状况有改善证据', conditions: ['需求继续转化为收入'], changeTriggers: ['订单转化放缓'], sourceIds: ['s1'] }],
  unknowns: ['未掌握全部客户预算'], sources: [{ id: 's1', title: 'Official evidence', publisher: 'Issuer', url: 'https://example.com', publishedAt: '2025-02-26', kind: 'filing', summary: 'Source summary' }],
  noise: [{ title: '重复报道', action: 'merged', reason: '同一公告转述', sourceIds: ['s1'] }],
  metrics: { input: 8, events: 3, merged: 4, downranked: 1 }, followUps: ['现在能买吗'], limitations: ['案例不是实时分析'],
};

test('analysis visibly separates facts, inferences, unknowns and change conditions', () => {
  const html = renderResearch(result, 1);
  for (const expected of ['披露事实与管理层指引', '分析判断', '成立条件', '改变判断的条件', '仍然未知', '需求继续转化为收入', '订单转化放缓', '非实时']) assert.ok(html.includes(expected), expected);
  assert.ok(!html.includes('已经发生，有据可查'));
});

test('untrusted evidence text is escaped and script URLs cannot become links', () => {
  const html = renderEvidence({ ...result, sources: [{ id: '<bad>', title: '<img onerror="alert(1)">', url: 'javascript:alert(1)', summary: '<script>bad</script>' }] }, 1);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('&lt;img'));
});

test('noise decision explanations and actual metrics are shown', () => {
  const html = renderEvidence(result, 1);
  assert.ok(html.includes('同一公告转述'));
  assert.ok(html.includes('8'));
  assert.ok(html.includes('合并重复'));
});

test('no market chart or synthetic price is created when market is absent', () => {
  assert.equal(renderMarket(null), '');
  assert.equal(renderMarket({ points: [] }), '');
  assert.equal(renderMarket({ points: [{ date: '2025-01-01', close: NaN }] }), '');
});

test('market renderer uses only returned numeric data and declares its source', () => {
  const html = renderMarket({ label: '历史收盘价', points: [{ date: '2025-02-25', close: 120 }, { date: '2025-02-26', close: 124 }], currency: 'USD', asOf: '2025-02-26', source: 'Example source' });
  assert.ok(html.includes('<svg'));
  assert.ok(html.includes('120.00'));
  assert.ok(html.includes('124.00'));
  assert.ok(html.includes('Example source'));
});

test('evidence update shows before, after and its reason', () => {
  const html = renderResearch({ ...result, change: { before: '旧判断', after: '新判断', reason: '新公告推翻原假设', sourceIds: ['s1'] } }, 1);
  for (const expected of ['旧判断', '新判断', '新公告推翻原假设']) assert.ok(html.includes(expected));
});

test('per-claim changes retain accounting-basis explanation', () => {
  const html = renderResearch({ ...result, change: { before: '旧判断', after: '新判断', reason: '新公告', claimChanges: [{ id: 'margin', title: '毛利率修复', before: '待验证', after: '部分支持', explanation: '报告 non-GAAP +11.7pp；剔除 H20 +1.0pp' }] } }, 1);
  assert.ok(html.includes('逐项查看判断变化'));
  assert.ok(html.includes('报告 non-GAAP +11.7pp；剔除 H20 +1.0pp'));
});

test('live facts label does not overstate verification or occurrence of guidance', () => {
  const html = renderResearch({ ...result, mode: 'live' }, 1);
  assert.ok(html.includes('来源中的事实与指引'));
  assert.ok(!html.includes('已核实的事实'));
});

test('research takeaway and concrete next checks appear only when returned', () => {
  const html = renderResearch({ ...result, takeaway: '经营增长不直接等于买入理由 <script>', nextChecks: ['核对下季数据中心收入', '检查毛利率口径'] }, 0);
  for (const expected of ['本次研究收获', '经营增长不直接等于买入理由 &lt;script&gt;', '下一步核对什么', '核对下季数据中心收入', '检查毛利率口径']) assert.ok(html.includes(expected), expected);
  assert.ok(html.indexOf('本次研究收获') < html.indexOf('分析判断'));
  assert.ok(!renderResearch({ ...result, mode: 'live' }, 0).includes('本次研究收获'));
});

test('source preview is visibly identified without historical replay or AI generation claims', () => {
  const html = renderResearch({ ...result, mode: 'preview', ticker: 'MSFT' }, 0);
  assert.ok(html.includes('公开资料预览'));
  assert.ok(html.includes('未调用模型'));
  assert.ok(!html.includes('历史案例回放'));
  assert.ok(renderEvidence({ ...result, mode: 'preview' }, 0).includes('保留资讯'));
});

test('unconfigured preview explains missing AI analysis and saves sources without inventing a judgment', () => {
  const html = renderResearch({ ...result, mode: 'preview', claims: [] }, 0);
  assert.ok(html.includes('当前未配置模型，尚未生成 AI 分析判断'));
  assert.ok(html.includes('保存资料并关注'));
  assert.ok(!html.includes('证据不足，暂不形成判断'));
});
