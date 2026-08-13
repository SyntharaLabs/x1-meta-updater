import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),text=p=>readFile(new URL(p,root),'utf8');

test('hosted candidate publishes only the current four API entrypoints',async()=>{
  const ignored=await text('.vercelignore');
  for(const endpoint of ['/api/profile-update.js','/api/profile-eligibility.js','/api/profile-reference.js'])assert.match(ignored,new RegExp(`^${endpoint.replaceAll('.','\\.')}$$`,'m'));
});

test('hosted candidate permits X1 RPC while preserving clickjacking protections',async()=>{
  const config=JSON.parse(await text('vercel.json'));
  const headers=config.headers[0].headers;
  const csp=headers.find(x=>x.key==='Content-Security-Policy').value;
  assert.match(csp,/connect-src 'self' https:\/\/rpc\.mainnet\.x1\.xyz/);assert.match(csp,/frame-ancestors 'none'/);
  assert.equal(config.outputDirectory,'dist');
});

test('manifest emitter truthfully records the on-chain transaction candidate',async()=>{
  const source=await text('scripts/emit-preview-manifest.mjs');
  assert.match(source,/x1-meta-onchain-candidate-tree-v3/);
  assert.match(source,/writeUInt32BE/);assert.match(source,/writeBigUInt64BE/);
  assert.match(source,/tokenDiscoveryViaX1Ninja:true/);assert.match(source,/finalizedAuthorityReads:true/);
  assert.match(source,/transactionSigningEnabled:true/);assert.match(source,/broadcastEnabled:true/);
  assert.match(source,/offchainProfileSubmissionDisabled:true/);assert.match(source,/tokenTransferInstructionAbsent:true/);
});
