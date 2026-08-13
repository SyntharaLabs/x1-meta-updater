import test from 'node:test';
import assert from 'node:assert/strict';
import {getX1WalletProvider,connectX1Wallet,classifyAccountChange} from '../src/wallet.js';

const WALLET='HazoHZ56ZfnRdCtUHqGaf5TovEL4kewJf5TYWYgrzUQ';

test('selects only the injected X1 Wallet provider',()=>{
  const phantom={isPhantom:true};
  const x1={isX1Wallet:true};
  assert.equal(getX1WalletProvider({solana:phantom,x1Wallet:x1}),x1);
  assert.equal(getX1WalletProvider({solana:phantom}),null);
});

test('connects read-only to explicit X1 Mainnet and returns a canonical account',async()=>{
  const calls=[];
  const provider={
    isX1Wallet:true,
    async connect(input){calls.push(input);return {publicKey:{toBase58:()=>WALLET},chain:'x1:mainnet'};},
  };
  assert.deepEqual(await connectX1Wallet(provider),{address:WALLET,chain:'x1:mainnet'});
  assert.deepEqual(calls,[{chain:'x1:mainnet'}]);
});

test('rejects missing providers, malformed accounts, and known wrong networks',async()=>{
  await assert.rejects(()=>connectX1Wallet(null),/not found/);
  await assert.rejects(()=>connectX1Wallet({connect:async()=>({publicKey:null,chain:'x1:mainnet'})}),/account/);
  await assert.rejects(()=>connectX1Wallet({connect:async()=>({publicKey:WALLET,chain:'x1:testnet'})}),/Mainnet/);
});

test('account change preserves an unchanged authority account and clears only real changes',()=>{
  assert.deepEqual(classifyAccountChange(WALLET,WALLET),{kind:'unchanged',address:WALLET});
  assert.deepEqual(classifyAccountChange({toBase58:()=>WALLET},WALLET),{kind:'unchanged',address:WALLET});
  assert.deepEqual(classifyAccountChange(null,WALLET),{kind:'disconnected',address:null});
  const replacement='BgTRijKVHNq1dCmn95QNp4HpoBJvQxSSW1foJtNrY6T6';
  assert.deepEqual(classifyAccountChange(replacement,WALLET),{kind:'changed',address:replacement});
});
