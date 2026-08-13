import test from 'node:test';
import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519.js';
import {getAddressDecoder} from '@solana/kit';
import {Readable} from 'node:stream';
import {
  profileUpdateMessage,
  verifyProfileUpdateSignature,
  normalizeX1NinjaProfile,
  fetchApprovedX1NinjaProfile,
  checkX1NinjaUpdateEligibility,
  submitX1NinjaProfileUpdate,
} from '../server/x1-ninja-profile.js';
import {profileOwnershipMessage,signProfileOwnership} from '../src/profile-update.js';
import {parseProfileUpdateMultipart} from '../api/profile-update.js';

const MINT='7z2PRr3SXJsVpvpqSnvMphjbwpWgigFXpXoozqjc3N46';
const secret=new Uint8Array(32).fill(9);
const publicKey=ed25519.getPublicKey(secret);
const WALLET=String(getAddressDecoder().decode(publicKey));
const timestamp=1785900000000;
const message=`x1.ninja profile update\nmint:${MINT}\ntimestamp:${timestamp}`;
const signature=Buffer.from(ed25519.sign(new TextEncoder().encode(message),secret)).toString('base64');

const profilePayload={profile:{
  mint:MINT,logoUrl:'https://gptree.vip/token-profiles/old.webp',bannerUrl:'https://gptree.vip/token-profiles/banner.webp',
  websiteUrl:'https://example.com/',twitterUrl:'https://x.com/example',telegramUrl:null,discordUrl:'',description:'Current description',
  verified:true,updatedAt:'2026-08-01T00:00:00Z',unexpected:'drop-me',
}};

test('ownership message is exact and signature is verified against mint, wallet, and timestamp',()=>{
  assert.equal(profileUpdateMessage({mint:MINT,timestamp}),message);
  assert.equal(verifyProfileUpdateSignature({mint:MINT,wallet:WALLET,timestamp,signatureBase64:signature,now:timestamp+1000}),true);
  assert.throws(()=>verifyProfileUpdateSignature({mint:MINT,wallet:WALLET,timestamp,signatureBase64:signature,now:timestamp+6*60*1000}),/expired/);
  assert.throws(()=>verifyProfileUpdateSignature({mint:MINT,wallet:WALLET,timestamp,signatureBase64:Buffer.alloc(64).toString('base64'),now:timestamp}),/signature/);
});

test('browser helper requests the exact ownership message and returns canonical base64',async()=>{
  let signed;
  const provider={signMessage:async bytes=>{signed=new TextDecoder().decode(bytes);return ed25519.sign(bytes,secret)}};
  const result=await signProfileOwnership(provider,MINT,{now:timestamp});
  assert.equal(profileOwnershipMessage({mint:MINT,timestamp}),message);
  assert.equal(signed,message);
  assert.equal(result.signatureBase64,signature);
});

test('multipart parser accepts exactly four ownership fields and one bounded logo',async()=>{
  const form=new FormData();
  form.set('mint',MINT);form.set('walletAddress',WALLET);form.set('signature',signature);form.set('timestamp',String(timestamp));
  form.set('logo',new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1])],'new.png',{type:'image/png'}));
  const webRequest=new Request('https://example.test/api/profile-update',{method:'POST',body:form});
  const nodeRequest=Readable.from([Buffer.from(await webRequest.arrayBuffer())]);
  nodeRequest.headers=Object.fromEntries(webRequest.headers);
  const parsed=await parseProfileUpdateMultipart(nodeRequest);
  assert.equal(parsed.fields.mint,MINT);assert.equal(parsed.fields.walletAddress,WALLET);
  assert.equal(parsed.file.mime,'image/png');assert.equal(parsed.file.name,'new.png');assert.equal(parsed.file.bytes.length,9);
});

test('profile reference is narrowed to approved fields and rejects mismatched mint or unsafe URLs',()=>{
  const profile=normalizeX1NinjaProfile(profilePayload,MINT);
  assert.deepEqual(Object.keys(profile).sort(),['bannerUrl','description','discordUrl','logoUrl','mint','telegramUrl','twitterUrl','websiteUrl'].sort());
  assert.equal(profile.logoUrl,profilePayload.profile.logoUrl);
  assert.equal(profile.telegramUrl,'');
  assert.throws(()=>normalizeX1NinjaProfile({profile:{...profilePayload.profile,mint:'So11111111111111111111111111111111111111112'}},MINT),/mismatch/);
  assert.throws(()=>normalizeX1NinjaProfile({profile:{...profilePayload.profile,logoUrl:'javascript:alert(1)'}},MINT),/URL/);
});

test('read-only profile and eligibility calls use fixed X1 Ninja endpoints and referrer',async()=>{
  const seen=[];
  const fetchImpl=async(url,options)=>{seen.push({url,options});return {ok:true,json:async()=>url.includes('token-profile')?profilePayload:{hasProfile:true,eligible:true}}};
  const profile=await fetchApprovedX1NinjaProfile(MINT,{fetchImpl});
  const eligible=await checkX1NinjaUpdateEligibility({mint:MINT,wallet:WALLET,fetchImpl});
  assert.equal(profile.mint,MINT);assert.equal(eligible,true);
  assert.match(seen[0].url,/\/api\/token-profile\?mint=/);assert.match(seen[1].url,/profile-submissions\/update\?mint=/);
  assert.equal(seen[0].options.headers.Referer,'https://x1.ninja/profile/submit');
});

test('submission rechecks eligibility, preserves current profile fields, and forwards one bounded logo',async()=>{
  const calls=[];
  const fetchImpl=async(url,options={})=>{
    calls.push({url,options});
    if(url.includes('token-profile'))return {ok:true,json:async()=>profilePayload};
    if(options.method==='POST')return {ok:true,json:async()=>({success:true,submission:{id:'sub_123',mint:MINT,status:'pending'},message:'Pending review'})};
    return {ok:true,json:async()=>({hasProfile:true,eligible:true})};
  };
  const result=await submitX1NinjaProfileUpdate({
    mint:MINT,wallet:WALLET,timestamp,signatureBase64:signature,
    logo:{bytes:new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]),mime:'image/png',name:'new.png'},
    fetchImpl,now:timestamp+1000,
  });
  assert.equal(result.submission.id,'sub_123');
  const post=calls.find(x=>x.options.method==='POST');
  assert.equal(post.url,'https://x1.ninja/api/profile-submissions/update');
  assert.equal(post.options.body.get('mint'),MINT);
  assert.equal(post.options.body.get('walletAddress'),WALLET);
  assert.equal(post.options.body.get('signature'),signature);
  assert.equal(post.options.body.get('websiteUrl'),'https://example.com/');
  assert.equal(post.options.body.get('description'),'Current description');
  assert.equal(post.options.body.get('logo').type,'image/png');
});

test('submission fails closed before POST when wallet is ineligible or logo bytes do not match MIME',async()=>{
  let posted=false;
  const fetchImpl=async(url,options={})=>{
    if(options.method==='POST')posted=true;
    if(url.includes('token-profile'))return {ok:true,json:async()=>profilePayload};
    return {ok:true,json:async()=>({hasProfile:true,eligible:false})};
  };
  await assert.rejects(()=>submitX1NinjaProfileUpdate({mint:MINT,wallet:WALLET,timestamp,signatureBase64:signature,logo:{bytes:new Uint8Array([1,2,3]),mime:'image/png',name:'fake.png'},fetchImpl,now:timestamp}),/logo|eligible/);
  assert.equal(posted,false);
});
