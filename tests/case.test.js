import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { researchReplay } from '../public/core/index.js';
const data=JSON.parse(readFileSync(new URL('../public/data/nvda-case.json',import.meta.url),'utf8'));
test('case conditions point to observable changes rather than generic methodology',()=>{
  assert.ok(data.claims.initial.find(c=>c.id==='demand').changeTriggers.some(t=>t.includes('环比下降')));
  assert.ok(data.claims.initial.find(c=>c.id==='margin').conditions.some(t=>t.includes('71.3')));
});

test('real case preserves known date and identity boundaries',()=>{
  for(const stage of ['initial','update']) {
    const r=researchReplay({query:'分析NVDA',stage},data);
    const ids=new Set(r.sources.map(s=>s.id));
    for(const item of [...r.facts,...r.claims]) assert.ok(item.sourceIds.every(id=>ids.has(id)));
    assert.ok(r.sources.every(s=>s.publishedAt<=r.asOf));
    assert.equal(r.market,null);
  }
});
test('initial result contains no future-source evidence or source count leak',()=>{
  const r=researchReplay({query:'NVDA的风险',stage:'initial'},data);
  assert.equal(r.sources.length,2);
  assert.ok(!JSON.stringify(r).includes('nvda-fy26-q2'));
  assert.ok(!r.unknowns.some(x=>x.includes('三份公司公告')));
});
test('financial numeric units and geography are preserved',()=>{
  const margin=data.facts.update.find(f=>f.id==='fy26q2-margin');
  assert.equal(margin.metrics.find(m=>m.name==='gross_margin_non_gaap').value,72.7);
  assert.equal(margin.metrics.find(m=>m.name==='gross_margin_non_gaap_ex_h20').value,72.3);
  assert.match(data.facts.update.find(f=>f.id==='fy26q2-h20-geography').text,/中国客户/);
});
test('growth slowing is not mislabeled falling sales',()=>{
  assert.match(data.claims.update.find(c=>c.id==='demand').assessment,/增长延续/);
  assert.match(data.claims.update.find(c=>c.id==='demand').assessment,/增速放缓/);
});
test('fixture noise metrics computed from event identity preserve dissent',()=>{
  const initial=researchReplay({query:'核实NVDA消息'},data);
  assert.deepEqual(initial.metrics,{input:5,events:3,merged:1,downranked:1});
  assert.ok(initial.noise.some(n=>n.title.includes('H20')&&n.action==='retained'));
  assert.ok(initial.noise.filter(n=>n.synthetic).every(n=>n.title.includes('模拟')));
});
