import { deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { releaseFiles, root } from './release-files.js';
import { buildDelivery } from './build-delivery.js';

await buildDelivery();
const check=spawnSync(process.execPath,['scripts/check.js'],{cwd:root,stdio:'inherit'});
if(check.status!==0) process.exit(check.status||1);
const files=await releaseFiles();
const manifest={product:'研见',version:'1.0.0',createdAt:new Date().toISOString(),files:files.map(file=>({path:file.name,bytes:file.bytes.length,sha256:createHash('sha256').update(file.bytes).digest('hex')}))};
files.push({name:'SOURCE-MANIFEST.json',bytes:Buffer.from(JSON.stringify(manifest,null,2))});

const table=Array.from({length:256},(_,value)=>{let crc=value;for(let bit=0;bit<8;bit++) crc=(crc&1)?0xedb88320^(crc>>>1):crc>>>1;return crc>>>0;});
function crc32(bytes) { let crc=0xffffffff; for(const byte of bytes) crc=table[(crc^byte)&255]^(crc>>>8); return (crc^0xffffffff)>>>0; }
const now=new Date();
const dosTime=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
const dosDate=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
const local=[],central=[];let offset=0;
for(const file of files) {
  const name=Buffer.from('yanjian-source/'+file.name),compressed=deflateRawSync(file.bytes),crc=crc32(file.bytes);
  const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(8,8);
  header.writeUInt16LE(dosTime,10);header.writeUInt16LE(dosDate,12);header.writeUInt32LE(crc,14);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(file.bytes.length,22);header.writeUInt16LE(name.length,26);
  local.push(header,name,compressed);
  const directory=Buffer.alloc(46);directory.writeUInt32LE(0x02014b50,0);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);directory.writeUInt16LE(0x800,8);directory.writeUInt16LE(8,10);
  directory.writeUInt16LE(dosTime,12);directory.writeUInt16LE(dosDate,14);directory.writeUInt32LE(crc,16);directory.writeUInt32LE(compressed.length,20);directory.writeUInt32LE(file.bytes.length,24);directory.writeUInt16LE(name.length,28);directory.writeUInt32LE(offset,42);
  central.push(directory,name);offset+=header.length+name.length+compressed.length;
}
const directoryBytes=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directoryBytes.length,12);end.writeUInt32LE(offset,16);
const zip=Buffer.concat([...local,directoryBytes,end]);
const out=path.join(root,'release');await mkdir(out,{recursive:true});
const name=`yanjian-source-${new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')}.zip`;
await writeFile(path.join(out,name),zip,{flag:'wx'});
console.log(JSON.stringify({file:path.join(out,name),files:files.length,bytes:zip.length,sha256:createHash('sha256').update(zip).digest('hex')}));
