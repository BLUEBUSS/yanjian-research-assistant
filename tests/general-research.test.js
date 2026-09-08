import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchServer} from '../server/index.js';
import {getConfig} from '../server/config.js';

export const publicFixture=(ticker='MRVL')=>({ticker,company:`Test ${ticker}`,sources:[{id:`public-${ticker}`,title:`${ticker} public company material`,url:'https://www.example.com/report',publisher:'Test issuer',publishedAt:'2026-09-04',kind:'filing',summary:`Test evidence for ${ticker} only.`}],facts:[{text:`${ticker} 的测试来源陈述`,sourceIds:[`public-${ticker}`]}],market:null,limitations:['Test fixture, not market data.'],metrics:{input:1,events:1,merged:0,downranked:0},noise:[]});
async function withServer(options,fn){const server=createResearchServer(options);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{await fn(`http://127.0.0.1:${server.address().port}`);}finally{await new Promise(resolve=>server.close(resolve));}}
const post=(base,query,extra={})=>fetch(base+'/api/research',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query,mode:'live',...extra})});
test('no-key public preview researches a non-case stock without pretending a model call',async()=>{
  await withServer({config:getConfig({}),publicResearchFetcher:async()=>publicFixture()},async base=>{
    const r=await post(base,'研究MRVL');assert.equal(r.status,200);const d=await r.json();
    assert.equal(d.ticker,'MRVL');assert.equal(d.mode,'preview');assert.equal(d.claims.length,0);assert.equal(d.facts.length,1);assert.match(d.limitations[0],/未调用模型/);
  });
});
test('live model receives the requested stock evidence instead of NVDA case facts',async()=>{
  let sent;const config=getConfig({MODEL_BASE_URL:'https://model.example/v1',MODEL_API_KEY:'test-placeholder',MODEL_NAME:'test'});
  const answer={title:'MRVL研究',summary:'当前MRVL资料有限，先验证披露。',facts:[{text:'来源陈述',sourceIds:['public-MRVL']}],claims:[],unknowns:['待核实']};
  const fake=async(_url,init)=>{sent=JSON.parse(JSON.parse(init.body).messages.at(-1).content);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)}}]}));};
  await withServer({config,publicResearchFetcher:async()=>publicFixture(),fetchImpl:fake},async base=>{
    const r=await post(base,'分析MRVL');assert.equal(r.status,200);const d=await r.json();assert.equal(d.mode,'live');assert.equal(sent.evidence.ticker,'MRVL');
    assert.ok(!JSON.stringify(sent.evidence).includes('nvda-fy'));
  });
});
test('removed derivative API is no longer routed',async()=>{
  await withServer({config:getConfig({})},async base=>{assert.equal((await fetch(base+'/api/market?symbol=NVDA')).status,404);assert.equal((await fetch(base+'/ui/market.js')).status,404);});
});
test('failed public research never becomes an invented company report',async()=>{
  await withServer({config:getConfig({}),publicResearchFetcher:async()=>({ticker:'MRVL',sources:[],facts:[],limitations:['Unavailable'],metrics:{},noise:[]})},async base=>{
    const r=await post(base,'MRVL');const d=await r.json();assert.equal(r.status,200);assert.equal(d.mode,'preview');assert.equal(d.facts.length,0);assert.equal(d.claims.length,0);assert.match(d.summary,/未取得|没有取得/);
  });
});
