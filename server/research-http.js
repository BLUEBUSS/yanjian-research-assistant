import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10000;
// Exact public origins only. Discovered links never grant new network authority.
const HOSTS = new Set([
  'query1.finance.yahoo.com','query2.finance.yahoo.com','finance.yahoo.com',
  'news.google.com','www.bing.com','cn.bing.com',
  'investor.marvell.com','www.marvell.com','ir.amd.com','www.amd.com',
  'www.microsoft.com','news.microsoft.com','www.apple.com','investor.apple.com',
  'investor.nvidia.com','nvidianews.nvidia.com','ir.tesla.com','ir.aboutamazon.com',
  'abc.xyz','investor.atmeta.com','investors.broadcom.com',
  'investors.palantir.com','investors.micron.com','www.sec.gov','data.sec.gov',
]);

export function researchHttpError(code='PUBLIC_RESEARCH_UNAVAILABLE') {
  const error = new Error(code);
  error.code = code;
  return error;
}

export function validateResearchUrl(input) {
  let url;
  try { url=new URL(input); } catch { throw researchHttpError('PUBLIC_URL_BLOCKED'); }
  if(url.protocol!=='https:' || !HOSTS.has(url.hostname) || url.username || url.password ||
    url.port || url.hash || String(input).length>4096) throw researchHttpError('PUBLIC_URL_BLOCKED');
  return url;
}

function validateProxy(input) {
  let url;
  try { url=new URL(input); } catch { throw researchHttpError('PROXY_INVALID'); }
  if(!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search ||
    url.hash || url.pathname!=='/') throw researchHttpError('PROXY_INVALID');
  return url.href;
}

// Read the active proxy only. Never change settings or include proxy values in errors.
export async function resolveSystemProxy(signal) {
  if(process.platform!=='win32') return null;
  const script="$ErrorActionPreference='Stop'; $researchKey=Get-Item -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'; if($researchKey.GetValue('ProxyEnable',0) -eq 1){[Console]::Out.Write([string]$researchKey.GetValue('ProxyServer',''))}";
  let stdout;
  try { ({stdout}=await execute('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
    {shell:false,windowsHide:true,signal,timeout:2500,maxBuffer:16384,encoding:'utf8'})); }
  catch { if(signal?.aborted) throw researchHttpError('PUBLIC_RESEARCH_CANCELLED'); return null; }
  let value=stdout.trim();
  if(!value) return null;
  if(value.includes('=')) {
    const selected=value.split(';').find(entry=>/^https=/i.test(entry.trim()));
    if(!selected) return null;
    value=selected.trim().slice(6);
  }
  return validateProxy(/^[a-z]+:\/\//i.test(value)?value:`http://${value}`);
}

async function boundedBody(response) {
  if(Number(response.headers?.get?.('content-length'))>MAX_BYTES) {
    void response.body?.cancel?.().catch(()=>{});
    throw researchHttpError('PUBLIC_RESPONSE_TOO_LARGE');
  }
  if(typeof response.body==='string') {
    if(Buffer.byteLength(response.body)>MAX_BYTES) throw researchHttpError('PUBLIC_RESPONSE_TOO_LARGE');
    return response.body;
  }
  if(response.body?.getReader) {
    const reader=response.body.getReader(), chunks=[];
    let size=0;
    try {
      while(true) {
        const {done,value}=await reader.read();
        if(done) break;
        size+=value.byteLength;
        if(size>MAX_BYTES) { void reader.cancel().catch(()=>{}); throw researchHttpError('PUBLIC_RESPONSE_TOO_LARGE'); }
        chunks.push(Buffer.from(value));
      }
    } finally { reader.releaseLock(); }
    return Buffer.concat(chunks,size).toString('utf8');
  }
  const text=await response.text();
  if(Buffer.byteLength(text)>MAX_BYTES) throw researchHttpError('PUBLIC_RESPONSE_TOO_LARGE');
  return text;
}

async function curlResponse(url,proxy,signal) {
  const args=['--disable','--silent','--show-error','--request','GET','--user-agent','Mozilla/5.0 YanjianResearch/1.0',
    '--proto','=https','--proto-redir','=https','--max-time','10','--connect-timeout','6','--max-redirs','0',
    '--max-filesize',String(MAX_BYTES),'--write-out','\n__RESEARCH_HTTP__:%{http_code}\n%{redirect_url}',
    '--proxy',proxy??'','--noproxy','','--url',url.href];
  let stdout;
  try { ({stdout}=await execute(process.platform==='win32'?'curl.exe':'curl',args,
    {shell:false,windowsHide:true,signal,timeout:TIMEOUT_MS,maxBuffer:MAX_BYTES+8192,encoding:'utf8'})); }
  catch { throw researchHttpError(signal.aborted?'PUBLIC_RESEARCH_CANCELLED':'PUBLIC_RESEARCH_UNAVAILABLE'); }
  const marker=/\n__RESEARCH_HTTP__:(\d{3})\n([^\r\n]*)$/.exec(stdout);
  if(!marker) throw researchHttpError();
  const status=Number(marker[1]),body=stdout.slice(0,marker.index);
  if(Buffer.byteLength(body)>MAX_BYTES) throw researchHttpError('PUBLIC_RESPONSE_TOO_LARGE');
  return {status,body,headers:{get:key=>key==='location'?marker[2]:null}};
}

export async function researchRequestText(input,options={}) {
  const initial=validateResearchUrl(input),controller=new AbortController();
  const abort=()=>controller.abort();
  options.signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,Math.min(options.timeoutMs??TIMEOUT_MS,TIMEOUT_MS));
  let abortListener;
  const aborted=new Promise((_,reject)=>{
    abortListener=()=>reject(researchHttpError('PUBLIC_RESEARCH_CANCELLED'));
    controller.signal.addEventListener('abort',abortListener,{once:true});
  });
  try {
    if(options.signal?.aborted) { abort(); throw researchHttpError('PUBLIC_RESEARCH_CANCELLED'); }
    const work=(async()=>{
      const proxy=options.proxyUrl===undefined
        ? options.fetchImpl || options.transport ? null : await resolveSystemProxy(controller.signal)
        : options.proxyUrl===null?null:validateProxy(options.proxyUrl);
      let url=initial;
      for(let hop=0;hop<4;hop++) {
        controller.signal.throwIfAborted();
        const response=options.transport ? await options.transport(url.href,{signal:controller.signal,redirect:'manual',maxBytes:MAX_BYTES})
          : options.fetchImpl ? await options.fetchImpl(url.href,{method:'GET',signal:controller.signal,redirect:'manual',headers:{'User-Agent':'Mozilla/5.0'}})
          : proxy || process.platform==='win32' ? await curlResponse(url,proxy,controller.signal)
          : await fetch(url.href,{signal:controller.signal,redirect:'manual',headers:{'User-Agent':'Mozilla/5.0'}});
        if(response.status>=300 && response.status<400) {
          const location=response.headers?.get?.('location');
          void response.body?.cancel?.().catch(()=>{});
          if(!location || hop===3) throw researchHttpError('PUBLIC_REDIRECT_BLOCKED');
          url=validateResearchUrl(new URL(location,url).href);
          continue;
        }
        if(response.status<200 || response.status>=300) {
          void response.body?.cancel?.().catch(()=>{});
          throw researchHttpError(`PUBLIC_HTTP_${Number(response.status)||0}`);
        }
        return {text:await boundedBody(response),url:url.href,status:response.status};
      }
      throw researchHttpError();
    })();
    return await Promise.race([work,aborted]);
  } catch(error) {
    if(controller.signal.aborted) throw researchHttpError('PUBLIC_RESEARCH_CANCELLED');
    if(/^PUBLIC_|^PROXY_/.test(error?.code??'')) throw error;
    throw researchHttpError();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort',abort);
    controller.signal.removeEventListener('abort',abortListener);
  }
}

export async function researchRequestJson(input,options={}) {
  const response=await researchRequestText(input,options);
  try { return JSON.parse(response.text); } catch { throw researchHttpError('PUBLIC_RESPONSE_INVALID'); }
}
