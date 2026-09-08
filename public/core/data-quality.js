// Adapted from financial-agent-tools (MIT, Copyright 2026 BLUEBUSS).
// Original: src/data-contracts/quality.ts and tools/us-data/providers/eodhd.ts.
// Quality grades describe data completeness/attribution, NEVER forecast certainty.
export function assessDataQuality(input) {
  const issueCodes=[...new Set((input.issues ?? []).map(issue=>issue.code))];
  const attributedRecordCount=input.records.filter(input.isAttributed ?? (()=>true)).length;
  const missingAttribution=attributedRecordCount < input.records.length;
  const fallbackUsed=issueCodes.includes('PROVIDER_FALLBACK');
  let score=input.records.length ? 100 : 0;
  if (fallbackUsed) score=Math.max(0,score-15);
  if (input.status === 'partial') score=Math.max(0,score-25);
  if (missingAttribution) score=Math.max(0,score-40);
  return {schemaVersion:'research.data-quality.v1',status:input.status,
    grade:score===0 || (input.failOnMissingAttribution && missingAttribution) ? 'failed' : score<100 ? 'degraded' : 'good',
    score,recordCount:input.records.length,attributedRecordCount,fallbackUsed,citations:input.citations ?? [],issueCodes};
}
export function toEodhdSymbol(symbol) {
  if (!/^[A-Z][A-Z0-9.\-]{0,12}$/.test(symbol)) throw new Error('不支持的证券代码。');
  if (/\.[A-Z]{2,6}$/.test(symbol)) return symbol;
  return `${symbol.replace('.','-')}.US`;
}
const numberValue=value=>typeof value==='number' ? (Number.isFinite(value) ? value : undefined) :
  typeof value==='string' && /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value.trim()) && Number.isFinite(Number(value)) ? Number(value) : undefined;
export function normalizeBars(rows) {
  if (!Array.isArray(rows)) throw new Error('行情服务返回格式不正确。');
  return rows.flatMap(row=>{
    if(!row || typeof row!=='object' || Array.isArray(row)) return [];
    const close=numberValue(row.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(close) || close<=0) return [];
    const date=new Date(row.date+'T00:00:00Z');
    if(Number.isNaN(date.getTime()) || date.toISOString().slice(0,10)!==row.date) return [];
    const adjusted=numberValue(row.adjusted_close);
    return [{date:row.date,close,...(adjusted>0 ? {adjustedClose:adjusted} : {})}];
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
