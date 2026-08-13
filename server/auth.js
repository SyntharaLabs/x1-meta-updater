import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519.js';
import {address,getAddressEncoder} from '@solana/kit';

const TTL_MS=5*60*1000;
const encoder=new TextEncoder();
const b64url=bytes=>Buffer.from(bytes).toString('base64url');

function validOrigin(value){
  let parsed;try{parsed=new URL(value)}catch{throw new Error('authorization origin invalid')}
  if(parsed.protocol!=='https:'||parsed.origin!==value)throw new Error('authorization origin invalid');
  return value;
}
function validSecret(secret){if(typeof secret!=='string'||secret.length<32)throw new Error('authorization secret is not configured');return secret}
function validHash(value){if(!/^[0-9a-f]{64}$/.test(value||''))throw new Error('image hash invalid');return value}
function mac(payload,secret){return createHmac('sha256',validSecret(secret)).update(payload).digest()}
function messageFor(payload){
  return `X1 Meta Updater logo upload\nOrigin: ${payload.origin}\nWallet: ${payload.wallet}\nMint: ${payload.mint}\nImage SHA-256: ${payload.imageSha256}\nNonce: ${payload.nonce}\nExpires: ${payload.expiresAt}`;
}

export function issueUploadChallenge({wallet,mint,imageSha256,origin,secret,now=Date.now(),nonceBytes=randomBytes(16)}){
  const payload={
    version:1,wallet:String(address(wallet)),mint:String(address(mint)),imageSha256:validHash(imageSha256),
    origin:validOrigin(origin),nonce:b64url(nonceBytes),issuedAt:now,expiresAt:now+TTL_MS,
  };
  if(!(nonceBytes instanceof Uint8Array)||nonceBytes.length!==16)throw new Error('authorization nonce invalid');
  const encoded=b64url(Buffer.from(JSON.stringify(payload)));
  const token=`${encoded}.${b64url(mac(encoded,secret))}`;
  const message=messageFor(payload),messageBytes=encoder.encode(message);
  return Object.freeze({token,message,messageBytes,expiresAt:payload.expiresAt});
}

export function verifyUploadAuthorization({token,signatureBase64,secret,origin,now=Date.now()}){
  const parts=String(token||'').split('.');
  if(parts.length!==2)throw new Error('authorization token invalid');
  const [encoded,providedText]=parts,expected=mac(encoded,secret);
  let provided;try{provided=Buffer.from(providedText,'base64url')}catch{throw new Error('authorization token invalid')}
  if(provided.length!==expected.length||!timingSafeEqual(provided,expected))throw new Error('authorization token invalid');
  let payload;try{payload=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'))}catch{throw new Error('authorization token invalid')}
  if(payload.version!==1)throw new Error('authorization token invalid');
  payload.wallet=String(address(payload.wallet));payload.mint=String(address(payload.mint));validHash(payload.imageSha256);
  if(validOrigin(payload.origin)!==validOrigin(origin))throw new Error('authorization origin mismatch');
  if(!Number.isSafeInteger(payload.issuedAt)||!Number.isSafeInteger(payload.expiresAt)||payload.expiresAt-payload.issuedAt!==TTL_MS||now<payload.issuedAt-30_000||now>payload.expiresAt)throw new Error('authorization expired');
  if(typeof payload.nonce!=='string'||Buffer.from(payload.nonce,'base64url').length!==16)throw new Error('authorization token invalid');
  const signature=Buffer.from(String(signatureBase64||''),'base64');
  if(signature.length!==64||signature.toString('base64')!==signatureBase64)throw new Error('wallet signature invalid');
  const publicKey=getAddressEncoder().encode(address(payload.wallet));
  if(!ed25519.verify(signature,encoder.encode(messageFor(payload)),publicKey))throw new Error('wallet signature invalid');
  return Object.freeze(payload);
}
