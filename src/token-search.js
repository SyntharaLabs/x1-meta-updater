function safeQuery(query){
  const value=String(query||'').trim();
  if(!value||value.length>80)throw new Error('Enter a token name, symbol, or address.');
  return value;
}

export async function queryTokenIndex(query,{fetchImpl=globalThis.fetch}={}){
  const value=safeQuery(query);
  const url=`/api/tokens?${new URLSearchParams({q:value}).toString()}`;
  const response=await fetchImpl(url,{headers:{Accept:'application/json'}});
  if(!response?.ok)throw new Error('Token search is temporarily unavailable.');
  const body=await response.json();
  if(!Array.isArray(body?.tokens))throw new Error('Token search returned an invalid response.');
  return body.tokens.filter(token=>token&&typeof token.mint==='string'&&typeof token.name==='string'&&typeof token.symbol==='string');
}

export function rankTokenChoices(entries,query=''){
  const value=String(query||'').trim().toLowerCase();
  const score=entry=>{
    if(!value)return 9;
    const symbol=String(entry?.symbol||'').toLowerCase();
    const name=String(entry?.name||'').toLowerCase();
    const mint=String(entry?.mint||'').toLowerCase();
    if(mint===value)return -1;
    if(symbol===value)return 0;
    if(name===value)return 1;
    if(symbol.startsWith(value))return 2;
    if(name.startsWith(value))return 3;
    if(mint.startsWith(value))return 4;
    if(symbol.includes(value))return 5;
    if(name.includes(value))return 6;
    return 9;
  };
  return [...(Array.isArray(entries)?entries:[])].sort((a,b)=>
    score(a)-score(b)
    ||String(a.symbol||'').localeCompare(String(b.symbol||''))
    ||String(a.name||'').localeCompare(String(b.name||''))
    ||String(a.mint||'').localeCompare(String(b.mint||''))
  );
}

export function mergeTokenChoices(remote,local){
  const byMint=new Map();
  for(const entry of Array.isArray(remote)?remote:[]){if(entry?.mint)byMint.set(entry.mint,{...entry})}
  for(const entry of Array.isArray(local)?local:[]){if(entry?.mint)byMint.set(entry.mint,{...byMint.get(entry.mint),...entry})}
  return [...byMint.values()].sort((a,b)=>String(a.symbol||a.name||a.mint).localeCompare(String(b.symbol||b.name||b.mint)));
}
