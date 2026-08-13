import {loadPublicMetadata} from '../server/metadata-preview.js';
import {sendJson,safeApiError} from '../server/http.js';

export default async function handler(request,response){
  if(request.method!=='GET'){
    response.setHeader('allow','GET');
    return sendJson(response,405,{error:'Method not allowed.'});
  }
  try{
    const uri=String(request.query?.uri||'');
    return sendJson(response,200,await loadPublicMetadata(uri));
  }catch(error){
    const safe=safeApiError(error);
    return sendJson(response,safe.status,{error:safe.message});
  }
}
