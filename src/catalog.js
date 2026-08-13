import {
  address,getAddressEncoder,getProgramDerivedAddress,getUtf8Encoder,
} from '@solana/kit';
import {fetchMint,TOKEN_PROGRAM_ADDRESS,TOKEN_2022_PROGRAM_ADDRESS} from '@solana-program/token-2022';
import {getMetadataAccountDataSerializer} from '@metaplex-foundation/mpl-token-metadata';

export const METAPLEX_TOKEN_METADATA_PROGRAM='metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';

function optionValue(option){
  return option?.__option==='Some'?option.value:null;
}

function cleanText(value,label,max){
  if(typeof value!=='string')throw new Error(`${label} missing`);
  const text=value.replace(/\0+$/,'').trim();
  if(!text||text.length>max)throw new Error(`${label} invalid`);
  return text;
}

export function classifyTokenUpdatePath(programAddress){
  const owner=String(programAddress||'');
  if(owner===TOKEN_2022_PROGRAM_ADDRESS)return 'token2022-onchain';
  if(owner===TOKEN_PROGRAM_ADDRESS)return 'metaplex-onchain';
  throw new Error('account is not an SPL token mint');
}

export function extractMintProgramOwner(account){
  if(!account)throw new Error('token account not found');
  if(account.executable)throw new Error('token address is executable');
  if(account.data?.parsed?.type!=='mint')throw new Error('address is not a token mint');
  if(account.data?.parsed?.info?.isInitialized!==true)throw new Error('token mint is not initialized');
  const owner=String(account.owner||'');
  classifyTokenUpdatePath(owner);
  return owner;
}

export async function fetchMintProgramOwner({rpc,mint}){
  const canonical=String(address(mint));
  const response=await rpc.getAccountInfo(address(canonical),{commitment:'finalized',encoding:'jsonParsed'}).send();
  return extractMintProgramOwner(response.value);
}

export async function deriveMetaplexMetadataAddress(mint){
  const canonical=address(mint),program=address(METAPLEX_TOKEN_METADATA_PROGRAM);
  const [metadataAddress]=await getProgramDerivedAddress({
    programAddress:program,
    seeds:[
      getUtf8Encoder().encode('metadata'),
      getAddressEncoder().encode(program),
      getAddressEncoder().encode(canonical),
    ],
  });
  return String(metadataAddress);
}

function decodeBase64(value){
  if(typeof value!=='string'||!value)throw new Error('metadata account data missing');
  try{return Uint8Array.from(atob(value),character=>character.charCodeAt(0))}
  catch{throw new Error('metadata account data invalid')}
}

export function extractMetaplexProfile(account,expectedMint,metadataAddress){
  if(!account)throw new Error('canonical Metaplex metadata account not found');
  if(account.executable)throw new Error('metadata account is executable');
  if(String(account.owner)!==METAPLEX_TOKEN_METADATA_PROGRAM)throw new Error('metadata account has the wrong owner');
  if(!Array.isArray(account.data)||account.data[1]!=='base64')throw new Error('metadata account encoding invalid');
  let metadata;
  try{[metadata]=getMetadataAccountDataSerializer().deserialize(decodeBase64(account.data[0]))}
  catch{throw new Error('Metaplex metadata could not be decoded')}
  if(String(metadata.mint)!==expectedMint)throw new Error('metadata mint does not match selected mint');
  if(metadata.isMutable!==true)throw new Error('metadata is immutable');
  const updateAuthority=String(metadata.updateAuthority||'');
  if(!updateAuthority)throw new Error('metadata has no update authority');
  const uri=cleanText(metadata.uri,'metadata URI',500);
  let parsed;try{parsed=new URL(uri)}catch{throw new Error('metadata URI invalid')}
  if(parsed.protocol!=='https:')throw new Error('metadata URI must use HTTPS');
  return Object.freeze({
    mint:expectedMint,
    tokenProgram:TOKEN_PROGRAM_ADDRESS,
    metadataKind:'metaplex-v1',
    updateMethod:'metaplex-onchain',
    metadataAddress:String(metadataAddress),
    updateAuthority,
    name:cleanText(metadata.name,'token name',64),
    symbol:cleanText(metadata.symbol,'token symbol',20),
    uri:parsed.href,
    sellerFeeBasisPoints:metadata.sellerFeeBasisPoints,
    creators:metadata.creators,
    isMutable:true,
  });
}

export async function fetchMetaplexProfile({rpc,mint}){
  const canonical=String(address(mint));
  const metadataAddress=await deriveMetaplexMetadataAddress(canonical);
  const response=await rpc.getAccountInfo(address(metadataAddress),{commitment:'finalized',encoding:'base64'}).send();
  return extractMetaplexProfile(response.value,canonical,metadataAddress);
}

export function extractToken2022Profile(account,expectedMint){
  if(!account||String(account.address)!==expectedMint)throw new Error('mint account mismatch');
  if(String(account.programAddress)!==TOKEN_2022_PROGRAM_ADDRESS)throw new Error('account is not owned by Token-2022');
  if(account.data?.isInitialized!==true)throw new Error('mint is not initialized');
  const extensions=optionValue(account.data?.extensions);
  if(!Array.isArray(extensions))throw new Error('Token-2022 metadata extensions missing');
  const pointer=extensions.find(extension=>extension?.__kind==='MetadataPointer');
  const metadata=extensions.find(extension=>extension?.__kind==='TokenMetadata');
  if(optionValue(pointer?.metadataAddress)!==expectedMint)throw new Error('metadata pointer is not self-hosted by this mint');
  if(metadata?.mint!==expectedMint)throw new Error('metadata mint does not match selected mint');
  const updateAuthority=optionValue(metadata.updateAuthority);
  if(!updateAuthority)throw new Error('metadata is immutable or has no update authority');
  const uri=cleanText(metadata.uri,'metadata URI',500);
  let parsed;try{parsed=new URL(uri)}catch{throw new Error('metadata URI invalid')}
  if(parsed.protocol!=='https:')throw new Error('metadata URI must use HTTPS');
  return Object.freeze({
    mint:expectedMint,
    tokenProgram:TOKEN_2022_PROGRAM_ADDRESS,
    metadataKind:'token2022-self-hosted',
    updateMethod:'token2022-onchain',
    updateAuthority:String(updateAuthority),
    name:cleanText(metadata.name,'token name',64),
    symbol:cleanText(metadata.symbol,'token symbol',20),
    uri:parsed.href,
    decimals:account.data.decimals,
  });
}

export async function fetchToken2022Profile({rpc,mint}){
  const canonical=String(address(mint));
  const account=await fetchMint(rpc,address(canonical),{commitment:'finalized'});
  return extractToken2022Profile(account,canonical);
}

export async function fetchOnchainMetadataProfile({rpc,mint}){
  const tokenProgram=await fetchMintProgramOwner({rpc,mint});
  return tokenProgram===TOKEN_2022_PROGRAM_ADDRESS
    ?fetchToken2022Profile({rpc,mint})
    :fetchMetaplexProfile({rpc,mint});
}

export function upsertCatalogEntry(entries,profile){
  const safe=Array.isArray(entries)?entries.filter(entry=>entry&&typeof entry.mint==='string'):[];
  const next=safe.filter(entry=>entry.mint!==profile.mint);
  next.push({...profile,indexedAt:new Date().toISOString()});
  return next.sort((a,b)=>(a.symbol||a.name||a.mint).localeCompare(b.symbol||b.name||b.mint));
}

export function entriesForAuthority(entries,authority){
  if(!authority)return [];
  return (Array.isArray(entries)?entries:[]).filter(entry=>entry.updateAuthority===authority);
}

export function searchCatalogEntries(entries,query,limit=50){
  const safe=(Array.isArray(entries)?entries:[]).filter(entry=>entry&&typeof entry.mint==='string');
  const needle=String(query||'').trim().toLocaleLowerCase();
  const scored=safe.map(entry=>{
    const mint=entry.mint.toLocaleLowerCase();
    const name=String(entry.name||'').toLocaleLowerCase();
    const symbol=String(entry.symbol||'').toLocaleLowerCase();
    let score=0;
    if(needle){
      if(mint===needle)score=100;
      else if(symbol===needle)score=90;
      else if(name===needle)score=80;
      else if(symbol.startsWith(needle))score=70;
      else if(name.startsWith(needle))score=60;
      else if(mint.startsWith(needle))score=50;
      else if(symbol.includes(needle)||name.includes(needle)||mint.includes(needle))score=20;
      else return null;
    }
    return {entry,score};
  }).filter(Boolean);
  scored.sort((a,b)=>b.score-a.score||String(a.entry.symbol||a.entry.name||a.entry.mint).localeCompare(String(b.entry.symbol||b.entry.name||b.entry.mint)));
  const cap=Math.max(1,Math.min(100,Number(limit)||50));
  return scored.slice(0,cap).map(item=>item.entry);
}

export function catalogEntriesForWallet(entries,walletAddress){
  return (Array.isArray(entries)?entries:[])
    .map(entry=>({...entry,authorized:Boolean(walletAddress)&&entry.updateAuthority===walletAddress}))
    .sort((a,b)=>Number(b.authorized)-Number(a.authorized)||(a.symbol||a.name||a.mint).localeCompare(b.symbol||b.name||b.mint));
}
