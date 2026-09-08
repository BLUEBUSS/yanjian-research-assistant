import test from 'node:test';
import assert from 'node:assert/strict';
import { get as httpGet } from 'node:http';
import { createResearchServer } from '../server/index.js';
import { getConfig, publicStatus, parseEnvText, resolveConfigValue } from '../server/config.js';
import { validateModelResult } from '../server/model.js';
import { normalizeBars, assessDataQuality } from '../public/core/index.js';

test('config metadata cannot expose credentials or raw private endpoint',()=>{
  const config=getConfig({MODEL_API_KEY:'SECRET',MODEL_BASE_URL:'https://provider.example/v1',MODEL_NAME:'demo'});
  const text=JSON.stringify(publicStatus(config));
  assert.ok(!text.includes('SECRET')); assert.ok(!text.includes('provider.example'));
  assert.equal(publicStatus(config).modelConfigured,true); assert.equal(publicStatus(config).modelVerified,false);
});
test('partial configs are not labelled ready',()=>{
  assert.equal(publicStatus(getConfig({MODEL_API_KEY:'SECRET'})).modelConfigured,false);
});
test('dotenv export values resolve only named placeholders without shell evaluation',()=>{
  const env=parseEnvText('export TEST_KEY="example-value"\nexport OTHER=\'literal\'\n# ignored');
  assert.equal(resolveConfigValue('${TEST_KEY}',env),'example-value');
  assert.equal(resolveConfigValue('${MISSING}',env),'');
  assert.equal(env.OTHER,'literal');
  assert.equal(resolveConfigValue('literal-value',env),'literal-value');
});
test('missing and invalid price records are rejected rather than converted to zero',()=>{
  assert.deepEqual(normalizeBars([{date:'2025-01-01',close:null},{date:'2025-01-02',close:'12.5'}]),[{date:'2025-01-02',close:12.5}]);
});
test('attribution quality fails closed when evidence is missing',()=>{
  assert.equal(assessDataQuality({status:'complete',records:[{}],isAttributed:()=>false,failOnMissingAttribution:true}).grade,'failed');
});
test('model output must use known source ids and conditional claims',()=>{
  const valid={title:'公司分析',summary:'这是判断',facts:[{text:'事实',sourceIds:['s1']}],claims:[{id:'c1',title:'推断',assessment:'有条件成立',conditions:['条件'],changeTriggers:['反证'],sourceIds:['s1']}],unknowns:['未知']};
  assert.doesNotThrow(()=>validateModelResult(valid,[{id:'s1'}]));
  assert.throws(()=>validateModelResult({...valid,facts:[{text:'事实',sourceIds:['fake']}]},[{id:'s1'}]));
  assert.throws(()=>validateModelResult({...valid,claims:[{...valid.claims[0],conditions:[]}]},[{id:'s1'}]));
});
test('summary cannot bypass trading and assurance boundaries',()=>{
  assert.throws(()=>validateModelResult({title:'建议',summary:'立即买入NVDA，保证上涨。',facts:[],claims:[],unknowns:[]},[]));
  assert.throws(()=>validateModelResult({title:'结论',summary:'增长稳健前景大好',facts:[],claims:[],unknowns:[]},[]));
  assert.doesNotThrow(()=>validateModelResult({title:'证据不足',summary:'缺少价格证据，无法保证上涨。',facts:[],claims:[],unknowns:[]},[]));
});
test('HTTP boundary refuses secrets, traversal, foreign origins and unknown routes',async()=>{
  const server=createResearchServer({config:getConfig({}),publicResearchFetcher:async()=>({ticker:'NVDA',sources:[],facts:[],limitations:[],metrics:{},noise:[]})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    const status=await (await fetch(base+'/api/status')).json(); assert.equal(status.modelConfigured,false);
    // Native fetch normalizes Host; raw HTTP is needed to test a hostile Host header.
    const rebinding=await new Promise((resolve,reject)=>httpGet(base+'/api/status',{headers:{Host:'evil.example'}},response=>{response.resume();resolve(response.statusCode);}).on('error',reject));
    assert.equal(rebinding,403);
    for(const path of ['/.env','/server/config.js','/package.json','/api/../.env','/%2e%2e%5c.env']) {
      assert.ok([400,403,404].includes((await fetch(base+path)).status));
    }
    const bad=await fetch(base+'/api/research',{method:'POST',headers:{'content-type':'application/json','origin':'https://evil.example'},body:JSON.stringify({query:'NVDA'})});
    assert.equal(bad.status,403);
    const invalid=await fetch(base+'/api/research',{method:'POST',headers:{'content-type':'application/json'},body:'{"query":""}'});
    assert.equal(invalid.status,400);
    const live=await fetch(base+'/api/research',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:'NVDA',mode:'live'})});
    assert.equal(live.status,200); assert.equal((await live.json()).mode,'preview');
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
