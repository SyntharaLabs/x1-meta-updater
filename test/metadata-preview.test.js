import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedPublicHttpsUrl,isPublicIp,verifyPublicImage} from '../server/metadata-preview.js';

test('metadata preview accepts ordinary public HTTPS URLs',()=>{
  assert.equal(checkedPublicHttpsUrl('https://moltrunner.vercel.app/x1x-metadata.json').href,'https://moltrunner.vercel.app/x1x-metadata.json');
  assert.equal(isPublicIp('8.8.8.8'),true);assert.equal(isPublicIp('2606:4700:4700::1111'),true);
});

test('metadata preview rejects credentials, redirects-by-fragment, custom ports, and private or reserved hosts',()=>{
  for(const value of [
    'http://example.com/a.json','https://user:pass@example.com/a.json','https://example.com:8443/a.json','https://example.com/a.json#x',
    'https://localhost/a.json','https://127.0.0.1/a.json','https://10.0.0.1/a.json','https://169.254.169.254/latest/meta-data',
    'https://192.168.1.1/a.json','https://[::1]/a.json','https://203.0.113.1/a.json',
  ])assert.throws(()=>checkedPublicHttpsUrl(value),/HTTPS|port|public/);
  for(const value of ['127.0.0.1','10.0.0.1','169.254.1.1','172.16.0.1','192.168.1.1','203.0.113.1','::1','fc00::1','fe80::1','2001:db8::1'])assert.equal(isPublicIp(value),false,value);
});

test('uploaded image verification retries propagation and checks exact bytes and MIME',async()=>{
  const expected=new Uint8Array([82,73,70,70,1,2,3]);
  let attempts=0,delays=0;
  const result=await verifyPublicImage({
    uri:'https://gateway.example/ipfs/bafy-image',expectedBytes:expected,expectedMime:'image/webp',attempts:3,
    loadImpl:async()=>{
      attempts+=1;
      if(attempts<3)throw new Error('Image URL returned HTTP 404');
      return {bytes:new Uint8Array(expected),mime:'image/webp'};
    },
    delayImpl:async()=>{delays+=1},
  });
  assert.equal(result.uri,'https://gateway.example/ipfs/bafy-image');
  assert.equal(result.mime,'image/webp');
  assert.equal(attempts,3);assert.equal(delays,2);

  await assert.rejects(()=>verifyPublicImage({
    uri:'https://gateway.example/ipfs/bafy-image',expectedBytes:expected,expectedMime:'image/webp',attempts:1,
    loadImpl:async()=>({bytes:new Uint8Array([9,9,9]),mime:'image/webp'}),delayImpl:async()=>{},
  }),/bytes do not match/);
  await assert.rejects(()=>verifyPublicImage({
    uri:'https://gateway.example/ipfs/bafy-image',expectedBytes:expected,expectedMime:'image/webp',attempts:1,
    loadImpl:async()=>({bytes:new Uint8Array(expected),mime:'image/png'}),delayImpl:async()=>{},
  }),/content type does not match/);
});
