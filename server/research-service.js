import {readFile} from 'node:fs/promises';
import {researchReplay,detectTicker,resolveResearchContext} from '../public/core/index.js';
import {retrievePublicResearch} from './discovery.js';
import {generateResearch} from './model.js';

export async function runResearch(input,config,options,signal) {
  if(input.mode==='replay') {
    const data=options.caseData ?? JSON.parse(await readFile(new URL('../public/data/nvda-case.json',import.meta.url),'utf8'));
    return researchReplay(input,data);
  }
  const hint=detectTicker(input.query,input.history),context=resolveResearchContext(input);
  let data;
  try {
    data=await (options.publicResearchFetcher ?? retrievePublicResearch)(input.query,{tickerHint:/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(hint)?hint:undefined,signal,proxyUrl:config.marketProxy});
  } catch {
    signal?.throwIfAborted();
    data={ticker:hint,company:'',sources:[],facts:[],market:null,limitations:['本次公开资料检索未完成；请检查网络后重试，或输入准确的美股代码。'],noise:[],metrics:{input:0,events:0,merged:0,downranked:0}};
  }
  signal?.throwIfAborted();
  const sources=Array.isArray(data.sources)?data.sources:[],usable=sources.filter(source=>source.kind!=='discovery');
  const dated=sources.map(source=>source.publishedAt).filter(value=>typeof value==='string'&&Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(a)-Date.parse(b));
  const asOf=dated.at(-1)??null;
  config.marketVerified=Boolean(data.market);config.researchVerified=usable.length>0;
  const common={ticker:data.ticker||hint,asOf,sources,market:data.market??null,noise:data.noise??[],metrics:data.metrics??{},change:null,context,
    limitations:[...(data.limitations??[]),'搜索标题只作为资料发现入口，不等于正文事实；各来源时间与核验范围分别列示。']};
  const preview={...common,mode:'preview',title:`${data.ticker||hint} · 公开资料预览`,
    summary:usable.length?`已为 ${data.company||data.ticker||hint} 取得公开资料。以下为来源陈述和行情数据，尚未调用模型形成分析判断；配置模型后可继续自由问答。`:`本次未取得 ${data.company||data.ticker||hint} 足够的可核验正文或行情。不会用其他公司的案例替代；请确认代码或更具体的公司名称后重试。`,
    facts:data.facts??[],claims:[],unknowns:['资料预览不构成分析结论，事实含义与重要性仍需结合原文核查。'],
    followUps:['这家公司最近的公开资料有哪些？','哪些资料还不足以支持判断？'],steps:['识别研究对象','检索公开行情与公司资料'],
    limitations:[config.modelConfigured?'本次未形成模型分析，展示已取得的公开资料与缺口。':'公开资料预览 · 未调用模型。可查看来源与行情；配置模型后开启分析。',...common.limitations]};
  if(!config.modelConfigured||!usable.length)return preview;
  const evidence={ticker:common.ticker,company:data.company,asOf,sources,facts:data.facts??[],market:common.market,context,limitations:common.limitations};
  try {
    const answer=await generateResearch({...input,...context},evidence,config,options.fetchImpl,signal);
    config.modelVerified=true;
    return {...common,...answer,mode:'live',steps:['识别研究对象','检索公开行情与公司资料','模型解释证据与条件','校验引用及输出结构'],
      limitations:['本次使用新取得的公开资料与真实模型；数据不保证盘中实时，来源陈述不代表已独立交叉验证。','程序检查引用与结构，语义仍可能出错，请核对重要原文。',...common.limitations]};
  } catch {
    signal?.throwIfAborted();config.modelVerified=false;
    return {...preview,summary:'本次模型请求未完成或输出未通过校验。已取得的资料仍可查看；这不是模型分析结果，可以稍后重试。',limitations:['模型分析未完成 · 已保留公开资料预览，没有切换成历史案例冒充结果。',...common.limitations]};
  }
}
