import {
  AccountRole,address,blockhash,createNoopSigner,createTransactionMessage,
  setTransactionMessageFeePayerSigner,setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstruction,compileTransaction,getBase64EncodedWireTransaction,
} from '@solana/kit';
import {
  TOKEN_PROGRAM_ADDRESS,TOKEN_2022_PROGRAM_ADDRESS,
  getUpdateTokenMetadataFieldInstruction,tokenMetadataField,
} from '@solana-program/token-2022';
import {getUpdateV1InstructionDataSerializer} from '@metaplex-foundation/mpl-token-metadata';
import {some} from '@metaplex-foundation/umi';
import {METAPLEX_TOKEN_METADATA_PROGRAM} from './catalog.js';

export const X1_CONFIG=Object.freeze({
  rpcUrl:'https://rpc.mainnet.x1.xyz',
  enabled:false,
});

const SYSTEM_PROGRAM='11111111111111111111111111111111';
const SYSVAR_INSTRUCTIONS='Sysvar1nstructions1111111111111111111111111';

function checkedMetadataUri(value){
  if(typeof value!=='string'||value.length<12||value.length>500)throw new Error('metadata URI length invalid');
  let parsed;try{parsed=new URL(value)}catch{throw new Error('metadata URI invalid')}
  if(parsed.protocol!=='https:')throw new Error('metadata URI must use HTTPS');
  if(parsed.username||parsed.password||parsed.hash)throw new Error('metadata URI contains forbidden components');
  return parsed.href;
}

function checkedText(value,label,max){
  if(typeof value!=='string')throw new Error(`${label} missing`);
  const text=value.replace(/\0+$/,'').trim();
  if(!text||text.length>max)throw new Error(`${label} invalid`);
  return text;
}

function checkedProfile(profile){
  if(!profile)throw new Error('selected token metadata profile is unsupported');
  const mint=String(address(profile.mint));
  const updateAuthority=String(address(profile.updateAuthority));
  if(profile.metadataKind==='token2022-self-hosted'){
    if(profile.tokenProgram!==TOKEN_2022_PROGRAM_ADDRESS)throw new Error('selected token is not owned by Token-2022');
    return {kind:profile.metadataKind,mint,updateAuthority};
  }
  if(profile.metadataKind==='metaplex-v1'){
    if(profile.tokenProgram!==TOKEN_PROGRAM_ADDRESS)throw new Error('selected token is not owned by the classic SPL Token program');
    return {
      kind:profile.metadataKind,mint,updateAuthority,
      metadataAddress:String(address(profile.metadataAddress)),
      name:checkedText(profile.name,'token name',64),
      symbol:checkedText(profile.symbol,'token symbol',20),
      sellerFeeBasisPoints:Number(profile.sellerFeeBasisPoints),
      creators:profile.creators,
    };
  }
  throw new Error('selected token metadata profile is unsupported');
}

function buildMetaplexInstruction(selected,authoritySigner,uri){
  if(!Number.isInteger(selected.sellerFeeBasisPoints)||selected.sellerFeeBasisPoints<0||selected.sellerFeeBasisPoints>10000)throw new Error('seller fee is invalid');
  if(!selected.creators||!['Some','None'].includes(selected.creators.__option))throw new Error('creator metadata is invalid');
  const programAddress=address(METAPLEX_TOKEN_METADATA_PROGRAM);
  const instruction={
    programAddress,
    accounts:[
      {address:address(selected.updateAuthority),role:AccountRole.READONLY_SIGNER,signer:authoritySigner},
      {address:programAddress,role:AccountRole.READONLY},
      {address:programAddress,role:AccountRole.READONLY},
      {address:address(selected.mint),role:AccountRole.READONLY},
      {address:address(selected.metadataAddress),role:AccountRole.WRITABLE},
      {address:programAddress,role:AccountRole.READONLY},
      {address:address(selected.updateAuthority),role:AccountRole.WRITABLE_SIGNER,signer:authoritySigner},
      {address:address(SYSTEM_PROGRAM),role:AccountRole.READONLY},
      {address:address(SYSVAR_INSTRUCTIONS),role:AccountRole.READONLY},
      {address:programAddress,role:AccountRole.READONLY},
      {address:programAddress,role:AccountRole.READONLY},
    ],
    data:getUpdateV1InstructionDataSerializer().serialize({
      data:some({
        name:selected.name,symbol:selected.symbol,uri,
        sellerFeeBasisPoints:selected.sellerFeeBasisPoints,
        creators:selected.creators,
      }),
    }),
  };
  return instruction;
}

export function buildMetadataUpdateTransaction({
  profile,authority,metadataUri,recentBlockhash,lastValidBlockHeight,enabled=X1_CONFIG.enabled,
}){
  if(!enabled)throw new Error('metadata update is disabled');
  const selected=checkedProfile(profile);
  const signerAddress=String(address(authority));
  if(signerAddress!==selected.updateAuthority)throw new Error('connected wallet is not the selected token metadata authority');
  const uri=checkedMetadataUri(metadataUri);
  const authoritySigner=createNoopSigner(address(signerAddress));
  const instruction=selected.kind==='token2022-self-hosted'
    ?getUpdateTokenMetadataFieldInstruction({
      metadata:address(selected.mint),updateAuthority:authoritySigner,
      field:tokenMetadataField('Uri'),value:uri,
    })
    :buildMetaplexInstruction(selected,authoritySigner,uri);
  let message=createTransactionMessage({version:0});
  message=setTransactionMessageFeePayerSigner(authoritySigner,message);
  message=setTransactionMessageLifetimeUsingBlockhash({
    blockhash:blockhash(recentBlockhash),lastValidBlockHeight:BigInt(lastValidBlockHeight),
  },message);
  message=appendTransactionMessageInstruction(instruction,message);
  const transaction=compileTransaction(message);
  return Object.freeze({
    instruction,message,transaction,
    wireTransactionBase64:getBase64EncodedWireTransaction(transaction),
    mint:selected.mint,authority:signerAddress,metadataUri:uri,metadataKind:selected.kind,
  });
}
