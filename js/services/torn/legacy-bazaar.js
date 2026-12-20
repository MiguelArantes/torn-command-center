'use strict';
async function fetchOwnBazaarV1(){
 const url=new URL('https://api.torn.com/user/');url.searchParams.set('selections','bazaar');url.searchParams.set('key',key);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const r=await fetch(url.toString(),{headers:{Accept:'application/json','Authorization':'ApiKey '+key},cache:'no-store',signal:controller.signal});const j=await r.json();if(j?.error)throw Error('API v1 '+(j.error.code??'')+': '+(j.error.error||'Error'));if(!r.ok)throw Error('HTTP '+r.status);return j}catch(e){return {_error:e.name==='AbortError'?'The alternative Bazaar request timed out.':e.message||'The alternative request failed.'}}finally{clearTimeout(timer)}
}
