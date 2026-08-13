function checkedEndpoint(value){
  let endpoint;try{endpoint=new URL(String(value||''))}catch{throw new Error('nonce store is not configured')}
  if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw new Error('nonce store is not configured');
  endpoint.pathname=endpoint.pathname.replace(/\/$/,'');
  return endpoint;
}

function checkedToken(value){
  if(typeof value!=='string'||value.length<8)throw new Error('nonce store is not configured');
  return value;
}

function checkedNonce(value){
  if(typeof value!=='string'||Buffer.from(value,'base64url').length!==16)throw new Error('nonce invalid');
  return value;
}

export function createNonceStoreFromEnvironment({env=process.env,fetchImpl=fetch}={}){
  const endpoint=checkedEndpoint(env.UPSTASH_REDIS_REST_URL||env.KV_REST_API_URL);
  const token=checkedToken(env.UPSTASH_REDIS_REST_TOKEN||env.KV_REST_API_TOKEN);
  return Object.freeze({
    async consume({nonce,expiresAt,now=Date.now()}){
      const canonicalNonce=checkedNonce(nonce);
      if(!Number.isSafeInteger(expiresAt)||!Number.isSafeInteger(now)||expiresAt<=now)throw new Error('authorization expired');
      const ttl=expiresAt-now;
      const key=`x1-meta-updater:nonce:${canonicalNonce}`;
      const url=new URL(`/set/${encodeURIComponent(key)}/1/PX/${ttl}/NX`,endpoint);
      let response,document;
      try{
        response=await fetchImpl(url,{headers:{Authorization:`Bearer ${token}`}});
        document=await response.json();
      }catch{throw new Error('nonce store unavailable')}
      if(!response.ok)throw new Error('nonce store unavailable');
      if(document?.result!=='OK')throw new Error('authorization already used');
    },
  });
}
