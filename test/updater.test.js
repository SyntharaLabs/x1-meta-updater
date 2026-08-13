import test from 'node:test';
import assert from 'node:assert/strict';
import {TOKEN_PROGRAM_ADDRESS,TOKEN_2022_PROGRAM_ADDRESS,getUpdateTokenMetadataFieldDiscriminatorBytes} from '@solana-program/token-2022';
import {METAPLEX_TOKEN_METADATA_PROGRAM} from '../src/catalog.js';
import {X1_CONFIG,buildMetadataUpdateTransaction} from '../src/updater.js';

const TOKEN_A='7qV75Nyk7JBvYpHLTeVHP4vxcoSGAbZfekYpPg2oY2Ua';
const AUTHORITY_A='HazoHZ56ZfnRdCtUHqGaf5TovEL4kewJf5TYWYgrzUQ';
const TOKEN_B='7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46';
const AUTHORITY_B='BgTRijKVHNq1dCmn95QNp4HpoBJvQxSSW1foJtNrY6T6';
const BLOCKHASH='11111111111111111111111111111111';
const profile=(mint,updateAuthority)=>({mint,updateAuthority,tokenProgram:TOKEN_2022_PROGRAM_ADDRESS,metadataKind:'token2022-self-hosted'});
const valid={profile:profile(TOKEN_A,AUTHORITY_A),authority:AUTHORITY_A,metadataUri:'https://example.com/token-a.json',recentBlockhash:BLOCKHASH,lastValidBlockHeight:123n};

test('configuration is X1-wide with no default token, program, or authority identity',()=>{
  assert.equal(X1_CONFIG.rpcUrl,'https://rpc.mainnet.x1.xyz');assert.equal(X1_CONFIG.enabled,false);
  assert.equal('authority' in X1_CONFIG,false);assert.equal('mint' in X1_CONFIG,false);assert.equal('tokenProgram' in X1_CONFIG,false);
});

test('builder rejects disabled mode, selected-profile mismatch, wrong program, and non-HTTPS metadata',()=>{
  assert.throws(()=>buildMetadataUpdateTransaction(valid),/disabled/);
  assert.throws(()=>buildMetadataUpdateTransaction({...valid,authority:AUTHORITY_B,enabled:true}),/authority/);
  assert.throws(()=>buildMetadataUpdateTransaction({...valid,profile:{...valid.profile,tokenProgram:'11111111111111111111111111111111'},enabled:true}),/Token-2022/);
  assert.throws(()=>buildMetadataUpdateTransaction({...valid,metadataUri:'http://example.com/token.json',enabled:true}),/HTTPS/);
  assert.throws(()=>buildMetadataUpdateTransaction({...valid,metadataUri:`https://example.com/${'a'.repeat(490)}`,enabled:true}),/length/);
});

function assertExactUriUpdate(out,{mint,authority,metadataUri}){
  assert.equal(out.message.feePayer.address,authority);assert.equal(out.message.instructions.length,1);
  const ix=out.instruction;assert.equal(ix.programAddress,TOKEN_2022_PROGRAM_ADDRESS);
  assert.deepEqual(ix.accounts.map(a=>[a.address,a.role]),[[mint,1],[authority,2]]);
  const data=Buffer.from(ix.data),uri=Buffer.from(metadataUri);
  assert.deepEqual(data.subarray(0,8),Buffer.from(getUpdateTokenMetadataFieldDiscriminatorBytes()));
  assert.equal(data[8],2);assert.equal(data.readUInt32LE(9),uri.length);assert.deepEqual(data.subarray(13),uri);
  assert.equal(Object.values(out.transaction.signatures).every(value=>value===null),true);
}

test('builder emits one exact URI update for selected Token-2022 token A',()=>{
  const out=buildMetadataUpdateTransaction({...valid,enabled:true});
  assertExactUriUpdate(out,{mint:TOKEN_A,authority:AUTHORITY_A,metadataUri:valid.metadataUri});
  assert.ok(Buffer.from(out.wireTransactionBase64,'base64').length<=1232);
});

test('Token-2022 builder independently uses selected token B without token A identity leakage',()=>{
  const metadataUri='https://example.com/token-b.json';
  const out=buildMetadataUpdateTransaction({profile:profile(TOKEN_B,AUTHORITY_B),authority:AUTHORITY_B,metadataUri,recentBlockhash:BLOCKHASH,lastValidBlockHeight:456n,enabled:true});
  assertExactUriUpdate(out,{mint:TOKEN_B,authority:AUTHORITY_B,metadataUri});
  assert.notEqual(out.instruction.accounts[0].address,TOKEN_A);
});

test('builder emits one Metaplex UpdateV1 instruction for classic SPL X1X',()=>{
  const metadataAddress='7MxhaEzdGDSuLKhR9k2DXF9wAG8rPcnCczdor7GMhC1K';
  const authority='8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX';
  const metaplexProfile={mint:TOKEN_B,updateAuthority:authority,tokenProgram:TOKEN_PROGRAM_ADDRESS,metadataKind:'metaplex-v1',metadataAddress,name:'X1X',symbol:'X1X',sellerFeeBasisPoints:0,creators:{__option:'None'}};
  const metadataUri='https://example.com/x1x-new.json';
  const out=buildMetadataUpdateTransaction({profile:metaplexProfile,authority,metadataUri,recentBlockhash:BLOCKHASH,lastValidBlockHeight:789n,enabled:true});
  assert.equal(out.message.instructions.length,1);assert.equal(out.instruction.programAddress,METAPLEX_TOKEN_METADATA_PROGRAM);
  assert.deepEqual(out.instruction.accounts.map(account=>[account.address,account.role]).slice(0,9),[
    [authority,2],[METAPLEX_TOKEN_METADATA_PROGRAM,0],[METAPLEX_TOKEN_METADATA_PROGRAM,0],[TOKEN_B,0],[metadataAddress,1],
    [METAPLEX_TOKEN_METADATA_PROGRAM,0],[authority,3],['11111111111111111111111111111111',0],['Sysvar1nstructions1111111111111111111111111',0],
  ]);
  const data=Buffer.from(out.instruction.data);assert.equal(data[0],50);assert.equal(data[1],0);assert.ok(data.includes(Buffer.from(metadataUri)));
  assert.equal(Object.values(out.transaction.signatures).every(value=>value===null),true);
  assert.ok(Buffer.from(out.wireTransactionBase64,'base64').length<=1232);
  assert.throws(()=>buildMetadataUpdateTransaction({profile:{...metaplexProfile,tokenProgram:TOKEN_2022_PROGRAM_ADDRESS},authority,metadataUri,recentBlockhash:BLOCKHASH,lastValidBlockHeight:1n,enabled:true}),/classic SPL/);
  assert.throws(()=>buildMetadataUpdateTransaction({profile:metaplexProfile,authority:AUTHORITY_B,metadataUri,recentBlockhash:BLOCKHASH,lastValidBlockHeight:1n,enabled:true}),/authority/);
});

test('Metaplex builder isolates the selected mint, metadata account, and authority',()=>{
  const selected={mint:TOKEN_A,updateAuthority:AUTHORITY_A,tokenProgram:TOKEN_PROGRAM_ADDRESS,metadataKind:'metaplex-v1',metadataAddress:AUTHORITY_A,name:'BEE',symbol:'BEE',sellerFeeBasisPoints:0,creators:{__option:'None'}};
  const out=buildMetadataUpdateTransaction({profile:selected,authority:AUTHORITY_A,metadataUri:'https://example.com/bee-new.json',recentBlockhash:BLOCKHASH,lastValidBlockHeight:900n,enabled:true});
  const identities=out.instruction.accounts.map(account=>String(account.address));
  assert.ok(identities.includes(TOKEN_A));assert.ok(identities.includes(AUTHORITY_A));
  assert.equal(identities.includes(TOKEN_B),false);
  assert.equal(identities.includes('7MxhaEzdGDSuLKhR9k2DXF9wAG8rPcnCczdor7GMhC1K'),false);
});
