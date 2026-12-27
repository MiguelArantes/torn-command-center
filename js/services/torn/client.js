'use strict';
function apiError(j,status){const e=j?.error;if(e)return `${e.code!=null?'API '+e.code+': ':''}${e.error||e.message||'API error'}`;return 'HTTP '+status}
// Cache only slow-changing reference data. Live status, bars, cooldowns, travel and faction activity always go to Torn.
const TORN_CACHE_TTL={
 '/user/basic':300000,
 '/faction/basic':21600000,
 '/torn/items':3600000,
 '/torn/cityshops':60000,
 '/racing/cars':86400000,
 '/racing/carupgrades':86400000,
 '/racing/tracks':86400000
};
const tornResponseCache=new Map(),tornInflight=new Map();
function clearTornResponseCache(){tornResponseCache.clear();tornInflight.clear();}
async function api(path,params={},options={}){
 if(!key)throw Error('Configura a API Key em Technical.');
 if(!tccAccessGranted&&!(path==='/user/basic'&&options.accessCheck===true))throw Error('Access verification required.');
 const u=new URL(API+path);Object.entries(params).forEach(([k,v])=>{if(v!==undefined&&v!==null&&v!=='')u.searchParams.set(k,String(v))});
 const ttl=Number(options.ttl??TORN_CACHE_TTL[path]??0),cacheKey=key+'|'+path+'|'+JSON.stringify(Object.entries(params).filter(([,v])=>v!==undefined&&v!==null&&v!=='').sort(([a],[b])=>a.localeCompare(b)));
 if(!options.force&&ttl>0){const hit=tornResponseCache.get(cacheKey);if(hit&&Date.now()-hit.at<ttl)return hit.data;const pending=tornInflight.get(cacheKey);if(pending)return pending;}
 const request=(async()=>{
  recordApiRequest("torn");
  // Torn supports both Authorization and ?key=. The query key also authenticates browser CORS preflight contexts that otherwise return error 2 for OPTIONS.
  u.searchParams.set('key',key);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const r=await fetch(u.toString(),{headers:{Authorization:'ApiKey '+key,Accept:'application/json','X-Http-Status-Codes':'true'},signal:controller.signal,cache:'no-store'});
   const raw=await r.text();let j;try{j=JSON.parse(raw)}catch{throw Error('Invalid API response (HTTP '+r.status+').')}
   if(j.error){if(Number(j.error.code)===2){keyRejected=true;key='';localStorage.removeItem('tcc_api_key');clearTornResponseCache();if($('apiKey'))$('apiKey').value='';setConnection('Invalid key','bad');}throw Error(apiError(j,r.status))}
   if(!r.ok)throw Error(apiError(j,r.status));
   if(ttl>0)tornResponseCache.set(cacheKey,{at:Date.now(),data:j});
   return j;
  }catch(e){if(e.name==='AbortError')throw Error('Request timed out. Please try again.');if(e instanceof TypeError)throw Error('Network/CORS error. Check your connection and try again.');throw e}
  finally{clearTimeout(timer);tornInflight.delete(cacheKey)}
 })();
 if(!options.force&&ttl>0)tornInflight.set(cacheKey,request);
 return request;
}
