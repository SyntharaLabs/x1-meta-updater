import test from 'node:test';
import assert from 'node:assert/strict';
import {
  X1_NINJA_PROFILE_SOURCE,
  x1NinjaSearchUrl,
  normalizeX1NinjaSearch,
  fetchX1NinjaTokenSearch,
} from '../server/token-index.js';
import {searchCatalogEntries} from '../src/catalog.js';
import {queryTokenIndex,mergeTokenChoices,rankTokenChoices} from '../src/token-search.js';

const MINT_A='7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER';
const MINT_B='9rDt9RfTf3SnPrvKaSKLxFT9iL5VqTrRH8Yixv2fGsTt';
const XNT='So11111111111111111111111111111111111111112';

const payload={
  total:2,lastUpdated:'2026-08-05T00:00:00.000Z',
  results:[
    {baseToken:{address:MINT_A,name:'AGI',symbol:'AGI',logoUrl:'https://untrusted.example/a.png'},quoteToken:{address:XNT,name:'Wrapped XNT',symbol:'XNT'}},
    {baseToken:{address:MINT_B,name:'SKULL',symbol:'SKL'},quoteToken:{address:XNT,name:'Wrapped XNT',symbol:'XNT'}},
  ],
};

test('X1 Ninja search URL is fixed, bounded, and encoded',()=>{
  assert.equal(x1NinjaSearchUrl('AGI / token',10),'https://x1.ninja/api/search?q=AGI+%2F+token&limit=10');
  assert.throws(()=>x1NinjaSearchUrl('',10),/query/);
  assert.throws(()=>x1NinjaSearchUrl('a'.repeat(81),10),/query/);
});

test('X1 Ninja results become a deduplicated minimal token index with no URL leakage',()=>{
  const index=normalizeX1NinjaSearch(payload,'AGI');
  assert.equal(index.source,X1_NINJA_PROFILE_SOURCE);
  assert.equal(index.tokens.length,3);
  assert.deepEqual(index.tokens.map(x=>x.mint),[MINT_A,MINT_B,XNT]);
  assert.doesNotMatch(JSON.stringify(index.tokens),/https?:|logo|price|pool/i);
});

test('server search sends the required X1 Ninja profile referrer and no browser credential',async()=>{
  let observed;
  const fetchImpl=async(url,options)=>{
    observed={url,options};
    return {ok:true,json:async()=>payload};
  };
  const index=await fetchX1NinjaTokenSearch('AGI',{fetchImpl});
  assert.equal(index.tokens.length,3);
  assert.equal(observed.options.headers.Referer,X1_NINJA_PROFILE_SOURCE);
  assert.equal(observed.options.headers.Accept,'application/json');
  assert.equal('Authorization' in observed.options.headers,false);
  assert.match(observed.url,/q=AGI/);
});

test('beginner token search matches name, symbol, or canonical address and caps results',()=>{
  const tokens=[
    {mint:'Alpha1111111111111111111111111111111111111',name:'Alpha Coin',symbol:'ALPHA'},
    {mint:'Beta11111111111111111111111111111111111111',name:'Beta Network',symbol:'BETA'},
    {mint:'Alphabet1111111111111111111111111111111111',name:'Alphabet',symbol:'ABC'},
  ];
  assert.deepEqual(searchCatalogEntries(tokens,'alpha',10).map(x=>x.symbol),['ALPHA','ABC']);
  assert.deepEqual(searchCatalogEntries(tokens,'BETA',10).map(x=>x.symbol),['BETA']);
  assert.deepEqual(searchCatalogEntries(tokens,'Beta111',10).map(x=>x.symbol),['BETA']);
  assert.equal(searchCatalogEntries(tokens,'',2).length,2);
});

test('browser token search calls the same-origin proxy with an encoded query',async()=>{
  let requested='';
  const fetchImpl=async url=>{requested=url;return {ok:true,json:async()=>({tokens:[{mint:MINT_A,name:'AGI',symbol:'AGI'}]})}};
  const tokens=await queryTokenIndex('AGI / one',{fetchImpl});
  assert.equal(requested,'/api/tokens?q=AGI+%2F+one');
  assert.equal(tokens[0].mint,MINT_A);
});

test('exact duplicate symbols rank ahead of broad matches while retaining distinct addresses',()=>{
  const first={mint:'3hXZeuTkuajoByaTL6ortKXsFUSueVMC3yLQghBK7tLj',name:'X1X',symbol:'X1X'};
  const second={mint:'7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46',name:'X1X',symbol:'X1X'};
  const broad=Array.from({length:15},(_,i)=>({mint:`Broad${i}`.padEnd(44,'1'),name:`Example X1X ${i}`,symbol:`T${i}`}));
  const ranked=rankTokenChoices([...broad,second,first],'X1X');
  assert.deepEqual(ranked.slice(0,2).map(x=>x.mint),[first.mint,second.mint]);
});

test('verified local token data wins when X1 Ninja results are merged',()=>{
  const remote=[{mint:MINT_A,name:'AGI',symbol:'AGI',source:'x1-ninja'},{mint:MINT_B,name:'SKULL',symbol:'SKL'}];
  const local=[{mint:MINT_A,name:'AGI verified',symbol:'AGI',updateAuthority:'Authority111'}];
  const merged=mergeTokenChoices(remote,local);
  assert.equal(merged.length,2);
  assert.equal(merged.find(x=>x.mint===MINT_A).name,'AGI verified');
  assert.equal(merged.find(x=>x.mint===MINT_A).updateAuthority,'Authority111');
});
