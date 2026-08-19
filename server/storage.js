const textEncoder=new TextEncoder();
const LOGO_MIME_TYPES=new Set(['image/png','image/jpeg','image/webp']);
const MAX_LOGO_BYTES=1_000_000;

export function validateLogo({bytes,mime,name}){
  if(!(bytes instanceof Uint8Array))throw new Error('logo bytes invalid');
  if(bytes.length===0)throw new Error('logo is empty');
  if(bytes.length>MAX_LOGO_BYTES)throw new Error('logo is too large');
  if(!LOGO_MIME_TYPES.has(mime))throw new Error('logo type is not supported');
  const safeName=(String(name||'token-logo').replace(/[^A-Za-z0-9._-]/g,'-').slice(0,80)||'token-logo');
  return {bytes:new Uint8Array(bytes),mime,name:safeName};
}

function checkedCid(value){
  const cid=String(value||'');
  if(!/^(?:Qm[1-9A-HJ-NP-Za-km-z]{10,}|b[a-z2-7]{10,})$/.test(cid))throw new Error('storage provider returned an invalid CID');
  return cid;
}

function checkedGatewayBase(value){
  let url;try{url=new URL(String(value||''))}catch{throw new Error('IPFS gateway is not configured')}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error('IPFS gateway must be a public HTTPS base URL');
  url.pathname=url.pathname.endsWith('/')?url.pathname:`${url.pathname}/`;
  return url.toString();
}

function providerGateway(provider,value){
  const gateway=checkedGatewayBase(value);
  const hostname=new URL(gateway).hostname.toLowerCase();
  if(provider==='lighthouse'&&hostname.endsWith('pinata.cloud'))throw new Error('IPFS gateway does not match the lighthouse storage provider');
  if(provider==='pinata'&&hostname.endsWith('lighthouse.storage'))throw new Error('IPFS gateway does not match the pinata storage provider');
  return gateway;
}

function checkedFile(file){
  if(!file||!(file.bytes instanceof Uint8Array)||file.bytes.length===0)throw new Error('storage file bytes invalid');
  const mime=String(file.mime||'');
  if(!/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(mime))throw new Error('storage file MIME invalid');
  const name=String(file.name||'');
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name))throw new Error('storage filename invalid');
  return {bytes:file.bytes,mime,name};
}

async function responseCid(response){
  const text=await response.text();
  if(!response.ok)throw new Error(`storage upload failed (${response.status||'unknown'})`);
  let document;
  try{
    const lines=text.trim().split(/\r?\n/).filter(Boolean);
    document=JSON.parse(lines.at(-1)||'');
  }catch{throw new Error('storage provider returned invalid JSON')}
  return checkedCid(document.Hash||document.cid||document.IpfsHash||document.data?.cid);
}

function multipart(file){
  const form=new FormData();
  form.set('file',new Blob([file.bytes],{type:file.mime}),file.name);
  return form;
}

export function createKuboStorage({apiUrl='http://127.0.0.1:5001/api/v0/add',gatewayBase,fetchImpl=fetch}={}){
  let endpoint;try{endpoint=new URL(apiUrl)}catch{throw new Error('Kubo API URL invalid')}
  if(endpoint.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname)||endpoint.username||endpoint.password||endpoint.hash||endpoint.pathname!=='/api/v0/add')throw new Error('Kubo API must be a loopback /api/v0/add endpoint');
  endpoint.searchParams.set('cid-version','1');
  endpoint.searchParams.set('pin','true');
  endpoint.searchParams.set('wrap-with-directory','false');
  const gateway=checkedGatewayBase(gatewayBase);
  return Object.freeze({
    provider:'kubo',gatewayBase:gateway,
    async put(input){
      const file=checkedFile(input);
      const response=await fetchImpl(endpoint.toString(),{method:'POST',body:multipart(file)});
      return {cid:await responseCid(response)};
    },
  });
}

export function createLighthouseStorage({apiKey,gatewayBase,storageType='lifetime',fetchImpl=fetch}={}){
  if(typeof apiKey!=='string'||apiKey.length<8)throw new Error('Lighthouse API key is not configured');
  if(!['annual','lifetime'].includes(storageType))throw new Error('Lighthouse storage type is invalid');
  const gateway=providerGateway('lighthouse',gatewayBase);
  const endpoint=new URL('https://upload.lighthouse.storage/api/v0/add');
  endpoint.searchParams.set('cid-version','1');
  return Object.freeze({
    provider:'lighthouse',gatewayBase:gateway,
    async put(input){
      const file=checkedFile(input);
      const response=await fetchImpl(endpoint.toString(),{
        method:'POST',body:multipart(file),
        headers:{Authorization:`Bearer ${apiKey}`,'X-Storage-Type':storageType},
      });
      return {cid:await responseCid(response)};
    },
  });
}

export function createPinataStorage({jwt,gatewayBase,fetchImpl=fetch}={}){
  if(typeof jwt!=='string'||jwt.length<16)throw new Error('Pinata JWT is not configured');
  const gateway=providerGateway('pinata',gatewayBase);
  return Object.freeze({
    provider:'pinata',gatewayBase:gateway,
    async put(input){
      const file=checkedFile(input),form=multipart(file);
      form.set('network','public');form.set('name',file.name);form.set('cid_version','v1');
      const response=await fetchImpl('https://uploads.pinata.cloud/v3/files',{
        method:'POST',body:form,headers:{Authorization:`Bearer ${jwt}`},
      });
      return {cid:await responseCid(response)};
    },
  });
}

export function createStorageFromEnvironment({env=process.env,fetchImpl=fetch}={}){
  const provider=String(env.IPFS_STORAGE_PROVIDER||'lighthouse').toLowerCase();
  if(provider==='kubo')return createKuboStorage({
    apiUrl:env.KUBO_API_URL||'http://127.0.0.1:5001/api/v0/add',
    gatewayBase:env.IPFS_GATEWAY_BASE,fetchImpl,
  });
  if(provider==='lighthouse')return createLighthouseStorage({
    apiKey:env['LIGHTHOUSE'+'_API_KEY'],
    gatewayBase:env.LIGHTHOUSE_GATEWAY_BASE||env.IPFS_GATEWAY_BASE||'https://gateway.lighthouse.storage/ipfs/',
    storageType:env.LIGHTHOUSE_STORAGE_TYPE||'lifetime',fetchImpl,
  });
  if(provider==='pinata')return createPinataStorage({
    jwt:env.PINATA_JWT,gatewayBase:env.PINATA_GATEWAY_BASE||env.IPFS_GATEWAY_BASE||'https://gateway.pinata.cloud/ipfs/',fetchImpl,
  });
  throw new Error('storage provider is not supported');
}

function storageFilename(profile){
  const clean=value=>String(value||'').replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g,'');
  const symbol=(clean(profile?.symbol)||'token').slice(0,32);
  const mint=(clean(profile?.mint)||'metadata').slice(0,64);
  return `${symbol}-${mint}-metadata.json`;
}

export async function uploadLogoAndMetadata({image,profile,currentMetadata,storage}){
  if(!storage||typeof storage.put!=='function')throw new Error('storage adapter is not configured');
  const source=currentMetadata&&typeof currentMetadata==='object'&&!Array.isArray(currentMetadata)?currentMetadata:{};
  const imageFile=checkedFile(image);
  const imageCid=(await storage.put(imageFile)).cid;
  checkedCid(imageCid);
  const imageUri=`${storage.gatewayBase}${imageCid}`;
  const metadataDocument={...structuredClone(source),image:imageUri};
  const metadataBytes=textEncoder.encode(JSON.stringify(metadataDocument));
  const metadataCid=(await storage.put({
    bytes:metadataBytes,mime:'application/json',name:storageFilename(profile),
  })).cid;
  checkedCid(metadataCid);
  return Object.freeze({
    imageCid,imageUri,metadataCid,metadataUri:`${storage.gatewayBase}${metadataCid}`,metadataDocument,
  });
}
