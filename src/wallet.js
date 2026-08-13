import {address as checkedAddress} from '@solana/kit';

export const X1_MAINNET_CHAIN='x1:mainnet';

export function getX1WalletProvider(root=globalThis){
  return [root?.x1Wallet,root?.x1,root?.solana].find(provider=>provider?.isX1Wallet===true)||null;
}

function canonicalAccount(value){
  const candidate=typeof value==='string'?value:value?.toBase58?.()||value?.toString?.();
  if(!candidate||candidate==='[object Object]')throw new Error('wallet did not return an account');
  try{return String(checkedAddress(candidate))}catch{throw new Error('wallet returned an invalid account')}
}

export function classifyAccountChange(value,currentAddress){
  if(value==null)return {kind:'disconnected',address:null};
  const address=canonicalAccount(value?.publicKey||value);
  return {kind:address===currentAddress?'unchanged':'changed',address};
}

export async function connectX1Wallet(provider){
  if(!provider||typeof provider.connect!=='function')throw new Error('X1 Wallet provider not found');
  const result=await provider.connect({chain:X1_MAINNET_CHAIN});
  const walletAddress=canonicalAccount(result?.publicKey||provider.publicKey);
  const chain=result?.chain||provider.chain||provider.network||null;
  if(chain&&chain!==X1_MAINNET_CHAIN)throw new Error('X1 Wallet is not on X1 Mainnet');
  return Object.freeze({address:walletAddress,chain});
}

export async function signAndSendX1Transaction(provider,wireTransactionBase64){
  if(!provider||typeof provider.signAndSendTransaction!=='function')throw new Error('X1 Wallet cannot sign and send transactions');
  if(typeof wireTransactionBase64!=='string'||wireTransactionBase64.length<32)throw new Error('transaction payload is invalid');
  const result=await provider.signAndSendTransaction(wireTransactionBase64,{preflightCommitment:'confirmed'});
  const signature=typeof result==='string'?result:result?.signature;
  if(typeof signature!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature))throw new Error('X1 Wallet returned an invalid transaction signature');
  return signature;
}
