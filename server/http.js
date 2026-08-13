export async function readJsonBody(request,maxBytes=1_500_000){
  const declared=Number(request.headers?.['content-length']||0);
  if(Number.isFinite(declared)&&declared>maxBytes)throw new Error('request body too large');
  if(request.body&&typeof request.body==='object'&&!Buffer.isBuffer(request.body))return request.body;
  if(typeof request.body==='string'){
    if(Buffer.byteLength(request.body)>maxBytes)throw new Error('request body too large');
    return JSON.parse(request.body);
  }
  const chunks=[];let total=0;
  for await(const chunk of request){total+=chunk.length;if(total>maxBytes)throw new Error('request body too large');chunks.push(chunk)}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function requestOrigin(request){return String(request.headers?.origin||'')}
export function requireAllowedOrigin(request,allowed){
  const origin=requestOrigin(request);
  if(!allowed||origin!==allowed)throw new Error('request origin is not allowed');
  return origin;
}
export function sendJson(response,status,value){
  const body=JSON.stringify(value);
  response.statusCode=status;
  response.setHeader('content-type','application/json; charset=utf-8');
  response.setHeader('cache-control','no-store');
  response.setHeader('x-content-type-options','nosniff');
  response.end(body);
}
export function safeApiError(error){
  const message=String(error?.message||'request failed');
  if(/not configured/.test(message))return {status:503,message:'Upload service is not configured.'};
  if(/too large|logo is too large/.test(message))return {status:413,message:'Logo upload is too large.'};
  return {status:400,message:message.slice(0,160)};
}
