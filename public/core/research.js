const TICKER_ALIASES = [
  [/英伟达|英偉達|\bnvidia\b|\bnvda\b/i, 'NVDA'],
  [/迈威尔|邁威爾|\bmarvell\b|\bmrvl\b/i, 'MRVL'],
  [/海力士|\bhynix\b|000660/i, '000660.KS'],
  [/特斯拉|\btesla\b|\btsla\b/i, 'TSLA'],
  [/苹果|\bapple\b|\baapl\b/i, 'AAPL'],
  [/微软|\bmicrosoft\b|\bmsft\b/i, 'MSFT'],
  [/台积电|台積電|\btsmc?\b/i, 'TSM'],
  [/博通|\bbroadcom\b|\bavgo\b/i, 'AVGO'],
  [/超微半导体|\bamd\b/i, 'AMD'],
  [/英特尔|\bintel\b|\bintc\b/i, 'INTC'],
];
const NON_TICKERS = new Set(['AI','API','USD','GAAP','ETF','EPS','SEC','CEO','CFO','Q1','Q2','Q3','Q4','H20','MACD','RSI','PE','PS','ROE','YOY','HBM']);

function explicitTicker(query) {
  for (const [pattern, ticker] of TICKER_ALIASES) if (pattern.test(query)) return ticker;
  const tokens = query.match(/(?:\$)?[A-Z][A-Z0-9.\-]{1,9}/g) ?? [];
  return tokens.find(token => !NON_TICKERS.has(token.replace('$',''))) ?.replace('$','') ?? null;
}

export function detectTicker(query, history = []) {
  if(/腾讯|茅台|沪深|基金|ETF|阿里|小米|比亚迪|恒生|上证|深证/i.test(query)) return '未支持标的';
  const ticker=explicitTicker(query);
  if(ticker) return ticker;
  const newSubject=/(?:分析|研究|介绍|了解|看看|看一下|关注)([\u4e00-\u9fff]{2,12})/.exec(query)?.[1];
  if(newSubject && !/^(风险|证据|未来|半年|短期|长期|增长|毛利|这|那|当前|公司|一下|情况|经营|财报|价格|行情|变化|相关|问题)/.test(newSubject)) return '未识别标的';
  return [...history].reverse()
    .filter(item => item.role === 'user')
    .map(item => explicitTicker(item.content)).find(Boolean) ?? '未指定标的';
}

export function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('请求格式不正确。');
  if (typeof input.query !== 'string' || !input.query.trim() || input.query.length > 4000) {
    throw new Error('请输入 1–4000 字的问题。');
  }
  const mode=input.mode ?? 'replay', stage=input.stage ?? 'initial', horizon=input.horizon ?? 'unspecified', position=input.position ?? 'unspecified';
  if (!['replay','live'].includes(mode) || !['initial','update'].includes(stage) || !['unspecified','short','half-year'].includes(horizon)) {
    throw new Error('模式或研究期限不正确。');
  }
  const history=input.history ?? [];
  if(!['held','considering','unspecified'].includes(position)) throw new Error('持有状态不正确。');
  if (!Array.isArray(history) || history.length > 24 || history.some(item => !item || !['user','assistant'].includes(item.role) || typeof item.content !== 'string' || item.content.length > 8000)) {
    throw new Error('对话历史不正确或过长，请新建研究。');
  }
  return {query:input.query.trim(),mode,stage,horizon,position,history};
}

export function resolveResearchContext(input) {
  const horizonOf=text=>/半年|六个月|6个月/.test(text) ? 'half-year' : /短期|短线|一周|明天/.test(text) ? 'short' : null;
  const positionOf=text=>/准备买入|还没买|未持有|没有持仓|没有仓位/.test(text) ? 'considering' : /已经持有|已持有|我持有|已经买入/.test(text) ? 'held' : null;
  const history=[...(input.history ?? [])].reverse().filter(item=>item.role==='user');
  return {horizon:horizonOf(input.query) ?? (input.horizon!=='unspecified' ? input.horizon : history.map(item=>horizonOf(item.content)).find(Boolean) ?? 'unspecified'),
    position:positionOf(input.query) ?? (input.position!=='unspecified' ? input.position : history.map(item=>positionOf(item.content)).find(Boolean) ?? 'unspecified')};
}

/** Deterministic fixture policy: syndications count as one event, dissent stays. */
export function groupEvidence(records) {
  const seen=new Set();
  const classified=records.map(record=>{
    const disposition=!record.sourceId ? 'downrank' : seen.has(record.eventId) ? 'merge' : 'retain';
    if(disposition==='retain') seen.add(record.eventId);
    return {...record,disposition};
  });
  const retained = classified.filter(record => record.disposition === 'retain');
  return {
    metrics: { input:records.length, events:new Set(retained.map(record => record.eventId)).size,
      merged:classified.filter(record => record.disposition === 'merge').length,
      downranked:classified.filter(record => record.disposition === 'downrank').length },
    noise: classified.map(record => ({title:record.title,
      action:record.disposition === 'merge' ? 'merged' : record.disposition === 'downrank' ? 'downranked' : 'retained',
      reason:`${record.synthetic ? '模拟噪声样本；' : ''}${record.reason}`,
      sourceIds:record.sourceId ? [record.sourceId] : [],synthetic:Boolean(record.synthetic)})),
  };
}

function baseResult(input, data) {
  const asOf=input.stage === 'update' ? data.updateAsOf : data.initialAsOf;
  const included=source => source.publishedAt.slice(0,10) <= asOf.slice(0,10) && (input.stage === 'update' || source.stage !== 'update');
  const sources=data.sources.filter(included);
  const validIds=new Set(sources.map(source => source.id));
  const records=(data.inputRecords ?? []).filter(record => (input.stage === 'update' || record.stage !== 'update') &&
    (!record.sourceId || validIds.has(record.sourceId)));
  const selected=kind => (data[kind]?.[input.stage] ?? []).filter(item => item.sourceIds.every(id => validIds.has(id)));
  return {mode:'replay',asOf,ticker:detectTicker(input.query,input.history),title:'NVDA · 从信息到判断',
    summary:'经营增长有证据支撑，但增长不自动等于股票值得买。需要同时看持续需求、利润质量与政策约束。',
    facts:selected('facts'),claims:selected('claims'),sources,unknowns:[...(data.unknowns ?? [])],
    ...groupEvidence(records),steps:['确定标的与历史截面','按源头合并重复消息','保留风险与反对证据','形成可改变的条件判断'],
    followUps:['现在该买还是该卖？','如果我关注未来半年呢？','有哪些反对证据？','这些信息来源可靠吗？'],
    market:data.market ?? null,change:input.stage === 'update' ? data.change : null,
    limitations:['这是基于固定官方材料的历史案例回放，不是实时检索或自由生成的模型回答。',
      '事件ID由人工预标注；程序按事件ID合并和来源存在性降权，尚未自动完成语义事件识别。',
      '模拟转载和传闻仅用于演示降噪规则，不代表真实媒体或社交平台发布。',
      '未接入本案例对应的价格序列，不能据此解释当日行情、估值或收益空间。']};
}

export function researchReplay(raw, data) {
  const input=validateInput(raw);
  const context=resolveResearchContext(input);
  const result=baseResult(input,data);
  if (result.ticker !== data.ticker) {
    return {...result,title:`${result.ticker} · 超出历史案例覆盖`,summary:`当前回放只包含 ${data.ticker} 的核验材料，不能将这些证据用于 ${result.ticker}。可以切换真实问答；可用范围仍取决于模型和数据服务配置。`,
      facts:[],claims:[],sources:[],noise:[],metrics:{input:0,events:0,merged:0,downranked:0},market:null,change:null,
      unknowns:['尚未取得该标的的可核验数据。'],followUps:['回到NVDA历史案例']};
  }
  const query=input.query;
  if (/结合/.test(query) && /财报|经营预期/.test(query) && !/现在.*买|现在.*卖/.test(query)) {
    result.summary='在这个历史截面，数据中心收入继续增长，为需求韧性提供支持；H20 相关费用与受限收入则改变利润和区域收入预期。财报不能单独解释股价，也不足以证明当前价格有吸引力。';
  } else if (/买|卖|交易|仓位|抄底|追高|入场/.test(query)) {
    result.title='经营判断之后，还缺一层交易判断';
    result.summary='这些证据能帮助理解公司，但不足以直接给出买卖结论。买入还要检验价格是否已反映增长、你的持有期限和可承受风险；已经持有则应关注原有逻辑是否被反证，而非只看涨跌。';
    const missing=[...(context.position==='unspecified'?['持有情况']:[]),...(context.horizon==='unspecified'?['关注期限']:[]),'风险承受范围'];
    result.unknowns.unshift(`你的${missing.join('、')}尚未确认。`,'本案例没有当时的估值与市场一致预期，不能判断价格是否合适。');
    if(context.position==='held') result.summary='你已持有：先检查买入时的经营逻辑有没有被新证据推翻。若数据中心增长转弱、调整后毛利率恶化或对华出货仍未兑现，应重新评估原判断；这不自动等于立即卖出，还需要你的风险预算与仓位背景。';
    if(context.position==='considering') result.summary='你准备买入：经营增长只是第一层证据，下一步需要确认当前价格反映了多少预期、哪些风险尚未被计入。不要因为多篇转载或漂亮的报告毛利率就跳过估值与反证核查；本回放不提供具体买点。';
    result.followUps=context.position==='unspecified' ? ['我已经持有，关注未来半年','我准备买入，关注未来半年','什么证据会改变判断？'] : ['哪些变化会推翻原来的判断？','我关注未来半年','短期需要注意什么？'];
  } else if (/风险|反对|反证|不确定|推翻|什么.*改变|哪些.*条件/.test(query)) {
    result.title='先看哪些证据可能推翻乐观判断';
    result.summary='需要保留与乐观叙事不一致的信息。政策约束、利润口径和需求兑现应分别跟踪；任何一项改善都不能自动证明其他风险已经解除。';
    result.claims=[...result.claims].sort((a,b)=>Number(/china|margin|risk/.test(b.id))-Number(/china|margin|risk/.test(a.id)));
  } else if (/来源|可靠|新闻|消息|噪声|真假|核实/.test(query)) {
    result.title='把消息数量，还原成独立证据';
    result.summary='先追到原始披露，再判断是否与研究问题有关。转载不会增加独立证据数量；无来源传闻降权但不等于已被证伪，关键反对证据保留。公司原文适合核验披露数字，管理层展望仍是展望。';
  } else if (/价格|股价|行情|K线|k线|技术|走势|今天|实时/.test(query)) {
    result.title='价格问题需要独立的行情证据';
    result.summary='本回放没有对应时点的价格序列，因此无法核验今天的行情或解释具体涨跌。财报可以支持经营层面的判断，却不能证明股价变动的因果；配置数据服务后，可在真实问答中取得行情。';
  } else if (/公司|做什么|业务|看懂/.test(query)) {
    result.title='先看业务如何转化为可验证的经营结果';
    result.summary='用这个案例理解公司，可以沿着数据中心需求、收入兑现、利润质量三层阅读。先看已经披露的业务结果，再看管理层的未来指引，最后保留政策和估值方面的未知项。';
  } else if (!/NVDA|英伟达|NVIDIA|财报|业绩|需求|分析|研究|季度|增长|半年|短期|继续|更新|关注|未来|如何|怎么样|证据/i.test(query)) {
    result.summary='这是固定 NVDA 材料的案例回放，无法真正理解所有自由问题。下面展示相关研究框架；如需开放式问答，请配置并切换真实问答模式。';
  }
  const horizon=context.horizon;
  if (horizon === 'half-year') {
    result.summary+=' 以半年为观察期，应关注后续两个季度的兑现和变化，而非日内价格波动。';
    result.unknowns.push('半年视角仍需后续季度数据，本回放不包含截面之后尚未公开的信息。');
  } else if (horizon === 'short') {
    result.summary+=' 短期还需要价格、交易量和事件时间点，本案例材料不足以判断交易时机。';
    result.unknowns.push('缺少短期行情和事件窗口验证，不提供短线价格预测。');
  }
  if (input.stage === 'update' && /更新|新证据|后续公告/.test(query) && !/买|卖|半年|短期/.test(query)) {
    result.title='新证据进入后，哪些判断变了？';
    result.summary=`历史更新回放：${data.change?.after ?? result.summary} 更新只使用此历史截面已公开的材料，不是后台实时监控。`;
  }
  result.takeaway=input.stage==='update' ? '新认识：报告毛利率回升 11.7 个百分点，但剔除 H20 影响后只改善 1.0 个百分点。增长延续获得支持，对华 H20 收入恢复仍未确认。' : `把 ${result.metrics.input} 条材料还原为 ${result.metrics.events} 个事件：重复报道没有增加佐证；真正值得继续研究的是增长能否兑现、盈利口径如何变化，以及对华收入是否恢复。`;
  result.nextChecks=horizon==='short' ? ['短期：需要同一事件窗口的现货行情和当时消息，不能用后续财报解释此前涨跌。','先查原始公告发布日期，再确认价格反应发生在公告之前还是之后。'] : ['下一份季度公告：数据中心收入是否继续环比增长；若转为下降，重新审视增长延续。','同口径毛利率：剔除 H20 调整项后是否改善，而不只看报告值。','对华 H20：是否披露真实销售收入，而非仅有许可或政策表态。'];
  result.context=context;
  return result;
}
