import {readFile} from 'node:fs/promises';
import {decodeMint} from '@solana-program/token-2022';
const body=JSON.parse(await readFile('/tmp/x1-metadata-pointer-accounts.json','utf8'));
let decoded=0,profiles=0,fail=0;
const rows=[];
for(const item of body.result){
  try{
    const account=decodeMint({
      address:item.pubkey,
      programAddress:item.account.owner,
      lamports:BigInt(item.account.lamports),
      space:item.account.space,
      executable:item.account.executable,
      data:Uint8Array.from(Buffer.from(item.account.data[0],'base64')),
    });
    decoded++;
    const extensions=account.data.extensions?.__option==='Some'?account.data.extensions.value:[];
    const pointer=extensions.find(x=>x.__kind==='MetadataPointer');
    const metadata=extensions.find(x=>x.__kind==='TokenMetadata');
    const ptr=pointer?.metadataAddress?.__option==='Some'?String(pointer.metadataAddress.value):null;
    const auth=metadata?.updateAuthority?.__option==='Some'?String(metadata.updateAuthority.value):null;
    if(ptr===item.pubkey&&metadata?.mint===item.pubkey&&auth){profiles++;rows.push({mint:item.pubkey,name:metadata.name,symbol:metadata.symbol,uri:metadata.uri,authority:auth});}
  }catch{fail++}
}
console.log(JSON.stringify({total:body.result.length,decoded,profiles,fail,sample:rows.slice(0,5)},null,2));
