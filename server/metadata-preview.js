import {lookup as dnsLookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {isIP} from 'node:net';

const MAX_JSON_BYTES=100_000;

function ipv4Public(value){
  const octets=value.split('.').map(Number);if(octets.length!==4||octets.some(n=>!Number.isInteger(n)||n<0||n>255))return false;
  const [a,b,c]=octets;
  if(a===0||a===10||a===127||a>=224)return false;
  if(a===100&&b>=64&&b<=127)return false;
  if(a===169&&b===254)return false;
  if(a===172&&b>=16&&b<=31)return false;
  if(a===192&&(b===0||b===168))return false;
  if(a===198&&(b===18||b===19))return false;
  if((a===192&&b===0&&c===2)||(a===198&&b===51&&c===100)||(a===203&&b===0&&c===113))return false;
  return true;
}

export function isPublicIp(value){
  const family=isIP(value);if(family===4)return ipv4Public(value);if(family!==6)return false;
  const ip=value.toLowerCase();
  if(ip==='::'||ip==='::1'||ip.startsWith('fc')||ip.startsWith('fd')||/^fe[89ab]/.test(ip)||ip.startsWith('ff')||ip.startsWith('2001:db8'))return false;
  if(ip.startsWith('::ffff:'))return ipv4Public(ip.slice(7));
  return true;
}

export function checkedPublicHttpsUrl(value,label='URL'){
  if(typeof value!=='string'||value.length<12||value.length>500)throw new Error(`${label} length is invalid`);
  let parsed;try{parsed=new URL(value)}catch{throw new Error(`${label} is invalid`)}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.hash||!parsed.hostname)throw new Error(`${label} must be a plain HTTPS URL`);
  if(parsed.port&&parsed.port!=='443')throw new Error(`${label} must use the standard HTTPS port`);
  const hostname=parsed.hostname.toLowerCase();
  const ipLiteral=hostname.startsWith('[')&&hostname.endsWith(']')?hostname.slice(1,-1):hostname;
  if(hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||hostname.endsWith('.internal'))throw new Error(`${label} host is not public`);
  if(isIP(ipLiteral)&&!isPublicIp(ipLiteral))throw new Error(`${label} host is not public`);
  return parsed;
}

async function resolvePublicHost(hostname){
  const records=await dnsLookup(hostname,{all:true,verbatim:true});
  if(!records.length||records.some(record=>!isPublicIp(record.address)))throw new Error('Metadata host did not resolve to public addresses');
  return records[0];
}

async function fetchPinnedJson(url){
  const record=await resolvePublicHost(url.hostname);
  return new Promise((resolve,reject)=>{
    const request=httpsRequest(url,{
      method:'GET',headers:{accept:'application/json','user-agent':'X1-Meta-Updater/1.0'},
      lookup:(hostname,options,callback)=>{
        void hostname;
        if(options?.all)callback(null,[record]);else callback(null,record.address,record.family);
      },
    },response=>{
      const status=response.statusCode||0;
      if(status>=300&&status<400){response.resume();return reject(new Error('Metadata URL redirects are not allowed'))}
      if(status<200||status>=300){response.resume();return reject(new Error(`Metadata URL returned HTTP ${status}`))}
      const contentType=String(response.headers['content-type']||'').toLowerCase();
      if(!contentType.includes('application/json')&&!contentType.includes('+json')){response.resume();return reject(new Error('Metadata URL did not return JSON'))}
      const declared=Number(response.headers['content-length']||0);
      if(declared>MAX_JSON_BYTES){response.resume();return reject(new Error('Metadata JSON is too large'))}
      const chunks=[];let total=0;
      response.on('data',chunk=>{total+=chunk.length;if(total>MAX_JSON_BYTES){request.destroy(new Error('Metadata JSON is too large'));return}chunks.push(chunk)});
      response.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{reject(new Error('Metadata URL did not return valid JSON'))}});
      response.on('error',reject);
    });
    request.setTimeout(8_000,()=>request.destroy(new Error('Metadata URL timed out')));
    request.on('error',reject);request.end();
  });
}

export async function loadPublicMetadataDocument(value){
  const uri=checkedPublicHttpsUrl(value,'Metadata URL');
  const data=await fetchPinnedJson(uri);
  if(!data||Array.isArray(data)||typeof data!=='object')throw new Error('Metadata JSON must be an object');
  const image=checkedPublicHttpsUrl(data.image,'Image URL');
  await resolvePublicHost(image.hostname);
  return Object.freeze({uri:uri.href,imageUrl:image.href,name:String(data.name||'').slice(0,128),symbol:String(data.symbol||'').slice(0,32),document:data});
}

export async function loadPublicMetadata(value){
  const {document,...preview}=await loadPublicMetadataDocument(value);
  void document;
  return Object.freeze(preview);
}
