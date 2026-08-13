import test from 'node:test';
import assert from 'node:assert/strict';
import {safeUrlText} from '../src/url-display.js';

test('rendered metadata URLs omit gateway credentials, queries, and fragments',()=>{
  const raw='https://gateway.example/ipfs/bafy-image?pinataGatewayToken=secret-value#private';
  const displayed=safeUrlText(raw);
  assert.equal(displayed,'https://gateway.example/ipfs/bafy-image');
  assert.doesNotMatch(displayed,/secret-value|pinataGatewayToken|[?#]/);
});

test('rendered URLs fail closed instead of exposing malformed credential-bearing text',()=>{
  assert.equal(safeUrlText('https://user:pass@example.com/file.json?token=secret'),'https://example.com/file.json');
  assert.equal(safeUrlText('not a URL?token=secret'),'Source hidden');
  assert.equal(safeUrlText(''),'—');
});
