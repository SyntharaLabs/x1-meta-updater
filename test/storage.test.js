import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  createKuboStorage,
  createLighthouseStorage,
  createPinataStorage,
  createStorageFromEnvironment,
  uploadLogoAndMetadata,
} from '../server/storage.js';

const image={bytes:new Uint8Array([1,2,3]),mime:'image/png',name:'logo.png'};
const profile={mint:'7qV75Nyk7JBvYpHLTeVHP4vxcoSGAbZfekYpPg2oY2Ua',name:'X1BEE',symbol:'BEE'};
const currentMetadata={
  name:'X1BEE',symbol:'BEE',description:'Keep me',image:'https://old.example/logo.png',
  external_url:'https://x1bees.example',attributes:[{trait_type:'Hive',value:'Genesis'}],
  properties:{files:[{uri:'https://old.example/logo.png',type:'image/png'}],category:'image'},
};
const imageCid='bafybeigdyrzt5abcde234567';
const metadataCid='bafybeihk2wxyzabcde234567';

test('provider-neutral upload preserves every metadata field except image',async()=>{
  const puts=[];
  const storage={
    gatewayBase:'https://gateway.example/ipfs/',
    async put(file){puts.push(file);return {cid:puts.length===1?imageCid:metadataCid}}
  };
  const untouched=structuredClone(currentMetadata);
  const result=await uploadLogoAndMetadata({image,profile,currentMetadata,storage});
  assert.equal(puts.length,2);
  assert.deepEqual(puts[0],{bytes:new Uint8Array([1,2,3]),mime:'image/png',name:'logo.png'});
  const storedJson=JSON.parse(new TextDecoder().decode(puts[1].bytes));
  assert.deepEqual(storedJson,{...currentMetadata,image:`https://gateway.example/ipfs/${imageCid}`});
  assert.deepEqual(currentMetadata,untouched);
  assert.equal(result.imageCid,imageCid);
  assert.equal(result.metadataCid,metadataCid);
  assert.equal(result.metadataUri,`https://gateway.example/ipfs/${metadataCid}`);
});

test('untrusted token symbols cannot create an invalid storage filename',async()=>{
  const puts=[];
  const storage={
    gatewayBase:'https://gateway.example/ipfs/',
    async put(file){puts.push(file);return {cid:puts.length===1?imageCid:metadataCid}},
  };
  await uploadLogoAndMetadata({image,profile:{...profile,symbol:'BEE / <script>'},currentMetadata,storage});
  assert.match(puts[1].name,/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
  assert.doesNotMatch(puts[1].name,/[<>/\\\s]/);
});

test('Kubo adapter sends a pinned CIDv1 multipart add request',async()=>{
  const calls=[];
  const fetchImpl=async(url,init)=>{
    calls.push({url,init,file:init.body.get('file')});
    return {ok:true,text:async()=>JSON.stringify({Name:'logo.png',Hash:imageCid,Size:'3'})};
  };
  const storage=createKuboStorage({
    apiUrl:'http://127.0.0.1:5001/api/v0/add',gatewayBase:'https://ipfs.example/ipfs/',fetchImpl,
  });
  const result=await storage.put(image);
  assert.deepEqual(result,{cid:imageCid});
  assert.equal(calls.length,1);
  const request=new URL(calls[0].url);
  assert.equal(request.origin,'http://127.0.0.1:5001');
  assert.equal(request.pathname,'/api/v0/add');
  assert.equal(request.searchParams.get('cid-version'),'1');
  assert.equal(request.searchParams.get('pin'),'true');
  assert.equal(calls[0].init.method,'POST');
  assert.equal(calls[0].file.name,'logo.png');
  assert.equal(calls[0].file.type,'image/png');
});

test('Lighthouse adapter keeps its API key server-side and preserves filename and MIME',async()=>{
  const calls=[];
  const fetchImpl=async(url,init)=>{
    calls.push({url,init,file:init.body.get('file')});
    return {ok:true,text:async()=>JSON.stringify({Name:'logo.png',Hash:imageCid,Size:'3'})};
  };
  const storage=createLighthouseStorage({
    apiKey:'lighthouse-server-secret',gatewayBase:'https://dedicated.example/ipfs/',storageType:'lifetime',fetchImpl,
  });
  const result=await storage.put(image);
  assert.deepEqual(result,{cid:imageCid});
  assert.equal(calls.length,1);
  const request=new URL(calls[0].url);
  assert.equal(request.origin,'https://upload.lighthouse.storage');
  assert.equal(request.pathname,'/api/v0/add');
  assert.equal(request.searchParams.get('cid-version'),'1');
  assert.equal(calls[0].init.headers.Authorization,'Bearer lighthouse-server-secret');
  assert.equal(calls[0].init.headers['X-Storage-Type'],'lifetime');
  assert.equal(calls[0].file.name,'logo.png');
  assert.equal(calls[0].file.type,'image/png');
  assert.deepEqual(new Uint8Array(await calls[0].file.arrayBuffer()),image.bytes);
});

test('Pinata adapter keeps its JWT server-side and uploads on the public network',async()=>{
  const calls=[];
  const fetchImpl=async(url,init)=>{
    calls.push({url,init,file:init.body.get('file'),network:init.body.get('network')});
    return {ok:true,text:async()=>JSON.stringify({data:{cid:imageCid}})};
  };
  const storage=createPinataStorage({jwt:'pinata-server-secret-token',gatewayBase:'https://gateway.pinata.cloud/ipfs/',fetchImpl});
  assert.deepEqual(await storage.put(image),{cid:imageCid});
  assert.equal(calls[0].url,'https://uploads.pinata.cloud/v3/files');
  assert.equal(calls[0].init.headers.Authorization,'Bearer pinata-server-secret-token');
  assert.equal(calls[0].network,'public');
  assert.equal(calls[0].file.name,'logo.png');
});

test('deployment environment selects storage, never browser input',()=>{
  const kubo=createStorageFromEnvironment({env:{
    IPFS_STORAGE_PROVIDER:'kubo',KUBO_API_URL:'http://127.0.0.1:5001/api/v0/add',IPFS_GATEWAY_BASE:'https://ipfs.example/ipfs/',
  },fetchImpl:async()=>{throw new Error('not called')}});
  assert.equal(kubo.provider,'kubo');
  assert.equal(kubo.gatewayBase,'https://ipfs.example/ipfs/');

  const lighthouse=createStorageFromEnvironment({env:{
    IPFS_STORAGE_PROVIDER:'lighthouse',LIGHTHOUSE_API_KEY:'server-key',LIGHTHOUSE_STORAGE_TYPE:'annual',IPFS_GATEWAY_BASE:'https://dedicated.example/ipfs/',
  },fetchImpl:async()=>{throw new Error('not called')}});
  assert.equal(lighthouse.provider,'lighthouse');

  const pinata=createStorageFromEnvironment({env:{
    IPFS_STORAGE_PROVIDER:'pinata',PINATA_JWT:'pinata-server-secret-token',IPFS_GATEWAY_BASE:'https://gateway.pinata.cloud/ipfs/',
  },fetchImpl:async()=>{throw new Error('not called')}});
  assert.equal(pinata.provider,'pinata');
  assert.equal(pinata.gatewayBase,'https://gateway.pinata.cloud/ipfs/');
  assert.throws(()=>createStorageFromEnvironment({env:{IPFS_STORAGE_PROVIDER:'browser-choice'}}),/storage provider is not supported/);
});

test('deployment rejects a gateway belonging to a different storage provider',()=>{
  assert.throws(()=>createStorageFromEnvironment({env:{
    IPFS_STORAGE_PROVIDER:'lighthouse',LIGHTHOUSE_API_KEY:'server-key',
    IPFS_GATEWAY_BASE:'https://gateway.pinata.cloud/ipfs/',
  }}),/does not match the lighthouse storage provider/);
  assert.throws(()=>createStorageFromEnvironment({env:{
    IPFS_STORAGE_PROVIDER:'pinata',PINATA_JWT:'pinata-server-secret-token',
    IPFS_GATEWAY_BASE:'https://gateway.lighthouse.storage/ipfs/',
  }}),/does not match the pinata storage provider/);
});

test('/api/upload selects storage from server environment, not browser input',async()=>{
  const source=await readFile(new URL('../api/upload.js',import.meta.url),'utf8');
  assert.match(source,/createStorageFromEnvironment\(\{env:process\.env\}\)/);
  assert.match(source,/uploadLogoAndMetadata\(\{[\s\S]*storage/);
  assert.doesNotMatch(source,/body\.(?:provider|storageProvider)/);
  assert.doesNotMatch(source,/PINATA_JWT|PINATA_GATEWAY_BASE|server\/pinata/);
});
