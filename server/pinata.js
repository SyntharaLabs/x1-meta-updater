const PINATA_UPLOAD_URL='https://uploads.pinata.cloud/v3/files';
const MIME_TYPES=new Set(['image/png','image/jpeg','image/webp']);
const MAX_LOGO_BYTES=1_000_000;

function safeName(value){
  const name=String(value||'token-logo').replace(/[^A-Za-z0-9._-]/g,'-').slice(0,80);
  return name||'token-logo';
}
function publicGateway(value){
  let parsed;try{parsed=new URL(value)}catch{throw new Error('Pinata gateway invalid')}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.hash)throw new Error('Pinata gateway invalid');
  return parsed.href.endsWith('/')?parsed.href:`${parsed.href}/`;
}

export function validateLogo({bytes,mime,name}){
  if(!(bytes instanceof Uint8Array))throw new Error('logo bytes invalid');
  if(bytes.length===0)throw new Error('logo is empty');
  if(bytes.length>MAX_LOGO_BYTES)throw new Error('logo is too large');
  if(!MIME_TYPES.has(mime))throw new Error('logo type is not supported');
  return {bytes:new Uint8Array(bytes),mime,name:safeName(name)};
}

async function uploadPublic({file,name,jwt,fetchImpl}){
  if(typeof jwt!=='string'||jwt.length<16)throw new Error('Pinata upload is not configured');
  const form=new FormData();form.set('network','public');form.set('file',file);form.set('name',safeName(name));form.set('cid_version','v1');
  const response=await fetchImpl(PINATA_UPLOAD_URL,{method:'POST',headers:{Authorization:`Bearer ${jwt}`},body:form});
  if(!response?.ok)throw new Error('Pinata upload failed');
  const body=await response.json();
  const cid=body?.data?.cid;
  if(typeof cid!=='string'||!/^b[a-z2-7]{10,}$/.test(cid))throw new Error('Pinata returned an invalid CID');
  return cid;
}

export async function uploadLogoAndMetadata({image,profile,currentMetadata,jwt,gatewayBase='https://gateway.pinata.cloud/ipfs/',fetchImpl=fetch}){
  const logo=validateLogo(image),gateway=publicGateway(gatewayBase);
  if(!profile||typeof profile.mint!=='string'||typeof profile.name!=='string'||typeof profile.symbol!=='string')throw new Error('token profile invalid');
  if(!currentMetadata||Array.isArray(currentMetadata)||typeof currentMetadata!=='object')throw new Error('current metadata invalid');
  const imageCid=await uploadPublic({file:new Blob([logo.bytes],{type:logo.mime}),name:logo.name,jwt,fetchImpl});
  const imageUri=new URL(imageCid,gateway).href;
  const metadata=Object.freeze({...currentMetadata,image:imageUri});
  const metadataBytes=encoder.encode(`${JSON.stringify(metadata)}\n`);
  const metadataCid=await uploadPublic({file:new Blob([metadataBytes],{type:'application/json'}),name:`${safeName(profile.symbol)}-metadata.json`,jwt,fetchImpl});
  return Object.freeze({imageCid,imageUri,metadataCid,metadataUri:new URL(metadataCid,gateway).href,metadata});
}

const encoder=new TextEncoder();
