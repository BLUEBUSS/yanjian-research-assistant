import { normalizeBars, toEodhdSymbol } from '../public/core/index.js';

function safeExternalUrl(value) {
  try { const url=new URL(value); return url.protocol==='https:' && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}

async function requestJson(url,fetchImpl,signal) {
  const response=await fetchImpl(url,{signal:AbortSignal.any([AbortSignal.timeout(14000),...(signal?[signal]:[])]),headers:{Accept:'application/json'}});
  if (!response.ok) throw new Error('PROVIDER_UNAVAILABLE');
  const text=await response.text();
  if (text.length>1500000) throw new Error('PROVIDER_RESPONSE_LIMIT');
  return JSON.parse(text);
}

/** URLs containing API tokens remain server-only and are never returned in errors. */
export async function retrieveMarket(ticker,config,fetchImpl=fetch,signal) {
  if (!config.eodhdToken) return {market:null,sources:[],limitations:['尚未配置实时行情/新闻服务；无法核验当前价格、估值和最新事件。'],metrics:{input:0,events:0,merged:0,downranked:0},noise:[]};
  if (!/^[A-Z][A-Z0-9\-]{0,7}(?:\.[A-Z]|\.US)?$/.test(ticker)) return {market:null,sources:[],limitations:['仅接入美股代码，未支持该证券市场。'],metrics:{input:0,events:0,merged:0,downranked:0},noise:[]};
  const symbol=toEodhdSymbol(ticker);
  const now=new Date(), from=new Date(now.getTime()-90*86400000).toISOString().slice(0,10);
  const priceUrl=new URL(`https://eodhd.com/api/eod/${encodeURIComponent(symbol)}`);
  priceUrl.search=new URLSearchParams({api_token:config.eodhdToken,fmt:'json',period:'d',from,to:now.toISOString().slice(0,10)}).toString();
  const newsUrl=new URL('https://eodhd.com/api/news');
  newsUrl.search=new URLSearchParams({api_token:config.eodhdToken,s:symbol,limit:'8',offset:'0',fmt:'json'}).toString();
  const results=await Promise.allSettled([requestJson(priceUrl,fetchImpl,signal),requestJson(newsUrl,fetchImpl,signal)]);
  signal?.throwIfAborted();
  let market=null; const sources=[],limitations=[],noise=[];
  if(results[0].status==='fulfilled') {
    try {
      const points=normalizeBars(results[0].value).slice(-60);
      if(points.length) {
        const asOf=points.at(-1).date;
        market={label:`${ticker} · 历史日收盘价（未复权）`,points,currency:'USD',asOf,source:'EOD Historical Data'};
        sources.push({id:'market-eodhd',title:`${ticker} 日收盘价序列`,publisher:'EOD Historical Data',url:'https://eodhd.com/financial-apis/api-for-historical-data-and-volumes',publishedAt:asOf,kind:'market',stage:'live',summary:`${points.length} 条未复权日收盘价，截止 ${asOf}；最新收盘价 ${points.at(-1).close} USD。非盘中实时报价。`});
        limitations.push('行情为未复权日收盘价，拆股/分红会影响可比性；不能直接视为总回报。');
      } else limitations.push('行情返回空数据，没有展示替代价格。');
    } catch { limitations.push('行情格式未通过校验，没有使用该响应。'); }
  } else limitations.push('行情接口本次不可用，没有回填模拟价格。');
  let inputCount=0,merged=0,downranked=0;
  if(results[1].status==='fulfilled' && Array.isArray(results[1].value)) {
    const seen=new Set();
    for(const item of results[1].value.slice(0,8)) {
      inputCount++;
      if(!item || typeof item!=='object' || Array.isArray(item)) {downranked++;noise.push({title:'无效新闻记录',action:'downranked',reason:'数据项不是有效对象，已跳过。',sourceIds:[]});continue;}
      const url=safeExternalUrl(item.link), title=typeof item.title==='string' ? item.title.slice(0,200) : '';
      if(!url || !title) { downranked++; noise.push({title:title||'无有效来源的新闻记录',action:'downranked',reason:'缺少安全来源链接或标题。',sourceIds:[]}); continue; }
      const identity=url.replace(/[?#].*$/,'');
      if(seen.has(identity)) { merged++; noise.push({title,action:'merged',reason:'同一链接的重复记录。尚未完成跨链接语义去重。',sourceIds:[]}); continue; }
      seen.add(identity);
      const id=`news-${sources.filter(s=>s.kind==='news').length+1}`;
      const content=typeof item.content==='string' ? item.content.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').slice(0,650) : '';
      sources.push({id,title,publisher:new URL(url).hostname,url,publishedAt:String(item.date||'').slice(0,19),kind:'news',stage:'live',summary:`未独立交叉核验的新闻摘要：${content||title}`});
      noise.push({title,action:'retained',reason:'保留有链接的新闻摘要；并未证明独立信源或内容真实。',sourceIds:[id]});
    }
    limitations.push('新闻只做链接去重，事件级语义去重和原文交叉核验尚未自动完成。');
  } else limitations.push('新闻接口本次不可用或未返回新闻列表。');
  return {market,sources,limitations,noise,metrics:{input:inputCount,events:sources.filter(s=>s.kind==='news').length,merged,downranked}};
}
