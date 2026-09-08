import test from 'node:test';
import assert from 'node:assert/strict';
import { retrieveMarket } from '../server/providers.js';
import { normalizeBars } from '../public/core/index.js';
const config={eodhdToken:'test-only-placeholder'};
test('non-US suffix cannot be fetched then labeled USD',async()=>{
  let count=0;
  const result=await retrieveMarket('HSBA.LSE',config,async()=>{count++;return new Response('[]');});
  assert.equal(count,0);assert.equal(result.market,null);
});
test('invalid numeric containers and malformed dates are not usable prices',()=>{
  const result=normalizeBars([{date:'2025-01-01',close:[123]},{date:'2025-02-30',close:2},{date:'2025-01-01',close:{}},{date:'2025-01-02',close:'123.45'}]);
  assert.deepEqual(result,[{date:'2025-01-02',close:123.45}]);
});
test('malformed news entry does not discard valid price retrieval',async()=>{
  const fake=async url=>new Response(JSON.stringify(url.pathname.includes('/eod/')?[{date:'2025-01-01',close:123}]:[null,{title:'新闻',link:'https://example.com/news',date:'2025-01-01',content:'来源摘要'}]));
  const result=await retrieveMarket('NVDA',config,fake);
  assert.ok(result.market);assert.equal(result.metrics.downranked,1);
});
test('news link duplicates do not count as independent events',async()=>{
  const news={title:'同一新闻',link:'https://example.com/news',date:'2025-01-01',content:'摘要'};
  const fake=async url=>new Response(JSON.stringify(url.pathname.includes('/eod/')?[]:[news,news]));
  const result=await retrieveMarket('NVDA',config,fake);
  assert.equal(result.metrics.merged,1);assert.equal(result.metrics.events,1);
});
