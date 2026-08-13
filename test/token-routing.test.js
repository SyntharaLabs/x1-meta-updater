import test from 'node:test';
import assert from 'node:assert/strict';
import {TOKEN_PROGRAM_ADDRESS,TOKEN_2022_PROGRAM_ADDRESS} from '@solana-program/token-2022';
import {classifyTokenUpdatePath,extractMintProgramOwner} from '../src/catalog.js';

test('classic SPL Token mints route to canonical Metaplex metadata verification',()=>{
  assert.equal(classifyTokenUpdatePath(TOKEN_PROGRAM_ADDRESS),'metaplex-onchain');
});

test('Token-2022 stays on its on-chain metadata path and unrelated owners fail closed',()=>{
  assert.equal(classifyTokenUpdatePath(TOKEN_2022_PROGRAM_ADDRESS),'token2022-onchain');
  assert.throws(()=>classifyTokenUpdatePath('11111111111111111111111111111111'),/not an SPL token mint/);
});

test('RPC routing accepts only initialized parsed mint accounts',()=>{
  const legacy={owner:TOKEN_PROGRAM_ADDRESS,executable:false,data:{parsed:{type:'mint',info:{isInitialized:true}}}};
  assert.equal(extractMintProgramOwner(legacy),TOKEN_PROGRAM_ADDRESS);
  assert.throws(()=>extractMintProgramOwner({...legacy,executable:true}),/executable/);
  assert.throws(()=>extractMintProgramOwner({...legacy,data:{parsed:{type:'account',info:{isInitialized:true}}}}),/not a token mint/);
  assert.throws(()=>extractMintProgramOwner({...legacy,data:{parsed:{type:'mint',info:{isInitialized:false}}}}),/not initialized/);
  assert.throws(()=>extractMintProgramOwner(null),/not found/);
});
