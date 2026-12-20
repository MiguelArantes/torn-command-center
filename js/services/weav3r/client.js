'use strict';
async function fetchWeav3rMarket(id,force=false){
 const cacheKey=String(id),cached=cache.publicBazaar?.[cacheKey];
 if(!force&&cached&&Date.now()-cached.fetchedAt<60000)return cached.data;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  recordApiRequest("weav3r");const response=await fetch('https://weav3r.dev/api/marketplace/'+encodeURIComponent(id),{method:'GET',headers:{'Accept':'application/json'},mode:'cors',cache:'no-store',signal:controller.signal});
  if(!response.ok)throw Error('TornW3B respondeu HTTP '+response.status+'.');
  const data=await response.json();
  if(!data||!Array.isArray(data.listings))throw Error('TornW3B responded, but the expected listings array was missing. Check the public API for this service.');
  cache.publicBazaar[cacheKey]={data,fetchedAt:Date.now()};
  return data;
 }catch(e){
  if(e.name==='AbortError')throw Error('TornW3B request timed out.');
  if(e instanceof TypeError)throw Error('The browser blocked the connection to TornW3B (CORS or network). Open TornW3B using the button below. No scraping or unauthorized proxy will be used.');
  throw e;
 }finally{clearTimeout(timer)}
}
