import test from 'node:test';
import assert from 'node:assert/strict';

const discovery = await import('../server/discovery.js').catch(() => ({}));
const http = await import('../server/research-http.js').catch(() => ({}));
test('personal-background follow-ups keep an already confirmed instrument',()=>{
  assert.equal(discovery.resolveResearchTicker('我已经持有，关注未来半年','MRVL'),'MRVL');
  assert.equal(discovery.resolveResearchTicker('如果我拿半年呢？','AMD'),'AMD');
  assert.equal(discovery.resolveResearchTicker('这些证据可靠吗？','MSFT'),'MSFT');
  for(const query of ['我关注未来半年','什么证据会改变判断？','帮我解释毛利率']) assert.equal(discovery.resolveResearchTicker(query,'MRVL'),'MRVL');
  assert.equal(discovery.resolveResearchTicker('拼多多股价怎么样','MRVL'),'');
});
const json = value => new Response(JSON.stringify(value), {status:200,headers:{'content-type':'application/json'}});
const chart = (ticker='MRVL', type='EQUITY') => ({chart:{result:[{meta:{symbol:ticker,instrumentType:type,currency:'USD',longName:'Marvell Technology, Inc.',regularMarketTime:1788552000},timestamp:[1788442200,1788528600],indicators:{quote:[{close:[208.83,223.55]}]}}],error:null}});
const issuerUrl = 'https://investor.marvell.com/news-events/press-releases/detail/1/financial-results';
const article = '<html><head><title>Marvell quarterly results</title><meta property="article:published_time" content="2026-08-27T16:00:00Z"></head><body><article><h1>Marvell quarterly results</h1><p>Marvell Technology reported net revenue of $2.4 billion for the second quarter, compared with $1.8 billion in the prior year period.</p><p>Management expects third quarter revenue to be approximately $2.7 billion, subject to demand and supply risks.</p></article></body></html>';
function fixtureFetch(url) {
  const parsed = new URL(url);
  if (parsed.pathname.includes('/chart/')) return json(chart(parsed.pathname.split('/').at(-1)));
  if (parsed.pathname.includes('/search')) return json({quotes:[{symbol:'MRVL',quoteType:'EQUITY',shortname:'Marvell Technology, Inc.'}],news:[]});
  if (url === issuerUrl) return new Response(article);
  if (parsed.hostname === 'investor.marvell.com') return new Response(`<html><body><a href="${issuerUrl}">Marvell Reports Second Quarter Financial Results</a></body></html>`);
  return new Response('',{status:404});
}

test('generic public research is implemented', () => {
  assert.equal(typeof discovery.retrievePublicResearch,'function');
  assert.equal(typeof http.researchRequestText,'function');
});
test('MRVL retrieves issuer body evidence and correctly typed cash equity market', async () => {
  const result = await discovery.retrievePublicResearch('分析MRVL',{fetchImpl:fixtureFetch});
  assert.equal(result.ticker,'MRVL');
  assert.equal(result.market.isCashEquity,true);
  assert.equal(result.market.currency,'USD');
  assert.equal(result.market.points.at(-1).close,223.55);
  assert.ok(result.sources.some(source=>source.url===issuerUrl && /2\.4 billion/.test(source.summary)));
  assert.ok(result.sources.some(source=>source.kind==='filing' && /正文|片段/.test(source.summary)));
  assert.ok(result.facts.every(fact=>fact.sourceIds.every(id=>result.sources.some(source=>source.id===id))));
});
test('arbitrary explicit US symbols are not mapped to NVDA', async () => {
  const result = await discovery.retrievePublicResearch('分析PLTR',{fetchImpl:fixtureFetch});
  assert.equal(result.ticker,'PLTR');
  assert.equal(result.market.points.length,2);
  assert.ok(!result.sources.some(source=>source.url.includes('marvell')));
});
test('unknown Chinese name asks for ticker and does not inherit a misleading hint', async () => {
  const result=await discovery.retrievePublicResearch('分析一家叫不存在的公司',{tickerHint:'NVDA',fetchImpl:fixtureFetch});
  assert.equal(result.market,null);
  assert.equal(result.facts.length,0);
  assert.notEqual(result.ticker,'NVDA');
  assert.match(result.limitations.join(' '),/代码|识别/);
});
test('headlines without fetched body remain discovery metadata and not verified facts', async () => {
  const fetchImpl=url=>new URL(url).pathname.includes('/chart/') ? json(chart('AMD')) :
    new URL(url).pathname.includes('/search') ? json({quotes:[],news:[{uuid:'n1',title:'AMD revenue doubled',link:'https://finance.yahoo.com/news/amd.html',publisher:'Wire',providerPublishTime:1788552000,relatedTickers:['AMD']}]}) : new Response('',{status:403});
  const result=await discovery.retrievePublicResearch('AMD',{fetchImpl});
  const news=result.sources.find(source=>source.title==='AMD revenue doubled');
  assert.equal(news.kind,'discovery');
  assert.match(news.summary,/未.*正文|标题/);
  assert.ok(!result.facts.some(fact=>/revenue doubled/.test(fact.text)));
});
test('invalid derivatives and another ticker market response are rejected', async () => {
  for (const value of [chart('MRVL','FUTURE'),chart('NVDA')]) {
    const result=await discovery.retrievePublicResearch('MRVL',{fetchImpl:url=>url.includes('/chart/')?json(value):new Response('',{status:404})});
    assert.equal(result.market,null);
  }
});
test('private hosts, credentials, arbitrary origins and redirects are blocked before fetch', async () => {
  let called=0;
  for(const url of ['http://query2.finance.yahoo.com/x','https://127.0.0.1/x','https://localhost/x','https://query2.finance.yahoo.com.evil.test/x','https://user:pass@query2.finance.yahoo.com/x','https://evil.test/x']) {
    await assert.rejects(()=>http.researchRequestText(url,{fetchImpl:()=>{called++;return new Response('bad');}}));
  }
  assert.equal(called,0);
  await assert.rejects(()=>http.researchRequestText('https://investor.marvell.com/',{fetchImpl:()=>new Response('',{status:302,headers:{location:'https://127.0.0.1/'}})}));
});
test('oversized body and external cancellation fail closed', async () => {
  await assert.rejects(()=>http.researchRequestText('https://investor.marvell.com/',{fetchImpl:()=>new Response('x'.repeat(2*1024*1024+1))}));
  const controller=new AbortController();
  const pending=discovery.retrievePublicResearch('MRVL',{signal:controller.signal,fetchImpl:()=>new Promise(()=>{})});
  controller.abort();
  await assert.rejects(()=>pending);
});
test('Microsoft earnings webcast links resolve to issuer financial body', async () => {
  const release='https://www.microsoft.com/en-us/Investor/earnings/FY-2026-Q4/press-release-webcast';
  const result=await discovery.retrievePublicResearch('微软',{fetchImpl:url=>url===release ? new Response(article.replaceAll('Marvell','Microsoft')) :
    url.includes('microsoft.com')?new Response(`<a href="${release}">Earnings Release FY2026 Q4</a>`):new Response('',{status:404})});
  assert.ok(result.sources.some(source=>source.kind==='filing' && source.url===release));
});
test('official Atom feeds provide actual article links with dates', async () => {
  const release='https://www.apple.com/newsroom/2026/07/apple-reports-third-quarter-results/';
  const result=await discovery.retrievePublicResearch('苹果',{fetchImpl:url=>url===release ? new Response(article.replaceAll('Marvell','Apple')) :
    url.endsWith('rss-feed.rss')?new Response(`<feed><entry><title>Apple reports third quarter results</title><link href="${release}"/><updated>2026-07-30T12:00:00Z</updated></entry></feed>`):
    url.includes('apple.com')?new Response('<link rel="alternate" type="application/rss+xml" href="https://www.apple.com/newsroom/rss-feed.rss">'):new Response('',{status:404})});
  assert.ok(result.sources.some(source=>source.kind==='filing' && source.url===release));
});
test('issuer crawl never upgrades third party articles into official filings',async()=>{
  const result=await discovery.retrievePublicResearch('MRVL',{fetchImpl:url=>url.includes('marvell.com')?new Response('<a href="https://finance.yahoo.com/news/results.html">Marvell Reports Financial Results</a>'):
    url.includes('/news/')?new Response(article):new Response('',{status:404})});
  assert.ok(!result.sources.some(source=>source.kind==='filing'));
});
test('article copy in div elements is preserved before legal boilerplate',async()=>{
  const body='<html><title>Marvell Reports Financial Results</title><div class="pagebody-copy">SANTA CLARA — August 27, 2026 — Marvell reported quarterly revenue of $2.739 billion, up 37% year over year.</div><p>This press release contains forward-looking statements, risks and uncertainties, and fiscal quarter financial results may differ materially.</p></html>';
  const result=await discovery.retrievePublicResearch('MRVL',{fetchImpl:url=>url===issuerUrl?new Response(body):fixtureFetch(url)});
  const source=result.sources.find(s=>s.url===issuerUrl);
  assert.match(source.summary,/2\.739 billion/);
  assert.equal(source.publishedAt,'2026-08-27');
});
test('same fetched issuer body is not counted twice through different links',async()=>{
  const result=await discovery.retrievePublicResearch('MRVL',{fetchImpl:url=>url.includes('/detail/')?new Response(article):
    url.includes('marvell.com')?new Response(`<a href="${issuerUrl}">Financial Results</a><a href="${issuerUrl}-duplicate">Financial Results</a>`):new Response('',{status:404})});
  assert.equal(result.sources.filter(s=>s.kind==='filing').length,1);
});
test('company-specific reports are fetched before broad related-ticker headlines',async()=>{
  const fetched=[];
  const result=await discovery.retrievePublicResearch('AMD',{fetchImpl:url=>{
    if(url.includes('/search')) return json({quotes:[],news:[
      {title:'Nvidia AI sector roundup',link:'https://finance.yahoo.com/news/broad-1',relatedTickers:['NVDA','AMD']},
      {title:'Microsoft semiconductor suppliers',link:'https://finance.yahoo.com/news/broad-2',relatedTickers:['MSFT','AMD']},
      {title:'AMD reports growth',link:'https://finance.yahoo.com/news/amd-results',relatedTickers:['AMD']},
    ]});
    if(url.includes('/news/')) {fetched.push(url);return new Response(article.replaceAll('Marvell','AMD'));}
    return new Response('',{status:404});
  }});
  assert.ok(fetched.includes('https://finance.yahoo.com/news/amd-results'));
  assert.equal(result.sources.find(s=>s.title==='AMD reports growth')?.kind,'news');
});
test('financial period abbreviations do not become extra ticker identities',()=>{
  assert.equal(discovery.resolveResearchTicker('MRVL FY2027 Q2 财报和 GAAP EPS'),'MRVL');
  assert.equal(discovery.resolveResearchTicker('分析crwd'),'CRWD');
  assert.equal(discovery.resolveResearchTicker('比较AMD和MRVL'),'');
  assert.equal(discovery.resolveResearchTicker('MRVL 的收入和 MRVL 的估值'),'MRVL');
  assert.equal(discovery.resolveResearchTicker('分析apple'),'AAPL');
});
