import {createHash} from 'node:crypto';
import {createSolanaRpc} from '@solana/kit';
import {verifyUploadAuthorization} from '../server/auth.js';
import {createNonceStoreFromEnvironment} from '../server/nonce-store.js';
import {readJsonBody,requireAllowedOrigin,sendJson,safeApiError} from '../server/http.js';
import {createStorageFromEnvironment,uploadLogoAndMetadata,validateLogo} from '../server/storage.js';
import {loadPublicMetadataDocument,verifyPublicImage} from '../server/metadata-preview.js';
import {fetchOnchainMetadataProfile} from '../src/catalog.js';
import {X1_CONFIG} from '../src/updater.js';

function strictBase64(value){
  if(typeof value!=='string'||value.length>1_400_000)throw new Error('logo encoding invalid');
  const bytes=Buffer.from(value,'base64');
  if(bytes.toString('base64')!==value)throw new Error('logo encoding invalid');
  return bytes;
}

export default async function handler(request,response){
  if(request.method!=='POST'){response.setHeader('allow','POST');return sendJson(response,405,{error:'Method not allowed.'})}
  try{
    const origin=requireAllowedOrigin(request,process.env.ALLOWED_ORIGIN);
    const body=await readJsonBody(request,1_500_000);
    const authorization=verifyUploadAuthorization({
      token:body.token,signatureBase64:body.signatureBase64,
      secret:process.env.UPLOAD_AUTH_SECRET,origin,
    });
    const bytes=strictBase64(body.imageBase64);
    const imageSha256=createHash('sha256').update(bytes).digest('hex');
    if(imageSha256!==authorization.imageSha256)throw new Error('logo does not match the signed authorization');
    const image=validateLogo({bytes,mime:body.mime,name:body.name});
    const profile=await fetchOnchainMetadataProfile({rpc:createSolanaRpc(X1_CONFIG.rpcUrl),mint:authorization.mint});
    if(profile.updateAuthority!==authorization.wallet)throw new Error('connected wallet is not the finalized metadata authority');
    const currentMetadata=await loadPublicMetadataDocument(profile.uri,{verifyImage:false});
    const nonceStore=createNonceStoreFromEnvironment({env:process.env});
    await nonceStore.consume({nonce:authorization.nonce,expiresAt:authorization.expiresAt});
    const storage=createStorageFromEnvironment({env:process.env});
    const result=await uploadLogoAndMetadata({
      image,profile,currentMetadata:currentMetadata.document,storage,
    });
    await verifyPublicImage({uri:result.imageUri,expectedBytes:image.bytes,expectedMime:image.mime,attempts:3});
    const publicMetadata=await loadPublicMetadataDocument(result.metadataUri,{verifyImage:true,attempts:3});
    if(publicMetadata.imageUrl!==result.imageUri)throw new Error('Public metadata image does not match the upload receipt');
    sendJson(response,200,{mint:profile.mint,symbol:profile.symbol,authority:profile.updateAuthority,oldMetadataUri:profile.uri,...result});
  }catch(error){const safe=safeApiError(error);sendJson(response,safe.status,{error:safe.message})}
}
