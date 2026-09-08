import test from 'node:test';
import assert from 'node:assert/strict';
import { generateResearch } from '../server/model.js';
const answer={title:'历史判断',summary:'支持有限',facts:[{text:'事实',sourceIds:['s1']}],claims:[{id:'c1',title:'增长',assessment:'待验证',conditions:['收入兑现'],changeTriggers:['需求放缓'],sourceIds:['s1']}],unknowns:['缺少价格'],followUps:['看什么风险？']};
const config={baseUrl:'https://model.example/v1',apiKey:'test-only-placeholder',model:'test-model'};
test('real adapter sends previous user context, not invented memory',async()=>{
  let sent;
  const fake=async(url,init)=>{sent=JSON.parse(init.body);assert.equal(url.pathname,'/v1/chat/completions');return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)}}]}));};
  const result=await generateResearch({query:'如果关注半年呢',horizon:'half-year',history:[{role:'user',content:'我关注NVDA'}]},{sources:[{id:'s1'}]},config,fake);
  assert.equal(result.title,answer.title);
  assert.ok(sent.messages.some(m=>m.content==='我关注NVDA'));
  assert.ok(sent.messages.at(-1).content.includes('half-year'));
});
test('upstream errors are translated to safe status codes',async()=>{
  await assert.rejects(generateResearch({query:'NVDA',history:[]},{sources:[]},config,async()=>new Response('secret raw body',{status:401})),/^Error: MODEL_HTTP_401$/);
});
test('unknown citations are not silently dropped to create a passing response',async()=>{
  const fake=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({...answer,facts:[{text:'幻觉',sourceIds:['unknown']}]})}}]}));
  await assert.rejects(generateResearch({query:'NVDA',history:[]},{sources:[{id:'s1'}]},config,fake),/MODEL_CITATION_INVALID/);
});
