import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedPublicHttpsUrl,isPublicIp} from '../server/metadata-preview.js';

test('metadata preview accepts ordinary public HTTPS URLs',()=>{
  assert.equal(checkedPublicHttpsUrl('https://moltrunner.vercel.app/x1x-metadata.json').href,'https://moltrunner.vercel.app/x1x-metadata.json');
  assert.equal(isPublicIp('8.8.8.8'),true);assert.equal(isPublicIp('2606:4700:4700::1111'),true);
});

test('metadata preview rejects credentials, redirects-by-fragment, custom ports, and private or reserved hosts',()=>{
  for(const value of [
    'http://example.com/a.json','https://user:pass@example.com/a.json','https://example.com:8443/a.json','https://example.com/a.json#x',
    'https://localhost/a.json','https://127.0.0.1/a.json','https://10.0.0.1/a.json','https://169.254.169.254/latest/meta-data',
    'https://192.168.1.1/a.json','https://[::1]/a.json','https://203.0.113.1/a.json',
  ])assert.throws(()=>checkedPublicHttpsUrl(value),/HTTPS|port|public/);
  for(const value of ['127.0.0.1','10.0.0.1','169.254.1.1','172.16.0.1','192.168.1.1','203.0.113.1','::1','fc00::1','fe80::1','2001:db8::1'])assert.equal(isPublicIp(value),false,value);
});
