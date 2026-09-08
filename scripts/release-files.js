import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function releaseFiles() {
  const files=['00_从这里开始.html','01_启动原型.bat','02_完整产品方案与评估.md','README.md','package.json','start.bat','THIRD_PARTY_NOTICES.md','.env.example','.gitignore'];
  async function visit(relative) {
    for(const entry of await readdir(path.join(root,relative),{withFileTypes:true})) {
      if(entry.isSymbolicLink()) throw new Error('Symlinks are not permitted in the release');
      const name=relative+'/'+entry.name;
      if(name==='docs/plans') continue;
      if(entry.isDirectory()) await visit(name);
      else if(entry.isFile() && /\.(?:js|json|html|css|md)$/i.test(name)) files.push(name);
    }
  }
  for(const dir of ['public','server','tests','scripts','docs']) await visit(dir);
  return Promise.all(files.sort().map(async name=>({name,bytes:await readFile(path.join(root,name))})));
}
