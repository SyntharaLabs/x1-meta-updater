import test from 'node:test';
import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519.js';
import {getAddressDecoder} from '@solana/kit';
import {issueUploadChallenge,verifyUploadAuthorization} from '../server/auth.js';
import {validateLogo} from '../server/storage.js';
import {uploadLogoAndMetadata} from '../server/pinata.js';

const secret='test-secret-that-is-at-least-32-bytes-long';
const privateKey=new Uint8Array(32).fill(7);
const wallet=String(getAddressDecoder().decode(ed25519.getPublicKey(privateKey)));
const mint='7qV75Nyk7JBvYpHLTeVHP4vxcoSGAbZfekYpPg2oY2Ua';
const imageSha256='a'.repeat(64);
const origin='https://preview.example';

test('upload challenge binds wallet, mint, image hash, origin and expiry to a valid signature',()=>{
  const challenge=issueUploadChallenge({wallet,mint,imageSha256,origin,secret,now:1_000,nonceBytes:new Uint8Array(16).fill(3)});
  const signature=ed25519.sign(challenge.messageBytes,privateKey);
  const verified=verifyUploadAuthorization({token:challenge.token,signatureBase64:Buffer.from(signature).toString('base64'),secret,origin,now:1_001});
  assert.equal(verified.wallet,wallet);assert.equal(verified.mint,mint);assert.equal(verified.imageSha256,imageSha256);
  assert.throws(()=>verifyUploadAuthorization({token:`${challenge.token}x`,signatureBase64:Buffer.from(signature).toString('base64'),secret,origin,now:1_001}),/token/);
  assert.throws(()=>verifyUploadAuthorization({token:challenge.token,signatureBase64:Buffer.from(signature).toString('base64'),secret,origin:'https://other.example',now:1_001}),/origin/);
  assert.throws(()=>verifyUploadAuthorization({token:challenge.token,signatureBase64:Buffer.from(signature).toString('base64'),secret,origin,now:challenge.expiresAt+1}),/expired/);
});

test('logo validation accepts bounded PNG/JPEG/WebP only',()=>{
  assert.deepEqual(validateLogo({bytes:new Uint8Array([1,2,3]),mime:'image/png',name:'logo.png'}),{bytes:new Uint8Array([1,2,3]),mime:'image/png',name:'logo.png'});
  assert.throws(()=>validateLogo({bytes:new Uint8Array(),mime:'image/png',name:'logo.png'}),/empty/);
  assert.throws(()=>validateLogo({bytes:new Uint8Array([1]),mime:'image/svg+xml',name:'logo.svg'}),/type/);
  assert.throws(()=>validateLogo({bytes:new Uint8Array(1_000_001),mime:'image/png',name:'logo.png'}),/large/);
});

test('uploads image and preserves every existing metadata field except image',async()=>{
  const requests=[];
  const fetchImpl=async(url,init)=>{
    requests.push({url,init,network:init.body.get('network'),file:init.body.get('file')});
    return {ok:true,json:async()=>({data:{cid:requests.length===1?'bafybeigdyrzt5abcde234567':'bafybeihk2wxyzabcde234567'}})};
  };
  const currentMetadata={
    name:'X1BEE',symbol:'BEE',description:'The existing description',image:'https://old.example/bee.png',
    external_url:'https://x1bees.example',seller_fee_basis_points:250,
    attributes:[{trait_type:'Hive',value:'Genesis'}],
    properties:{mint,files:[{uri:'https://old.example/bee.png',type:'image/png'}],category:'image'},
  };
  const untouched=structuredClone(currentMetadata);
  const result=await uploadLogoAndMetadata({
    image:{bytes:new Uint8Array([1,2,3]),mime:'image/png',name:'bee.png'},
    profile:{mint,name:'X1BEE',symbol:'BEE'},currentMetadata,jwt:'server-secret-jwt',gatewayBase:'https://gateway.example/ipfs/',fetchImpl,
  });
  assert.equal(requests.length,2);
  for(const request of requests){assert.equal(request.url,'https://uploads.pinata.cloud/v3/files');assert.equal(request.init.headers.Authorization,'Bearer server-secret-jwt');assert.equal(request.network,'public')}
  assert.equal(result.imageUri,'https://gateway.example/ipfs/bafybeigdyrzt5abcde234567');
  assert.equal(result.metadataUri,'https://gateway.example/ipfs/bafybeihk2wxyzabcde234567');
  assert.equal(result.imageCid,'bafybeigdyrzt5abcde234567');assert.equal(result.metadataCid,'bafybeihk2wxyzabcde234567');
  const metadata=JSON.parse(await requests[1].file.text());
  assert.deepEqual(metadata,{...currentMetadata,image:'https://gateway.example/ipfs/bafybeigdyrzt5abcde234567'});
  assert.deepEqual(currentMetadata,untouched);
});
