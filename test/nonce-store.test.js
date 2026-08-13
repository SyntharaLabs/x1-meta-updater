import test from 'node:test';
import assert from 'node:assert/strict';
import {createNonceStoreFromEnvironment} from '../server/nonce-store.js';

const baseEnv={
  UPSTASH_REDIS_REST_URL:'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN:'secret-token',
};

test('durable nonce store atomically consumes a challenge nonce once',async()=>{
  const requests=[];
  const fetchImpl=async(url,init)=>{
    requests.push({url:String(url),init});
    return {ok:true,json:async()=>({result:requests.length===1?'OK':null})};
  };
  const store=createNonceStoreFromEnvironment({env:baseEnv,fetchImpl});
  await store.consume({nonce:'AQIDBAUGBwgJCgsMDQ4PEA',expiresAt:70_000,now:10_000});
  await assert.rejects(
    store.consume({nonce:'AQIDBAUGBwgJCgsMDQ4PEA',expiresAt:70_000,now:10_001}),
    /already used/,
  );
  assert.equal(requests.length,2);
  assert.equal(requests[0].url,'https://example.upstash.io/set/x1-meta-updater%3Anonce%3AAQIDBAUGBwgJCgsMDQ4PEA/1/PX/60000/NX');
  assert.equal(requests[0].init.headers.Authorization,'Bearer secret-token');
});

test('durable nonce store fails closed for missing configuration, bad nonce, and expired challenge',async()=>{
  assert.throws(()=>createNonceStoreFromEnvironment({env:{}}),/nonce store is not configured/);
  const store=createNonceStoreFromEnvironment({env:baseEnv,fetchImpl:async()=>({ok:true,json:async()=>({result:'OK'})})});
  await assert.rejects(store.consume({nonce:'bad',expiresAt:70_000,now:10_000}),/nonce invalid/);
  await assert.rejects(store.consume({nonce:'AQIDBAUGBwgJCgsMDQ4PEA',expiresAt:10_000,now:10_001}),/expired/);
});

test('durable nonce store accepts Vercel KV environment names',async()=>{
  const store=createNonceStoreFromEnvironment({
    env:{KV_REST_API_URL:baseEnv.UPSTASH_REDIS_REST_URL,KV_REST_API_TOKEN:baseEnv.UPSTASH_REDIS_REST_TOKEN},
    fetchImpl:async()=>({ok:true,json:async()=>({result:'OK'})}),
  });
  await store.consume({nonce:'AQIDBAUGBwgJCgsMDQ4PEA',expiresAt:70_000,now:10_000});
});

test('durable nonce store fails closed on provider errors',async()=>{
  const store=createNonceStoreFromEnvironment({env:baseEnv,fetchImpl:async()=>({ok:false,status:503,json:async()=>({})})});
  await assert.rejects(store.consume({nonce:'AQIDBAUGBwgJCgsMDQ4PEA',expiresAt:70_000,now:10_000}),/nonce store unavailable/);
});
