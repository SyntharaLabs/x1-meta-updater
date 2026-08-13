import test from 'node:test';
import assert from 'node:assert/strict';
import {fitInsideTokenCanvas,normalizeTokenImage,TOKEN_IMAGE_SIZE,TOKEN_IMAGE_SAFE_RATIO} from '../src/image-normalize.js';

const sourceFile=()=>new File([new Uint8Array([1,2,3])],'wide-logo.png',{type:'image/png'});

test('token-image geometry centers square, landscape, and portrait sources without cropping',()=>{
  assert.equal(TOKEN_IMAGE_SIZE,1024);assert.equal(TOKEN_IMAGE_SAFE_RATIO,.8);
  assert.deepEqual(fitInsideTokenCanvas(1000,1000),{x:102.4,y:102.4,width:819.2,height:819.2});
  assert.deepEqual(fitInsideTokenCanvas(2000,1000),{x:102.4,y:307.2,width:819.2,height:409.6});
  assert.deepEqual(fitInsideTokenCanvas(1000,2000),{x:307.2,y:102.4,width:409.6,height:819.2});
  assert.throws(()=>fitInsideTokenCanvas(0,100),/dimensions/);
});

test('normalization returns the exact centered WebP derivative used by later hashing and upload',async()=>{
  let closed=false,observed;
  const normalized=await normalizeTokenImage(sourceFile(),{
    decode:async()=>({source:{id:'decoded'},width:2000,height:1000,close(){closed=true}}),
    render:async input=>{observed=input;return new Blob([new Uint8Array([9,8,7,6])],{type:'image/webp'})},
  });
  assert.equal(normalized.name,'wide-logo-token.webp');assert.equal(normalized.type,'image/webp');assert.equal(normalized.size,4);
  assert.deepEqual(new Uint8Array(await normalized.arrayBuffer()),new Uint8Array([9,8,7,6]));
  assert.deepEqual(observed.rect,{x:102.4,y:307.2,width:819.2,height:409.6});
  assert.equal(observed.size,1024);assert.equal(observed.source.id,'decoded');assert.equal(closed,true);
});
