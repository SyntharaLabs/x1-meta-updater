import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('/api/upload consumes durable authorization before any IPFS provider call',async()=>{
  const source=await readFile(new URL('../api/upload.js',import.meta.url),'utf8');
  const consume=source.indexOf('nonceStore.consume(');
  const storage=source.indexOf('createStorageFromEnvironment(');
  const upload=source.indexOf('uploadLogoAndMetadata(');
  assert.ok(source.includes("from '../server/nonce-store.js'"));
  assert.ok(consume>0,'upload route must consume the challenge nonce');
  assert.ok(storage>consume,'storage must not be initialized before nonce consumption');
  assert.ok(upload>storage,'IPFS upload must happen after nonce consumption');
});
