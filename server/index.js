import {createServer} from 'node:http';
import {readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validateInput} from '../public/core/index.js';
import {getConfig,publicStatus} from './config.js';
import {runResearch} from './research-service.js';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),PUBLIC=path.join(ROOT,'public');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
const CSP="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function readJson(req){if(!String(req.headers['content-type']||'').startsWith('application/json'))throw new Error('JSON_REQUIRED');let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>120000)throw new Error('BODY_TOO_LARGE');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
function sameOrigin(req){if(!req.headers.origin)return true;try{return new URL(req.headers.origin).host===req.headers.host;}catch{return false;}}
export function createResearchServer(options={}){
  const config=options.config??getConfig();let active=0;
  return createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',CSP);
    try{
      const url=new URL(req.url,'http://localhost'),host=new URL(`http://${req.headers.host||'invalid'}`).hostname;
      const hosts=new Set(['localhost','127.0.0.1','[::1]',...(config.host!=='0.0.0.0'?[config.host]:[])]);
      if(!hosts.has(host)||!sameOrigin(req))return send(res,403,{error:'不接受该主机或其他站点发起的请求。',code:'FORBIDDEN_ORIGIN'});
      if(req.method==='GET'&&url.pathname==='/api/status')return send(res,200,publicStatus(config));
      if(req.method==='POST'&&url.pathname==='/api/research'){
        let input;try{input=validateInput(await readJson(req));}catch{return send(res,400,{error:'问题或请求格式不正确，请缩短输入后重试。',code:'INVALID_INPUT'});}
        if(active>=3)return send(res,429,{error:'正在处理其他研究，请稍后再试。',code:'BUSY'});
        active++;const controller=new AbortController(),cancel=()=>{if(!res.writableEnded)controller.abort();};res.once('close',cancel);
        try{return send(res,200,await runResearch(input,config,options,controller.signal));}
        catch{if(!res.destroyed)return send(res,502,{error:'本次研究未完成，没有用其他公司的资料替代。请重试。',code:'RESEARCH_UNAVAILABLE'});}
        finally{active--;res.off('close',cancel);}
      }
      if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'不支持此操作。',code:'METHOD_NOT_ALLOWED'});
      const pathname=decodeURIComponent(url.pathname);
      if(pathname.includes('\\')||pathname.includes('\0')||pathname.split('/').some(part=>part.startsWith('.')))return send(res,403,{error:'文件不可访问。',code:'FORBIDDEN'});
      const filePath=path.resolve(PUBLIC,'.'+(pathname==='/'?'/index.html':pathname));
      if(!filePath.startsWith(PUBLIC+path.sep))return send(res,403,{error:'文件不可访问。',code:'FORBIDDEN'});
      const resolved=await realpath(filePath);
      if(!resolved.startsWith(PUBLIC+path.sep)||!TYPES[path.extname(resolved)])return send(res,404,{error:'未找到页面。',code:'NOT_FOUND'});
      const body=await readFile(resolved);res.writeHead(200,{'Content-Type':TYPES[path.extname(resolved)],'Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:body);
    }catch{send(res,404,{error:'未找到页面。',code:'NOT_FOUND'});}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const config=getConfig();if(!Number.isInteger(config.port)||config.port<1||config.port>65535)throw new Error('PORT must be 1–65535');
  const server=createResearchServer({config});server.requestTimeout=100000;
  server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`端口 ${config.port} 已被占用；请设置其他 PORT。`:'服务启动失败。');process.exitCode=1;});
  server.listen(config.port,config.host,()=>console.log(`研见已启动：http://${config.host}:${config.port}\n统一交付说明：http://${config.host}:${config.port}/review.html\n自由研究：${config.modelConfigured?'真实模型已配置，待请求验证':'公开资料预览；配置模型后可生成分析'}。`));
}
