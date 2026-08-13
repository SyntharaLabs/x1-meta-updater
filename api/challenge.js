import {address,createSolanaRpc} from '@solana/kit';
import {issueUploadChallenge} from '../server/auth.js';
import {readJsonBody,requireAllowedOrigin,sendJson,safeApiError} from '../server/http.js';
import {fetchOnchainMetadataProfile} from '../src/catalog.js';
import {X1_CONFIG} from '../src/updater.js';

export default async function handler(request,response){
  if(request.method!=='POST'){response.setHeader('allow','POST');return sendJson(response,405,{error:'Method not allowed.'})}
  try{
    const origin=requireAllowedOrigin(request,process.env.ALLOWED_ORIGIN);
    const body=await readJsonBody(request,4096);
    const claimedWallet=String(address(body.wallet));
    const profile=await fetchOnchainMetadataProfile({rpc:createSolanaRpc(X1_CONFIG.rpcUrl),mint:body.mint});
    if(profile.updateAuthority!==claimedWallet)throw new Error('connected wallet is not the finalized metadata authority');
    const challenge=issueUploadChallenge({
      wallet:profile.updateAuthority,mint:profile.mint,imageSha256:body.imageSha256,origin,
      secret:process.env.UPLOAD_AUTH_SECRET,
    });
    sendJson(response,200,{token:challenge.token,messageBase64:Buffer.from(challenge.messageBytes).toString('base64'),expiresAt:challenge.expiresAt,mint:profile.mint,authority:profile.updateAuthority});
  }catch(error){const safe=safeApiError(error);sendJson(response,safe.status,{error:safe.message})}
}
