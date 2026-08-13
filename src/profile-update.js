import {address} from '@solana/kit';

const encoder=new TextEncoder();
function canonical(value){try{return String(address(String(value||'')))}catch{throw new Error('token or wallet address invalid')}}
function safeJson(response,label){
  if(!response?.ok)return response?.json?.().then(body=>{throw new Error(body?.error||`${label} failed`)});
  return response.json();
}
function toBase64(bytes){
  if(!(bytes instanceof Uint8Array))throw new Error('wallet returned an invalid signature');
  let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
  return btoa(binary);
}

export function profileOwnershipMessage({mint,timestamp}){
  return `x1.ninja profile update\nmint:${canonical(mint)}\ntimestamp:${Number(timestamp)}`;
}

export async function signProfileOwnership(provider,mint,{now=Date.now()}={}){
  if(!provider||typeof provider.signMessage!=='function')throw new Error('This wallet does not support ownership verification.');
  const timestamp=now,message=profileOwnershipMessage({mint,timestamp});
  const result=await provider.signMessage(encoder.encode(message));
  const raw=result instanceof Uint8Array?result:result?.signature;
  return Object.freeze({timestamp,message,signatureBase64:toBase64(raw)});
}

export async function fetchProfileReference(mint,{fetchImpl=fetch}={}){
  const response=await fetchImpl(`/api/profile-reference?${new URLSearchParams({mint:canonical(mint)})}`,{headers:{Accept:'application/json'}});
  const body=await safeJson(response,'Profile reference');
  if(!body?.profile||body.profile.mint!==canonical(mint))throw new Error('Profile reference is invalid.');
  return Object.freeze(body.profile);
}

export async function checkProfileEligibility({mint,wallet,fetchImpl=fetch}){
  const query=new URLSearchParams({mint:canonical(mint),wallet:canonical(wallet)});
  const body=await safeJson(await fetchImpl(`/api/profile-eligibility?${query}`,{headers:{Accept:'application/json'}}),'Wallet verification');
  return body?.eligible===true;
}

export async function submitProfileImageUpdate({mint,wallet,authorization,logo,fetchImpl=fetch}){
  if(!(logo instanceof File))throw new Error('Choose an image first.');
  const form=new FormData();
  form.set('mint',canonical(mint));form.set('walletAddress',canonical(wallet));
  form.set('signature',authorization.signatureBase64);form.set('timestamp',String(authorization.timestamp));form.set('logo',logo,logo.name);
  const body=await safeJson(await fetchImpl('/api/profile-update',{method:'POST',body:form}),'Profile update');
  if(body?.success!==true||!body?.submission?.id)throw new Error('Profile update returned an invalid receipt.');
  return Object.freeze(body);
}
