import {ed25519} from '@noble/curves/ed25519.js';
import {address,getAddressEncoder} from '@solana/kit';

const X1_NINJA_ORIGIN='https://x1.ninja';
const X1_NINJA_REFERRER='https://x1.ninja/profile/submit';
const MAX_AGE_MS=5*60*1000;
const MAX_LOGO_BYTES=1_000_000;
const encoder=new TextEncoder();

function canonical(value,label){
  try{return String(address(String(value||'')))}catch{throw new Error(`${label} invalid`)}
}
function safeTimestamp(value,now){
  const timestamp=Number(value);
  if(!Number.isSafeInteger(timestamp)||timestamp<1)throw new Error('timestamp invalid');
  if(timestamp>now+30_000||now-timestamp>MAX_AGE_MS)throw new Error('ownership authorization expired');
  return timestamp;
}
function safeHttps(value,label,{max=500}={}){
  if(value==null||value==='')return '';
  const text=String(value).trim();
  if(!text)return '';
  if(text.length>max)throw new Error(`${label} URL invalid`);
  let parsed;try{parsed=new URL(text)}catch{throw new Error(`${label} URL invalid`)}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw new Error(`${label} URL invalid`);
  return parsed.href;
}
function safeDescription(value){
  const text=String(value||'').trim();
  if(text.length>1000)throw new Error('profile description invalid');
  return text;
}
function safeLogo(logo){
  if(!logo||!(logo.bytes instanceof Uint8Array))throw new Error('logo bytes invalid');
  const bytes=new Uint8Array(logo.bytes);
  if(bytes.length===0||bytes.length>MAX_LOGO_BYTES)throw new Error('logo size invalid');
  const png=bytes.length>=8&&[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((x,i)=>bytes[i]===x);
  const jpeg=bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  const mime=String(logo.mime||'');
  if((mime==='image/png'&&!png)||(mime==='image/jpeg'&&!jpeg)||!['image/png','image/jpeg'].includes(mime))throw new Error('logo type invalid');
  const extension=mime==='image/png'?'.png':'.jpg';
  const base=String(logo.name||'token-logo').replace(/[^A-Za-z0-9._-]/g,'-').slice(0,72)||'token-logo';
  const name=/\.(png|jpe?g)$/i.test(base)?base:`${base}${extension}`;
  return Object.freeze({bytes,mime,name});
}
function upstreamOptions(){return {headers:{Accept:'application/json',Referer:X1_NINJA_REFERRER}}}
async function jsonResponse(response,label){
  if(!response?.ok)throw new Error(`${label} unavailable`);
  let body;try{body=await response.json()}catch{throw new Error(`${label} returned invalid JSON`)}
  return body;
}

export function profileUpdateMessage({mint,timestamp}){
  return `x1.ninja profile update\nmint:${canonical(mint,'mint')}\ntimestamp:${Number(timestamp)}`;
}

export function verifyProfileUpdateSignature({mint,wallet,timestamp,signatureBase64,now=Date.now()}){
  const canonicalMint=canonical(mint,'mint'),canonicalWallet=canonical(wallet,'wallet');
  const safeTime=safeTimestamp(timestamp,now);
  const text=String(signatureBase64||'');
  let signature;try{signature=Buffer.from(text,'base64')}catch{throw new Error('wallet signature invalid')}
  if(signature.length!==64||signature.toString('base64')!==text)throw new Error('wallet signature invalid');
  const publicKey=getAddressEncoder().encode(address(canonicalWallet));
  const valid=ed25519.verify(signature,encoder.encode(profileUpdateMessage({mint:canonicalMint,timestamp:safeTime})),publicKey);
  if(!valid)throw new Error('wallet signature invalid');
  return true;
}

export function normalizeX1NinjaProfile(payload,expectedMint){
  const profile=payload?.profile;
  if(!profile||typeof profile!=='object')throw new Error('approved X1 Ninja profile not found');
  const mint=canonical(profile.mint,'profile mint');
  if(mint!==canonical(expectedMint,'mint'))throw new Error('profile mint mismatch');
  return Object.freeze({
    mint,
    logoUrl:safeHttps(profile.logoUrl,'logo'),
    bannerUrl:safeHttps(profile.bannerUrl,'banner'),
    websiteUrl:safeHttps(profile.websiteUrl,'website'),
    twitterUrl:safeHttps(profile.twitterUrl,'twitter'),
    telegramUrl:safeHttps(profile.telegramUrl,'telegram'),
    discordUrl:safeHttps(profile.discordUrl,'discord'),
    description:safeDescription(profile.description),
  });
}

export async function fetchApprovedX1NinjaProfile(mint,{fetchImpl=fetch}={}){
  const canonicalMint=canonical(mint,'mint');
  const url=`${X1_NINJA_ORIGIN}/api/token-profile?${new URLSearchParams({mint:canonicalMint})}`;
  const body=await jsonResponse(await fetchImpl(url,upstreamOptions()),'X1 Ninja profile');
  return normalizeX1NinjaProfile(body,canonicalMint);
}

export async function checkX1NinjaUpdateEligibility({mint,wallet,fetchImpl=fetch}){
  const query=new URLSearchParams({mint:canonical(mint,'mint'),wallet:canonical(wallet,'wallet')});
  const url=`${X1_NINJA_ORIGIN}/api/profile-submissions/update?${query}`;
  const body=await jsonResponse(await fetchImpl(url,upstreamOptions()),'X1 Ninja eligibility');
  return body?.hasProfile===true&&body?.eligible===true;
}

export async function submitX1NinjaProfileUpdate({mint,wallet,timestamp,signatureBase64,logo,fetchImpl=fetch,now=Date.now()}){
  const canonicalMint=canonical(mint,'mint'),canonicalWallet=canonical(wallet,'wallet');
  const safeTime=safeTimestamp(timestamp,now),safeImage=safeLogo(logo);
  verifyProfileUpdateSignature({mint:canonicalMint,wallet:canonicalWallet,timestamp:safeTime,signatureBase64,now});
  const [profile,eligible]=await Promise.all([
    fetchApprovedX1NinjaProfile(canonicalMint,{fetchImpl}),
    checkX1NinjaUpdateEligibility({mint:canonicalMint,wallet:canonicalWallet,fetchImpl}),
  ]);
  if(!eligible)throw new Error('wallet is not eligible to update this X1 Ninja profile');
  const form=new FormData();
  form.set('mint',canonicalMint);form.set('walletAddress',canonicalWallet);form.set('signature',signatureBase64);form.set('timestamp',String(safeTime));
  form.set('logo',new Blob([safeImage.bytes],{type:safeImage.mime}),safeImage.name);
  for(const key of ['websiteUrl','twitterUrl','telegramUrl','discordUrl','description'])if(profile[key])form.set(key,profile[key]);
  const response=await fetchImpl(`${X1_NINJA_ORIGIN}/api/profile-submissions/update`,{method:'POST',headers:{Accept:'application/json',Referer:X1_NINJA_REFERRER},body:form});
  const body=await jsonResponse(response,'X1 Ninja profile update');
  if(body?.success!==true||!body?.submission||typeof body.submission.id!=='string')throw new Error(body?.error||'X1 Ninja profile update failed');
  if(canonical(body.submission.mint,'submission mint')!==canonicalMint)throw new Error('submission mint mismatch');
  return Object.freeze({success:true,message:String(body.message||'Profile update submitted for review.'),submission:Object.freeze({id:body.submission.id,mint:canonicalMint,status:String(body.submission.status||'pending')})});
}
