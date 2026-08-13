import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from './fixtures/bee-token-2022-mint.json' with {type:'json'};
import {getMetadataAccountDataSerializer} from '@metaplex-foundation/mpl-token-metadata';
import {none,publicKey} from '@metaplex-foundation/umi';
import {
  METAPLEX_TOKEN_METADATA_PROGRAM,extractMetaplexProfile,extractToken2022Profile,
  upsertCatalogEntry,entriesForAuthority,catalogEntriesForWallet,
} from '../src/catalog.js';

const MINT=fixture.address;
const AUTHORITY='HazoHZ56ZfnRdCtUHqGaf5TovEL4kewJf5TYWYgrzUQ';

function metaplexAccount({mint,updateAuthority,isMutable=true}){
  const bytes=getMetadataAccountDataSerializer().serialize({
    updateAuthority:publicKey(updateAuthority),mint:publicKey(mint),name:'X1X',symbol:'X1X',
    uri:'https://moltrunner.vercel.app/x1x-metadata.json',sellerFeeBasisPoints:0,creators:none(),
    primarySaleHappened:false,isMutable,editionNonce:none(),tokenStandard:none(),collection:none(),uses:none(),collectionDetails:none(),programmableConfig:none(),
  });
  return {owner:METAPLEX_TOKEN_METADATA_PROGRAM,executable:false,data:[Buffer.from(bytes).toString('base64'),'base64']};
}

test('decodes a self-hosted Token-2022 mint profile from finalized account data',()=>{
  assert.deepEqual(extractToken2022Profile(fixture,MINT),{
    mint:MINT,
    tokenProgram:fixture.programAddress,
    metadataKind:'token2022-self-hosted',
    updateMethod:'token2022-onchain',
    updateAuthority:AUTHORITY,
    name:'X1BEE',
    symbol:'BEE',
    uri:fixture.data.extensions.value[1].uri,
    decimals:9,
  });
});

test('fails closed on wrong owner, uninitialized mint, pointer mismatch, metadata mismatch, or revoked authority',()=>{
  assert.throws(()=>extractToken2022Profile({...fixture,programAddress:'11111111111111111111111111111111'},MINT),/Token-2022/);
  assert.throws(()=>extractToken2022Profile({...fixture,data:{...fixture.data,isInitialized:false}},MINT),/initialized/);
  const extensions=structuredClone(fixture.data.extensions.value);
  extensions[0].metadataAddress.value='11111111111111111111111111111111';
  assert.throws(()=>extractToken2022Profile({...fixture,data:{...fixture.data,extensions:{__option:'Some',value:extensions}}},MINT),/pointer/);
  extensions[0].metadataAddress.value=MINT;extensions[1].mint='11111111111111111111111111111111';
  assert.throws(()=>extractToken2022Profile({...fixture,data:{...fixture.data,extensions:{__option:'Some',value:extensions}}},MINT),/metadata mint/);
  extensions[1].mint=MINT;extensions[1].updateAuthority={__option:'None'};
  assert.throws(()=>extractToken2022Profile({...fixture,data:{...fixture.data,extensions:{__option:'Some',value:extensions}}},MINT),/immutable/);
});

test('decodes a mutable classic SPL Metaplex profile by exact mint and authority',()=>{
  const mint='7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46';
  const metadataAddress='7MxhaEzdGDSuLKhR9k2DXF9wAG8rPcnCczdor7GMhC1K';
  const updateAuthority='8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX';
  const account=metaplexAccount({mint,updateAuthority});
  const profile=extractMetaplexProfile(account,mint,metadataAddress);
  assert.equal(profile.metadataKind,'metaplex-v1');assert.equal(profile.updateMethod,'metaplex-onchain');
  assert.equal(profile.mint,mint);assert.equal(profile.metadataAddress,metadataAddress);
  assert.equal(profile.updateAuthority,updateAuthority);assert.equal(profile.name,'X1X');assert.equal(profile.symbol,'X1X');
  assert.throws(()=>extractMetaplexProfile({...account,owner:'11111111111111111111111111111111'},mint,metadataAddress),/wrong owner/);
  assert.throws(()=>extractMetaplexProfile(null,mint,metadataAddress),/not found/);
  assert.throws(()=>extractMetaplexProfile(metaplexAccount({mint,updateAuthority,isMutable:false}),mint,metadataAddress),/immutable/);
});

test('indexes searched mints by canonical mint and filters the dropdown by live authority',()=>{
  const bee=extractToken2022Profile(fixture,MINT);
  const other={...bee,mint:'11111111111111111111111111111111',name:'Other',symbol:'OTHER',updateAuthority:'AnotherAuthority111111111111111111111111111'};
  let catalog=upsertCatalogEntry([],bee);
  catalog=upsertCatalogEntry(catalog,other);
  catalog=upsertCatalogEntry(catalog,{...bee,name:'X1 BEES'});
  assert.equal(catalog.length,2);
  assert.equal(catalog.find(entry=>entry.mint===MINT).name,'X1 BEES');
  assert.deepEqual(entriesForAuthority(catalog,AUTHORITY).map(entry=>entry.mint),[MINT]);
});

test('connected-wallet catalog keeps every token visible and marks only authority matches',()=>{
  const bee=extractToken2022Profile(fixture,MINT);
  const other={...bee,mint:'11111111111111111111111111111111',name:'Other',symbol:'OTHER',updateAuthority:'AnotherAuthority111111111111111111111111111'};
  const entries=catalogEntriesForWallet([other,bee],AUTHORITY);
  assert.equal(entries.length,2);
  assert.deepEqual(entries.map(entry=>[entry.mint,entry.authorized]),[[MINT,true],[other.mint,false]]);
});
