import {address} from '@solana/kit';

export const MAX_IMAGE_BYTES=1_000_000;
export const IMAGE_TYPES=Object.freeze(['image/png','image/jpeg','image/webp']);

function canonical(value){try{return String(address(String(value||'')))}catch{throw new Error('token or wallet address invalid')}}
async function responseJson(response,label){
  let body;try{body=await response.json()}catch{throw new Error(`${label} returned an invalid response`)}
  if(!response.ok)throw new Error(body?.error||`${label} failed`);return body;
}
function bytesToBase64(bytes){
  let binary='';const chunk=0x8000;
  for(let offset=0;offset<bytes.length;offset+=chunk)binary+=String.fromCharCode(...bytes.subarray(offset,offset+chunk));
  return btoa(binary);
}
function base64ToBytes(value){
  let binary;try{binary=atob(String(value||''))}catch{throw new Error('Upload authorization message is invalid')}
  const bytes=new Uint8Array(binary.length);for(let index=0;index<binary.length;index++)bytes[index]=binary.charCodeAt(index);return bytes;
}
function normalizeSignature(value){
  const raw=value instanceof Uint8Array?value:value?.signature;
  if(!(raw instanceof Uint8Array)||raw.length!==64)throw new Error('X1 Wallet returned an invalid verification signature');
  return bytesToBase64(raw);
}

export function checkedImageFile(file){
  if(!(file instanceof File))throw new Error('Choose an image first.');
  if(!IMAGE_TYPES.includes(file.type))throw new Error('Choose a PNG, JPEG, or WebP image.');
  if(file.size<=0)throw new Error('The selected image is empty.');
  if(file.size>MAX_IMAGE_BYTES)throw new Error('Image must be 1 MB or smaller.');
  return file;
}

export async function imageSha256(file){
  const bytes=new Uint8Array(await checkedImageFile(file).arrayBuffer());
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function verifyAuthorityAndUpload({provider,wallet,mint,file,fetchImpl=fetch}){
  if(!provider||typeof provider.signMessage!=='function')throw new Error('X1 Wallet does not support ownership verification.');
  const canonicalWallet=canonical(wallet),canonicalMint=canonical(mint),image=checkedImageFile(file);
  const bytes=new Uint8Array(await image.arrayBuffer()),hash=await imageSha256(image);
  const challenge=await responseJson(await fetchImpl('/api/challenge',{
    method:'POST',headers:{'content-type':'application/json',accept:'application/json'},
    body:JSON.stringify({wallet:canonicalWallet,mint:canonicalMint,imageSha256:hash}),
  }),'Ownership verification');
  if(challenge.mint!==canonicalMint||challenge.authority!==canonicalWallet)throw new Error('Ownership verification returned the wrong token or authority');
  const messageBytes=base64ToBytes(challenge.messageBase64);
  const signatureBase64=normalizeSignature(await provider.signMessage(messageBytes));
  const upload=await responseJson(await fetchImpl('/api/upload',{
    method:'POST',headers:{'content-type':'application/json',accept:'application/json'},
    body:JSON.stringify({token:challenge.token,signatureBase64,imageBase64:bytesToBase64(bytes),mime:image.type,name:image.name}),
  }),'IPFS upload');
  if(upload.mint!==canonicalMint||upload.authority!==canonicalWallet||typeof upload.metadataUri!=='string'||typeof upload.imageUri!=='string')throw new Error('IPFS upload returned an invalid receipt');
  return Object.freeze(upload);
}
