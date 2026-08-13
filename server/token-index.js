import {address} from '@solana/kit';

export const X1_NINJA_PROFILE_SOURCE='https://x1.ninja/profile/submit';
export const X1_NINJA_SEARCH_ENDPOINT='https://x1.ninja/api/search';
export const TOKEN_SEARCH_SCHEMA='x1-ninja-token-search-v1';

function safeQuery(query){
  const value=String(query||'').trim();
  if(!value||value.length>80||/[\u0000-\u001f\u007f]/.test(value))throw new Error('token search query is invalid');
  return value;
}

function safeLabel(value,max){
  const text=String(value||'').trim();
  if(!text||text.length>max||/[\u0000-\u001f\u007f]|https?:\/\/|javascript:/i.test(text))throw new Error('unsafe token label');
  return text;
}

export function x1NinjaSearchUrl(query,limit=20){
  const q=safeQuery(query);
  const cap=Math.max(1,Math.min(25,Number(limit)||20));
  const url=new URL(X1_NINJA_SEARCH_ENDPOINT);
  url.searchParams.set('q',q);
  url.searchParams.set('limit',String(cap));
  return url.href;
}

function tokenEntry(token){
  return Object.freeze({
    mint:String(address(String(token?.address||''))),
    name:safeLabel(token?.name,64),
    symbol:safeLabel(token?.symbol,20),
    source:'x1-ninja',
  });
}

export function normalizeX1NinjaSearch(payload,query){
  const byMint=new Map();
  for(const result of Array.isArray(payload?.results)?payload.results:[]){
    for(const token of [result?.baseToken,result?.quoteToken]){
      try{const entry=tokenEntry(token);byMint.set(entry.mint,entry)}catch{}
    }
  }
  const tokens=[...byMint.values()].sort((a,b)=>a.mint.localeCompare(b.mint));
  const timestamp=new Date(payload?.lastUpdated);
  return Object.freeze({
    schema:TOKEN_SEARCH_SCHEMA,
    source:X1_NINJA_PROFILE_SOURCE,
    query:safeQuery(query),
    updatedAt:Number.isNaN(timestamp.getTime())?null:timestamp.toISOString(),
    count:tokens.length,
    tokens,
  });
}

export async function fetchX1NinjaTokenSearch(query,{fetchImpl=globalThis.fetch,signal,limit=20}={}){
  if(typeof fetchImpl!=='function')throw new Error('fetch unavailable');
  const response=await fetchImpl(x1NinjaSearchUrl(query,limit),{
    method:'GET',
    headers:{
      Accept:'application/json',
      Referer:X1_NINJA_PROFILE_SOURCE,
      'User-Agent':'X1-Meta-Updater/1.0',
    },
    signal:signal||AbortSignal.timeout(8_000),
  });
  if(!response.ok)throw new Error(`X1 Ninja returned ${response.status}`);
  return normalizeX1NinjaSearch(await response.json(),query);
}
