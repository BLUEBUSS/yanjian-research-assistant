import { researchRequestJson, researchRequestText, resolveSystemProxy, validateResearchUrl } from './research-http.js';

// These are issuer directories, never a database of financial facts or cached answers.
const ISSUERS={
  MRVL:{company:'Marvell Technology',aliases:['美满电子','迈威尔','迈威科技','marvell'],home:'https://investor.marvell.com/'},
  AMD:{company:'Advanced Micro Devices',aliases:['超威半导体','超微半导体'],home:'https://ir.amd.com/'},
  MSFT:{company:'Microsoft',aliases:['微软','microsoft'],home:'https://www.microsoft.com/en-us/Investor/'},
  AAPL:{company:'Apple',aliases:['苹果','apple'],home:'https://www.apple.com/newsroom/'},
  NVDA:{company:'NVIDIA',aliases:['英伟达','英伟大','英伟達','nvidia'],home:'https://investor.nvidia.com/'},
  TSLA:{company:'Tesla',aliases:['特斯拉','tesla'],home:'https://ir.tesla.com/'},
  AMZN:{company:'Amazon',aliases:['亚马逊','amazon'],home:'https://ir.aboutamazon.com/'},
  GOOGL:{company:'Alphabet',aliases:['谷歌','alphabet','google'],home:'https://abc.xyz/'},
  META:{company:'Meta Platforms',aliases:['脸书','facebook'],home:'https://investor.atmeta.com/'},
  AVGO:{company:'Broadcom',aliases:['博通','broadcom'],home:'https://investors.broadcom.com/'},
  PLTR:{company:'Palantir',aliases:['帕兰提尔','palantir'],home:'https://investors.palantir.com/'},
  MU:{company:'Micron',aliases:['美光','micron'],home:'https://investors.micron.com/'},
};
const OMIT_TOKENS=new Set(['AI','ETF','PE','PB','EPS','USD','US','CEO','CFO','ROE','DCF','GDP','CPI','IR','FY','NASDAQ','NYSE','GAAP','EBITDA','YOY']);
const SYMBOL=/^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z])?$/;
const words=value=>String(value??'').replace(/\s+/g,' ').trim();
const dateValue=value=>{
  if(!value) return '';
  // A publication calendar date has no local timezone; do not shift it on Windows.
  const input=typeof value==='string' && /^[A-Za-z]+\s+\d{1,2},\s+\d{4}$/.test(value.trim())?`${value} UTC`:value;
  const date=new Date(input);
  return Number.isNaN(date.getTime())?'':date.toISOString().slice(0,10);
};
function decode(value) {
  return String(value??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
    .replace(/&#(x[0-9a-f]+|\d+);/gi,(_,code)=>{const n=code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):Number(code);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';})
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,entity=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '})[entity]);
}
const strip=value=>words(decode(String(value??'').replace(/<[^>]+>/g,' ')));
const safeUrl=value=>{try{return validateResearchUrl(value).href;}catch{return null;}};

export function resolveResearchTicker(query,tickerHint) {
  const text=String(query??'').trim();
  const explicit=[...new Set([...text.matchAll(/(?:^|[^A-Za-z0-9])\$?([A-Z][A-Z0-9]{0,5}(?:[.-][A-Z])?)(?=$|[^A-Za-z0-9])/g)]
    .map(match=>match[1]).filter(ticker=>!OMIT_TOKENS.has(ticker) && !/^(?:FY\d{2,4}|[QH][1-4])$/.test(ticker)))];
  if(explicit.length===1) return explicit[0];
  if(explicit.length>1) return '';
  for(const [ticker,issuer] of Object.entries(ISSUERS)) {
    if(new RegExp(`(?:^|[^a-z])${ticker}(?:$|[^a-z])`,'i').test(text) || issuer.aliases.some(alias=>text.toLowerCase().includes(alias))) return ticker;
  }
  const namedCode=/(?:分析|研究|看看|看下|股票代码|ticker[:：]?)\s*\$?([a-z][a-z0-9]{0,5}(?:[.-][a-z])?)(?=$|[^a-z0-9])/i.exec(text)?.[1]?.toUpperCase();
  if(namedCode && !OMIT_TOKENS.has(namedCode)) return namedCode;
  if(/^[a-z]{1,5}$/.test(text) && !OMIT_TOKENS.has(text.toUpperCase())) return text.toUpperCase();
  // Context may resolve a pronoun follow-up, but never override an explicit unknown company.
  const nameLike=/^([\u4e00-\u9fff]{2,12}?)(?:的)?(?:股价|股票|财报|业绩)/.exec(text)?.[1];
  const genericName=nameLike && /^(?:这|该|它|公司|最近|最新|历史|目前|未来|上一|下一|当前|帮我解释)/.test(nameLike);
  if(nameLike && !genericName) return '';
  const researchFollowup=/风险|估值|价格|现在|为什么|有哪些|还有|能买|可以买|买卖|财报|新闻|怎么看|持有|买入|半年|短期|长期|证据|判断|毛利|收入|业绩|继续|解释|回撤|市盈|观点|假设|利润|分歧|现金流/.test(text);
  if(SYMBOL.test(String(tickerHint??'')) && researchFollowup && !/(?:叫|分析.{2,}公司|研究.{2,}公司)/.test(text)) return tickerHint;
  return '';
}

function parseFeed(xml) {
  return [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].slice(0,40).map(match=>{
    const part=match[2],field=name=>decode(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`,'i').exec(part)?.[1]??'');
    const url=field('link').trim()||decode(/<link\b[^>]*href=["']([^"']+)/i.exec(part)?.[1]??'');
    return {title:strip(field('title')),url,publishedAt:dateValue(field('pubDate')||field('published')||field('updated')),description:strip(field('description'))};
  });
}

function linksFromHtml(html,base) {
  const links=[];
  for(const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try { url=safeUrl(new URL(decode(match[1]),base).href.split('#')[0]); } catch { continue; }
    if(url && !/\.(?:pdf|jpg|png|zip)(?:\?|$)/i.test(url)) links.push({url,title:strip(match[2]),publishedAt:''});
  }
  return links;
}

function extractArticle(html) {
  const title=strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]??'');
  const cleaned=html.replace(/<(script|style|nav|header|footer|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<div\b[^>]*class=["'][^"']*(?:pagebody-copy|article-paragraph)[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi,'<p>$1</p>');
  const article=/<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(cleaned)?.[1]??cleaned;
  // Paragraphs keep context and units together; navigation, scripts and headings are not evidence.
  const paragraphs=[...article.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(match=>strip(match[2]))
    .filter(text=>text.length>=55 && text.length<3500 && /revenue|net income|earnings|fiscal|quarter|cash flow|margin|data cent[er]+|guidance|outlook|reported|announced|增长|收入|财报/i.test(text))
    .filter(text=>!/accept.*cookie|cookie.*consent|privacy policy|subscribe to|sign up for|all rights reserved|this press release contains forward-looking|periodically provides information for investors/i.test(text));
  const selected=[...new Set(paragraphs)].slice(0,8);
  const published=/<meta\b[^>]*(?:property|name)=["'](?:article:published_time|date|pubdate)["'][^>]*content=["']([^"']+)/i.exec(html)?.[1]
    ?? /<time\b[^>]*datetime=["']([^"']+)/i.exec(html)?.[1]
    ?? /"datePublished"\s*:\s*"([^"']+)"/i.exec(html)?.[1]
    ?? /[—–]\s*((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})\s*[—–]/i.exec(selected.join(' '))?.[1];
  return {title,excerpt:selected.join('\n\n').slice(0,5800),publishedAt:dateValue(published)};
}

function rankLink(link) {
  const text=`${link.title} ${link.url}`;
  if(/earnings\/fy-[\d-]+q\d\/press-release|earnings.{0,3}release.*fy\d{4}/i.test(text)) return 110;
  if(/(?:reports?|announces?)\b.*(?:financial results|quarter.*results|earnings)|(?:q[1-4]|quarter).*(?:earnings-release)|quarterly-results.*\d{4}/i.test(text)) return 100;
  if(/financial.results|earnings-release|quarter.*results/i.test(text)) return 80;
  if(/press-release.*(?:detail|\d{4})|news-release.*details|newsroom\/\d{4}/i.test(text)) return 50;
  if(/quarterly|financials|press-releases|earnings/i.test(text)) return 20;
  return 0;
}

async function issuerSources(ticker,options,limitations) {
  const issuer=ISSUERS[ticker];
  if(!issuer) { limitations.push('该公司暂未收录发行人官网目录；本次使用公开行情与财经报道，未自动取得正式财报原文。'); return []; }
  try {
    const home=await researchRequestText(issuer.home,options);
    const issuerDomain=new URL(issuer.home).hostname.split('.').slice(-2).join('.');
    const isIssuer=link=>{const url=safeUrl(link.url);return url && (new URL(url).hostname===issuerDomain||new URL(url).hostname.endsWith(`.${issuerDomain}`));};
    let links=linksFromHtml(home.text,home.url).filter(isIssuer);
    const rss=/<link\b[^>]*type=["']application\/(?:rss|atom)\+xml["'][^>]*href=["']([^"']+)["']/i.exec(home.text)?.[1];
    if(rss) {
      const feedUrl=safeUrl(new URL(decode(rss),home.url).href);
      if(feedUrl) {
        try { links.push(...parseFeed((await researchRequestText(feedUrl,options)).text).filter(isIssuer)); } catch { /* Continue with the issuer's HTML links. */ }
      }
    }
    links=[...new Map(links.map(link=>[link.url,link])).values()].sort((a,b)=>rankLink(b)-rankLink(a));
    // Follow one financial hub when the homepage only advertises the hub.
    if(links.length && rankLink(links[0])<50 && rankLink(links[0])>0) {
      try {
        const hub=await researchRequestText(links[0].url,options);
        links=linksFromHtml(hub.text,hub.url).filter(isIssuer).sort((a,b)=>rankLink(b)-rankLink(a));
      } catch { /* Retain the original discovery links. */ }
    }
    const selected=links.filter(link=>rankLink(link)>=50).slice(0,2);
    const fetched=await Promise.allSettled(selected.map(async(link,index)=>{
      const source={id:`issuer-${ticker.toLowerCase()}-${index+1}`,title:link.title||`${issuer.company} 公司公告`,publisher:issuer.company,
        url:link.url,publishedAt:link.publishedAt,kind:'discovery',stage:'live',summary:'发行人官网发现的公告链接；本次未读取到可用正文，不可将标题作为已核验事实。'};
      try {
        const response=await researchRequestText(link.url,options),body=extractArticle(response.text);
        source.url=response.url;
        if(body.excerpt.length>=100) {
          source.kind='filing'; source.title=body.title||source.title;
          source.publishedAt=body.publishedAt||source.publishedAt;
          source.summary=`发行人公告正文片段（自动截取，非完整财报；管理层指引不是已实现业绩）：\n${body.excerpt}`;
        }
      } catch { /* Metadata remains explicitly unverified when the article fails. */ }
      return source;
    }));
    const contentSeen=new Set();
    const sources=fetched.filter(result=>result.status==='fulfilled').map(result=>result.value).filter(source=>{
      const key=source.kind==='filing'?source.summary:source.url;
      if(contentSeen.has(key)) return false;
      contentSeen.add(key);return true;
    });
    if(!sources.some(source=>source.kind==='filing')) limitations.push(`${issuer.company} 官网本次未取得可用财报正文；已找到的标题仅作研究线索。`);
    return sources;
  } catch {
    limitations.push(`${issuer.company} 发行人官网本次不可用，未用预置财报填补。`);
    return [];
  }
}

function parseMarket(value,ticker) {
  const chart=value?.chart?.result?.[0],meta=chart?.meta;
  if(!meta || meta.symbol!==ticker || meta.instrumentType!=='EQUITY' || !/^[A-Z]{3}$/.test(meta.currency??'')) return null;
  const closes=chart.indicators?.quote?.[0]?.close;
  if(!Array.isArray(chart.timestamp) || !Array.isArray(closes)) return null;
  const points=chart.timestamp.map((timestamp,index)=>({date:dateValue(Number(timestamp)*1000),close:closes[index]}))
    .filter(point=>point.date && Number.isFinite(point.close) && point.close>0 && point.date<=new Date().toISOString().slice(0,10))
    .map(point=>({...point,close:Math.round(point.close*10000)/10000})).slice(-65);
  if(!points.length) return null;
  return {label:`${ticker} · 股票日线（可能延迟，末根可能未收盘）`,points,currency:meta.currency,
    asOf:dateValue(meta.regularMarketTime*1000)||points.at(-1).date,source:'Yahoo Finance',isCashEquity:true,
    company:words(meta.longName||meta.shortName||ticker)};
}

async function newsSources(news,ticker,options) {
  const seen=new Set(),noise=[];
  let merged=0,downranked=0;
  const items=[];
  const names=[ticker,ISSUERS[ticker]?.company,...(ISSUERS[ticker]?.aliases??[])].filter(Boolean).map(name=>name.toLowerCase());
  const relevance=item=>names.some(name=>String(item?.title??'').toLowerCase().includes(name))?2:
    Array.isArray(item?.relatedTickers)&&item.relatedTickers.length===1?1:0;
  const ranked=(Array.isArray(news)?news:[]).slice(0,8).sort((a,b)=>relevance(b)-relevance(a));
  for(const item of ranked) {
    const url=safeUrl(item?.link),title=words(item?.title).slice(0,240);
    if(!url || !title || (Array.isArray(item.relatedTickers) && !item.relatedTickers.includes(ticker))) {
      downranked++; noise.push({title:title||'无效新闻',action:'downranked',reason:'来源未通过允许域名或证券关联校验。',sourceIds:[]}); continue;
    }
    const key=url.replace(/[?#].*$/,'');
    if(seen.has(key)) {merged++;noise.push({title,action:'merged',reason:'相同来源链接重复。',sourceIds:[]});continue;}
    seen.add(key);
    items.push({id:`public-news-${items.length+1}`,title,publisher:words(item.publisher)||new URL(url).hostname,url,
      publishedAt:dateValue(item.providerPublishTime*1000),kind:'discovery',stage:'live',
      summary:'搜索发现的新闻标题；尚未读取到报道正文。标题与搜索元数据不能作为已核验财务事实。'});
  }
  await Promise.allSettled(items.slice(0,2).map(async source=>{
    const response=await researchRequestText(source.url,options),body=extractArticle(response.text);
    if(body.excerpt.length>=100) {
      source.kind='news';source.url=response.url;
      source.summary=`财经媒体报道正文片段（自动截取，尚未独立交叉核验）：\n${body.excerpt}`;
    }
  }));
  for(const source of items) noise.push({title:source.title,action:'retained',reason:source.kind==='news'?'读取了报道正文片段，仍非独立交叉核验。':'仅保留待核验发现线索。',sourceIds:[source.id]});
  return {sources:items,noise,merged,downranked,input:Math.min(Array.isArray(news)?news.length:0,8)};
}

export async function retrievePublicResearch(query,options={}) {
  const ticker=resolveResearchTicker(query,options.tickerHint);
  const output={ticker,company:ISSUERS[ticker]?.company||ticker,sources:[],facts:[],market:null,limitations:[],
    metrics:{input:0,events:0,merged:0,downranked:0},noise:[]};
  if(!ticker) { output.limitations.push('未能唯一识别研究对象，请提供美股股票代码或明确公司名称。'); return output; }
  const controller=new AbortController(),abort=()=>controller.abort();
  options.signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,24000);
  try {
    options.signal?.throwIfAborted();
    const requestOptions={...options,signal:controller.signal};
    if(options.proxyUrl===undefined && !options.fetchImpl && !options.transport) requestOptions.proxyUrl=await resolveSystemProxy(controller.signal);
    const searchUrl=new URL('https://query2.finance.yahoo.com/v1/finance/search');
    searchUrl.search=new URLSearchParams({q:ticker,quotesCount:'3',newsCount:'6',enableFuzzyQuery:'false'}).toString();
    const chartUrl=`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=3mo&interval=1d`;
    const [prices,search,issuer]=await Promise.allSettled([
      researchRequestJson(chartUrl,requestOptions),researchRequestJson(searchUrl,requestOptions),issuerSources(ticker,requestOptions,output.limitations),
    ]);
    options.signal?.throwIfAborted();
    if(prices.status==='fulfilled') {
      const market=parseMarket(prices.value,ticker);
      if(market) {
        output.company=market.company;
        delete market.company;
        output.market=market;
        const point=market.points.at(-1),id=`public-market-${ticker.toLowerCase()}`;
        const text=`Yahoo Finance 返回 ${ticker} 股票日线最近一条为 ${point.date}，价格 ${point.close} ${market.currency}；数据可能延迟，当日未收盘时末根价格仍会变化。`;
        output.sources.push({id,title:`${ticker} 公开股票日线`,publisher:'Yahoo Finance',url:chartUrl,publishedAt:market.asOf,kind:'market',stage:'live',summary:text});
        output.facts.push({text,sourceIds:[id]});
      }
    }
    if(!output.market) output.limitations.push('公开股票行情本次未取得或未通过证券身份校验；未回填模拟价格。');
    else output.limitations.push('Yahoo Finance 公共日线可能延迟；末根可能为未收盘日线，quote.close 未作分红总回报复权，不用于承诺可成交价格。');
    if(issuer.status==='fulfilled') output.sources.push(...issuer.value);
    if(search.status==='fulfilled') {
      const related=await newsSources(search.value?.news,ticker,requestOptions);
      output.sources.push(...related.sources);output.noise=related.noise;
      output.metrics={input:related.input,events:related.sources.length,merged:related.merged,downranked:related.downranked};
    } else output.limitations.push('公开新闻搜索本次不可用。');
    options.signal?.throwIfAborted();
    output.metrics.input+=output.sources.filter(source=>source.kind==='filing').length;
    output.metrics.events+=output.sources.filter(source=>source.kind==='filing').length;
    output.limitations.push('官网正文为程序截取片段，需结合全文口径；媒体报道尚未独立交叉核验，链接去重不代表事件语义去重。');
    if(controller.signal.aborted) output.limitations.push('公开检索达到24秒时限，已返回成功取得的资料，其余来源未完成。');
    return output;
  } finally {clearTimeout(timer);options.signal?.removeEventListener('abort',abort);}
}
