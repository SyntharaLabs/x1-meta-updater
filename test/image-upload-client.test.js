import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {checkedImageFile,imageSha256,verifyAuthorityAndUpload} from '../src/image-upload.js';

const wallet='8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX';
const mint='7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46';
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
const file=()=>new File([bytes],'x1x.png',{type:'image/png'});
const jsonResponse=(body,ok=true)=>({ok,json:async()=>body});

test('browser image validation and SHA-256 are exact and bounded',async()=>{
  const image=file();assert.equal(checkedImageFile(image),image);
  assert.equal(await imageSha256(image),createHash('sha256').update(bytes).digest('hex'));
  assert.throws(()=>checkedImageFile(new File([bytes],'x.svg',{type:'image/svg+xml'})),/PNG/);
  assert.throws(()=>checkedImageFile(new File([new Uint8Array(1_000_001)],'large.png',{type:'image/png'})),/1 MB/);
});

test('browser signs the exact challenge and uploads the exact selected bytes',async()=>{
  const calls=[];let signed;
  const message=new TextEncoder().encode('X1 Meta Updater logo upload\nexact challenge');
  const fetchImpl=async(url,init)=>{
    const body=JSON.parse(init.body);calls.push({url,body});
    if(url==='/api/challenge')return jsonResponse({token:'bound-token',messageBase64:Buffer.from(message).toString('base64'),expiresAt:99,mint,authority:wallet});
    return jsonResponse({mint,authority:wallet,imageUri:'https://gateway.example/ipfs/bafy-image',metadataUri:'https://gateway.example/ipfs/bafy-metadata'});
  };
  const provider={signMessage:async value=>{signed=new Uint8Array(value);return {signature:new Uint8Array(64).fill(9)}}};
  const result=await verifyAuthorityAndUpload({provider,wallet,mint,file:file(),fetchImpl});
  assert.deepEqual(signed,message);assert.equal(result.metadataUri,'https://gateway.example/ipfs/bafy-metadata');
  assert.deepEqual(calls.map(call=>call.url),['/api/challenge','/api/upload']);
  assert.equal(calls[0].body.wallet,wallet);assert.equal(calls[0].body.mint,mint);
  assert.equal(calls[0].body.imageSha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal(calls[1].body.token,'bound-token');assert.equal(calls[1].body.imageBase64,Buffer.from(bytes).toString('base64'));
  assert.equal(calls[1].body.signatureBase64,Buffer.from(new Uint8Array(64).fill(9)).toString('base64'));
});

test('browser rejects a challenge or upload receipt for another authority',async()=>{
  const wrong='BgTRijKVHNq1dCmn95QNp4HpoBJvQxSSW1foJtNrY6T6';
  const fetchImpl=async()=>jsonResponse({token:'x',messageBase64:Buffer.from('x').toString('base64'),mint,authority:wrong});
  await assert.rejects(verifyAuthorityAndUpload({provider:{signMessage:async()=>new Uint8Array(64)},wallet,mint,file:file(),fetchImpl}),/wrong token or authority/);
});
