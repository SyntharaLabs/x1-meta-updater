import {fetchX1NinjaTokenSearch} from '../server/token-index.js';

function send(response,status,value,{cache=false}={}){
  response.statusCode=status;
  response.setHeader('content-type','application/json; charset=utf-8');
  response.setHeader('x-content-type-options','nosniff');
  response.setHeader('cache-control',cache
    ?'public, s-maxage=30, stale-while-revalidate=300'
    :'no-store');
  response.end(JSON.stringify(value));
}

function requestQuery(request){
  if(typeof request.query?.q==='string')return request.query.q;
  const url=new URL(request.url||'/',`https://${request.headers?.host||'localhost'}`);
  return url.searchParams.get('q')||'';
}

export default async function handler(request,response){
  if(request.method!=='GET'){
    response.setHeader('allow','GET');
    return send(response,405,{error:'Method not allowed.'});
  }
  try{
    const index=await fetchX1NinjaTokenSearch(requestQuery(request));
    return send(response,200,index,{cache:true});
  }catch(error){
    const invalid=/query is invalid/.test(String(error?.message||''));
    return send(response,invalid?400:503,{error:invalid?'Enter a token name, symbol, or address.':'X1 Ninja token search is temporarily unavailable.'});
  }
}
