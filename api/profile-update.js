import Busboy from 'busboy';
import {sendJson} from '../server/http.js';

export const config={api:{bodyParser:false}};
const ALLOWED_FIELDS=new Set(['mint','walletAddress','signature','timestamp']);

function sameOrigin(request){
  const origin=String(request.headers?.origin||'');
  const host=String(request.headers?.['x-forwarded-host']||request.headers?.host||'').split(',')[0].trim();
  if(!origin||!host)throw new Error('request origin is not allowed');
  const parsed=new URL(origin);
  const local=(parsed.hostname==='127.0.0.1'||parsed.hostname==='localhost')&&parsed.protocol==='http:';
  if((parsed.protocol!=='https:'&&!local)||parsed.host!==host)throw new Error('request origin is not allowed');
}

export function parseProfileUpdateMultipart(request){
  return new Promise((resolve,reject)=>{
    let done=false,file=null;const fields={};
    const fail=error=>{if(!done){done=true;reject(error instanceof Error?error:new Error(String(error)))}};
    let parser;try{
      parser=Busboy({headers:request.headers,limits:{files:1,fields:4,parts:6,fileSize:1_000_000,fieldSize:1200}});
    }catch(error){fail(new Error('multipart form invalid'));return}
    parser.on('field',(name,value,info)=>{
      if(!ALLOWED_FIELDS.has(name)||info?.valueTruncated)return fail(new Error('multipart field invalid'));
      fields[name]=value;
    });
    parser.on('file',(name,stream,info)=>{
      if(name!=='logo'||file)return fail(new Error('logo file invalid'));
      const chunks=[];let size=0,truncated=false;
      stream.on('limit',()=>{truncated=true});
      stream.on('data',chunk=>{size+=chunk.length;chunks.push(chunk)});
      stream.on('error',fail);
      stream.on('end',()=>{if(truncated||size>1_000_000)return fail(new Error('logo is too large'));file={bytes:new Uint8Array(Buffer.concat(chunks)),mime:info.mimeType,name:info.filename}});
    });
    parser.on('filesLimit',()=>fail(new Error('only one logo is allowed')));
    parser.on('fieldsLimit',()=>fail(new Error('too many form fields')));
    parser.on('partsLimit',()=>fail(new Error('multipart form has too many parts')));
    parser.on('error',fail);
    parser.on('close',()=>{
      if(done)return;
      done=true;
      if(!file)return reject(new Error('logo file required'));
      for(const name of ALLOWED_FIELDS)if(!fields[name])return reject(new Error(`${name} required`));
      resolve({fields,file});
    });
    request.pipe(parser);
  });
}

export default async function handler(request,response){
  void request;
  return sendJson(response,410,{error:'Off-chain profile submission is disabled. Metadata updates are signed and broadcast directly to X1.'});
}
