import {checkX1NinjaUpdateEligibility} from '../server/x1-ninja-profile.js';
import {sendJson,safeApiError} from '../server/http.js';

function queryValue(request,name){
  if(typeof request.query?.[name]==='string')return request.query[name];
  return new URL(request.url||'/',`https://${request.headers?.host||'localhost'}`).searchParams.get(name)||'';
}

export default async function handler(request,response){
  if(request.method!=='GET'){
    response.setHeader('allow','GET');
    return sendJson(response,405,{error:'Method not allowed.'});
  }
  try{
    const eligible=await checkX1NinjaUpdateEligibility({mint:queryValue(request,'mint'),wallet:queryValue(request,'wallet')});
    return sendJson(response,200,{eligible});
  }catch(error){
    const safe=safeApiError(error);
    return sendJson(response,safe.status,{error:safe.message});
  }
}
