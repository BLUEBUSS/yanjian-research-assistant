import { spawnSync } from 'node:child_process';
import { releaseFiles, root } from './release-files.js';
const files=await releaseFiles();
const forbiddenBrands=[[97,110,116,108,121,115,116],[97,110,108,121,115,116]].map(chars=>String.fromCharCode(...chars));
const errors=[];
for(const {name,bytes} of files) {
  const text=bytes.toString('utf8');
  if(forbiddenBrands.some(brand=>(name+'\n'+text).toLowerCase().includes(brand))) errors.push(`${name}: forbidden original brand`);
  if(/[A-Z]:[\\/]Users[\\/][^\s]+/i.test(text)) errors.push(`${name}: private user path`);
  if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) errors.push(`${name}: private key material`);
  if(/^[ \t]*(?:MODEL_API_KEY|EODHD_API_TOKEN)[ \t]*=[ \t]*[^\s]/m.test(text) && name!== 'README.md') errors.push(`${name}: nonempty credential assignment`);
  if(/\.(?:js|css|html)$/i.test(name) && text.split(/\r?\n/).length>700) errors.push(`${name}: over 700 lines`);
  if(name.endsWith('.js')) {
    const result=spawnSync(process.execPath,['--check',name],{cwd:root,encoding:'utf8'});
    if(result.status!==0) errors.push(`${name}: syntax failure`);
  }
}
if(errors.length) { console.error(errors.join('\n')); process.exitCode=1; }
else console.log(`PASS: ${files.length} allowlisted files; JavaScript syntax, line limits, branding, private-path and credential-pattern checks.`);
