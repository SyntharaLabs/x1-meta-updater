export function safeUrlText(value){
  if(value===null||value===undefined||value==='')return '—';
  let url;try{url=new URL(String(value))}catch{return 'Source hidden'}
  if(!['https:','http:'].includes(url.protocol))return 'Source hidden';
  return `${url.protocol}//${url.host}${url.pathname}`;
}
