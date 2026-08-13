import {fetchApprovedX1NinjaProfile} from '../server/x1-ninja-profile.js';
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
    const profile=await fetchApprovedX1NinjaProfile(queryValue(request,'mint'));
    return sendJson(response,200,{profile});
  }catch(error){
    const safe=safeApiError(error);
    return sendJson(response,safe.status,{error:safe.message});
  }
}
