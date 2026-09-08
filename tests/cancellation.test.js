import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createResearchServer } from '../server/index.js';
import { getConfig } from '../server/config.js';
const caseData=JSON.parse(readFileSync(new URL('../public/data/nvda-case.json',import.meta.url),'utf8'));
test('client cancellation aborts upstream and releases slots for the replay',async()=>{
  const signals=[];let onStarted;
  const fake=async(_url,init)=>{
    signals.push(init.signal);onStarted?.();
    return new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
  };
  const config=getConfig({MODEL_BASE_URL:'https://model.example/v1',MODEL_API_KEY:'test-placeholder',MODEL_NAME:'test'});
  const server=createResearchServer({config,caseData,fetchImpl:fake,publicResearchFetcher:async()=>({ticker:'NVDA',sources:caseData.sources,facts:caseData.facts.initial,limitations:[],metrics:{},noise:[]})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    for(let i=0;i<3;i++) {
      const started=new Promise(resolve=>{onStarted=resolve;});
      const controller=new AbortController();
      const request=fetch(base+'/api/research',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:'NVDA',mode:'live'}),signal:controller.signal}).catch(()=>null);
      await started;controller.abort();await request;
    }
    await new Promise(resolve=>setTimeout(resolve,40));
    assert.ok(signals.every(signal=>signal.aborted),'Every upstream request must receive cancellation');
    const response=await fetch(base+'/api/research',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:'NVDA',mode:'replay'})});
    assert.equal(response.status,200);
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
