import {createHash} from 'node:crypto';
import {readdir,readFile,lstat,writeFile} from 'node:fs/promises';
import {join,relative,sep} from 'node:path';

const root=new URL('../dist/',import.meta.url).pathname;
async function files(dir=root){
  const out=[];
  for(const name of (await readdir(dir)).sort((a,b)=>Buffer.from(a).compare(Buffer.from(b)))){
    const path=join(dir,name),stat=await lstat(path);
    if(stat.isSymbolicLink())throw new Error(`symlink rejected: ${path}`);
    if(stat.isDirectory())out.push(...await files(path));
    else if(stat.isFile()&&name!=='preview-manifest.json')out.push(path);
  }
  return out;
}
const paths=(await files()).sort((a,b)=>Buffer.from(relative(root,a)).compare(Buffer.from(relative(root,b))));
const chunks=[Buffer.from('x1-meta-onchain-candidate-tree-v3\0')];
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(n));return b};
const entries=[];let total=0;
chunks.push(u32(paths.length));
for(const path of paths){
  const rel=relative(root,path).split(sep).join('/'),name=Buffer.from(rel),bytes=await readFile(path);
  total+=bytes.length;entries.push({path:rel,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  chunks.push(u32(name.length),name,u64(bytes.length),bytes);
}
chunks.splice(2,0,u64(total));
const manifest={schema:'x1-meta-onchain-candidate-manifest-v3',treeSha256:createHash('sha256').update(Buffer.concat(chunks)).digest('hex'),fileCount:entries.length,totalBytes:total,safety:{tokenDiscoveryViaX1Ninja:true,finalizedAuthorityReads:true,transactionSigningEnabled:true,broadcastEnabled:true,offchainProfileSubmissionDisabled:true,tokenTransferInstructionAbsent:true,crossOriginConnectionsRestricted:true},files:entries};
await writeFile(join(root,'preview-manifest.json'),`${JSON.stringify(manifest,null,2)}\n`);
console.log(`preview tree ${manifest.treeSha256} (${manifest.fileCount} files, ${manifest.totalBytes} bytes)`);
