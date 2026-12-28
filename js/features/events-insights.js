'use strict';
// Seasonal event snapshots and City Finds analytics. All data is read directly from Torn API v2.
const CITY_FINDS_STORE='tcc_city_finds_history_v1';
const CITY_FINDS_CURSOR='tcc_city_finds_cursor_v1';
let cityFindsLoaded=false,eventInsightsLoaded=false,cityFindsBusy=false;
let cityFindRows=readJSON(CITY_FINDS_STORE,[]);
let cityFindCursor=readJSON(CITY_FINDS_CURSOR,null);
let cityFindItems={},cityFindLogCategory=null;

function apiRoot(payload){return payload?.data&&typeof payload.data==='object'?payload.data:payload}
function rowsFrom(payload,keys){const root=apiRoot(payload);for(const key of keys){const value=root?.[key];if(Array.isArray(value))return value;if(value&&typeof value==='object')return Object.entries(value).map(([id,row])=>typeof row==='string'?{id,title:row}:{id,...(row||{})})}return []}
function cityFindMoney(value){const n=Number(value);return Number.isFinite(n)&&n>0?'$'+Math.round(n).toLocaleString('en-US'):'Price unavailable'}
function cityFindEscape(value){return esc(String(value??''))}
function parseLogCategories(payload){return rowsFrom(payload,['logcategories','log_categories','categories']).map(x=>({id:String(x.id??x.value??''),title:String(x.title??x.name??'')})).filter(x=>x.id&&x.title)}
function extractLogItems(entry){
 const data=entry?.data||entry?.details?.data||{},found=[];
 const add=(raw,qty)=>{const id=raw&&typeof raw==='object'?(raw.id??raw.item_id??raw.item):raw;if(id!=null&&/^\d+$/.test(String(id)))found.push({itemId:String(id),qty:Math.max(1,Number(qty)||1)})};
 if(Array.isArray(data.items))data.items.forEach(x=>add(x,x?.qty??x?.quantity??1));
 if(data.item!=null||data.item_id!=null)add(data.item??data.item_id,data.quantity??data.qty??1);
 return found;
}
function normalizeLogRows(payload){
 const root=apiRoot(payload),raw=root?.log??root?.logs??[];
 if(Array.isArray(raw))return raw;
 if(raw&&typeof raw==='object')return Object.entries(raw).map(([id,row])=>({id,...row}));
 return [];
}
function saveCityFindHistory(){localStorage.setItem(CITY_FINDS_STORE,JSON.stringify(cityFindRows));localStorage.setItem(CITY_FINDS_CURSOR,JSON.stringify(cityFindCursor))}
async function loadCityFindCatalog(force=false){
 const d=await api('/torn/items',{},force?{force:true}:{});
 const items=rowsFrom(d,['items']),map={};
 items.forEach(item=>{const id=String(item.id??item.item_id??'');if(id)map[id]={id,name:item.name||('Item #'+id),marketValue:Number(item.market_value??item.market_price??item.price??0)||0,circulation:Number(item.circulation??item.in_circulation??item.circulation_count??0)||0}});
 cityFindItems=map;return map;
}
async function loadCityFindMarketPrices(force=false){
 const ids=[...new Set(cityFindRows.map(row=>String(row.itemId)).filter(Boolean))];
 let next=0;
 const worker=async()=>{
  while(next<ids.length){
   const id=ids[next++],item=cityFindItems[id]||(cityFindItems[id]={id,name:'Item #'+id,circulation:0,marketValue:null});
   try{
    const data=await fetchWeav3rMarket(id,force);
    const prices=(data.listings||[]).filter(x=>!x.sponsored).map(x=>Number(x.price)).filter(x=>Number.isFinite(x)&&x>0);
    item.marketValue=prices.length?Math.min(...prices):null;
   }catch(e){item.marketValue=null}
  }
 };
 await Promise.all(Array.from({length:Math.min(3,ids.length)},()=>worker()));
}
async function resolveCityFindCategory(force=false){
 const d=await api('/torn/logcategories',{},force?{force:true}:{});
 const match=parseLogCategories(d).find(x=>/city\s*find|city\s*finds/i.test(x.title));
 if(!match)throw Error('Could not identify the City Finds log category in Torn API.');
 cityFindLogCategory=match.id;return match.id;
}
async function fetchCityFindLogPage(cursor){
 const params={cat:cityFindLogCategory,limit:100};
 if(cursor?.nanostamp)params.nanostamp=cursor.nanostamp;
 else if(cursor?.to)params.to=cursor.to;
 const d=await api('/user/log',params),root=apiRoot(d);
 return {entries:normalizeLogRows(d),nanostamp:root?._metadata?.nanostamp||null};
}
async function loadCityFinds(force=false){
 if(cityFindsBusy)return;
 const status=$('cityFindsStatus'),summary=$('cityFindsSummary');
 if(!status||!summary)return;
 if(!key){status.textContent='Connect a Torn API key with user:log, torn:logcategories and torn:items access.';return}
 cityFindsBusy=true;status.textContent='Syncing City Finds from Torn API…';
 try{
  if(!Object.keys(cityFindItems).length||force)await loadCityFindCatalog(force);
  if(!cityFindLogCategory)await resolveCityFindCategory(force);
  let pages=0,added=0,hasMore=true;const wasComplete=!!cityFindCursor?.complete;
  const seen=new Set(cityFindRows.map(x=>String(x.logId)));
  while(pages<20&&hasMore){
   const page=await fetchCityFindLogPage(cityFindCursor);const entries=page.entries;pages++;
   if(!entries.length){hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true};break}
   let pageOldest=Infinity;
   for(const entry of entries){
    const ts=Number(entry.timestamp)||0;if(ts>0)pageOldest=Math.min(pageOldest,ts);
    const details=entry.details||{},title=String(details.title||entry.title||''),category=String(details.category||entry.category||'');
    if(/dump|trash|scavenge/i.test(title+' '+category))continue;
    const items=extractLogItems(entry);if(!items.length)continue;
    const logId=String(entry.id??entry.log_id??(ts+'_'+JSON.stringify(entry.data||{})));
    if(seen.has(logId))continue;seen.add(logId);
    items.forEach(item=>cityFindRows.push({logId,timestamp:ts,itemId:item.itemId,qty:item.qty}));
    added++;
   }
   if(wasComplete){hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true}}
   else if(entries.length<100){hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true}}
   else if(page.nanostamp)cityFindCursor={to:null,nanostamp:page.nanostamp,complete:false}
   else if(pageOldest!==Infinity)cityFindCursor={to:Math.max(0,pageOldest-1),nanostamp:null,complete:false}
   else {hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true}}
   saveCityFindHistory();
  }
  status.textContent='Refreshing current item prices from TornW3B…';
  await loadCityFindMarketPrices(force);
  cityFindsLoaded=true;renderCityFinds();
  status.textContent=pages+' API page(s) checked · '+added+' new log(s) · '+cityFindRows.length+' item entries'+(cityFindCursor?.complete?' · History complete':' · More history available; sync again to continue');
 }catch(e){status.textContent='City Finds unavailable: '+(e.message||'API error');renderCityFinds()}
 finally{cityFindsBusy=false}
}
function renderCityFinds(){
 const summary=$('cityFindsSummary');if(!summary)return;
 const counts={},firstTs=cityFindRows.reduce((m,x)=>Math.min(m,Number(x.timestamp)||m),Infinity);
 let totalItems=0;
 cityFindRows.forEach(row=>{const id=String(row.itemId),qty=Math.max(1,Number(row.qty)||1),item=cityFindItems[id]||{name:'Item #'+id,marketValue:null,circulation:0};if(!counts[id])counts[id]={id,name:item.name,qty:0,value:item.marketValue,circulation:item.circulation};counts[id].qty+=qty;totalItems+=qty});
 const now=Math.floor(Date.now()/1000),cutoff=now-30*86400;
 const recentRows=cityFindRows.filter(row=>Number(row.timestamp)>=cutoff);
 let value30=0,priced30=0,unpriced30=0;
 recentRows.forEach(row=>{const item=cityFindItems[String(row.itemId)],qty=Math.max(1,Number(row.qty)||1),price=Number(item?.marketValue);if(Number.isFinite(price)&&price>0){value30+=price*qty;priced30+=qty}else unpriced30+=qty});
 const days=Number.isFinite(firstTs)?Math.max(1,Math.ceil((now-firstTs)/86400)):0;
 const rarest=Object.values(counts).filter(x=>x.circulation>0).sort((a,b)=>a.circulation-b.circulation)[0];
 const common=Object.values(counts).sort((a,b)=>b.qty-a.qty)[0];
 summary.innerHTML=[
  ['Days tracked',days?days.toLocaleString('en-US'):'—','Since first logged find'],
  ['Items found',totalItems.toLocaleString('en-US'),'Across '+cityFindRows.length.toLocaleString('en-US')+' log entries'],
  ['Last 30 days',cityFindMoney(value30),priced30.toLocaleString('en-US')+' items priced · '+unpriced30.toLocaleString('en-US')+' without a market price']
 ].map(x=>'<div class="card"><div class="klabel">'+x[0]+'</div><div class="kpi">'+x[1]+'</div><div class="tiny">'+x[2]+'</div></div>').join('');
 $('cityFindsRarest').innerHTML=rarest?'<div class="item"><strong>'+cityFindEscape(rarest.name)+'</strong><small>'+rarest.circulation.toLocaleString('en-US')+' in circulation · '+rarest.qty.toLocaleString('en-US')+' found · '+cityFindMoney(rarest.value)+'/item</small></div>':'<div class="empty">Circulation data is not available for the found items.</div>';
 $('cityFindsCommon').innerHTML=common?'<div class="item"><strong>'+cityFindEscape(common.name)+'</strong><small>'+common.qty.toLocaleString('en-US')+' found · '+cityFindMoney(common.value)+'/item</small></div>':'<div class="empty">No City Finds have been imported yet.</div>';
 $('cityFindsRecent').innerHTML=cityFindRows.slice().sort((a,b)=>b.timestamp-a.timestamp).slice(0,12).map(row=>{const item=cityFindItems[row.itemId]||{name:'Item #'+row.itemId,marketValue:null};const price=Number(item.marketValue),value=Number.isFinite(price)&&price>0?cityFindMoney(price*row.qty):'Price unavailable';return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+cityFindEscape(item.name)+'</strong><span class="pill">× '+row.qty+'</span></div><small>'+new Date(row.timestamp*1000).toLocaleString('en-GB')+' · '+value+'</small></div>'}).join('')||'<div class="empty">No recent finds.</div>';
}
function eventMetricEntries(payload,type){
 const root=apiRoot(payload),found=[];
 const aliases={
  coupons:'Coupons',bucks:'Bucks',bronze:'Bronze keys',silver:'Silver keys',golden:'Golden keys',
  hats:'Hats',ornaments:'Ornaments','snow globes':'Snow globes',snow_globes:'Snow globes',
  current:'Treats available',total:'Treats collected',basket_upgrades:'Basket upgrades'
 };
 const wanted=type==='christmas'
  ?new Set(['coupons','bucks','bronze','silver','golden','hats','ornaments','snow globes','snow_globes'])
  :new Set(['current','total','basket_upgrades']);
 const visit=(obj,path=[],depth=0)=>{
  if(!obj||typeof obj!=='object'||depth>5)return;
  if(Array.isArray(obj)){const key=path[path.length-1]||'';if(wanted.has(key.toLowerCase().replace(/_/g,' '))&&obj.length)found.push({label:aliases[key]||key,value:obj.length});return}
  Object.entries(obj).forEach(([key,value])=>{
   const normalized=key.toLowerCase().replace(/_/g,' ');
   if(value&&typeof value==='object')visit(value,[...path,key],depth+1);
   else if(wanted.has(normalized)&&Number.isFinite(Number(value))){
    const label=aliases[key]||aliases[normalized]||key;
    if(!found.some(x=>x.label===label))found.push({label,value:Number(value)});
   }
  });
 };
 visit(root);
 return found.filter(x=>x.value>0);
}
function eventMetricMarkup(metrics){
 if(!metrics.length)return '<div class="event-no-data">No reward progress available.</div>';
 return '<div class="event-metrics">'+metrics.map(x=>'<div class="event-metric"><span>'+cityFindEscape(x.label)+'</span><strong>'+Number(x.value).toLocaleString('en-US')+'</strong></div>').join('')+'</div>';
}
function renderSeasonalCard(title,icon,metrics,footnote=''){
 return '<article class="event-reward-card"><div class="event-reward-heading"><span class="event-reward-icon">'+icon+'</span><strong>'+title+'</strong></div>'+eventMetricMarkup(metrics)+(footnote?'<div class="event-reward-footnote">'+cityFindEscape(footnote)+'</div>':'')+'</article>';
}
async function loadEventLogSummary(regex,force){
 const cats=await api('/torn/logcategories',{},force?{force:true}:{});
 const category=parseLogCategories(cats).find(x=>regex.test(x.title));
 if(!category)return {count:0};
 const logs=await api('/user/log',{cat:category.id,limit:100});
 return {count:normalizeLogRows(logs).length};
}
async function loadEventInsights(force=false){
 if(eventInsightsLoaded&&!force)return;
 const status=$('eventInsightsStatus'),grid=$('eventInsightsGrid');if(!status||!grid)return;
 if(!key){status.textContent='API key required';return}
 status.textContent='Updating…';
 const [christmas,halloween,easter]=await Promise.all([
  safe('/user/christmastown',{},force?{force:true}:{}),
  safe('/user/halloween',{},force?{force:true}:{}),
  loadEventLogSummary(/easter|egg hunt/i,force).catch(e=>({error:e.message}))
 ]);
 const christmasMetrics=christmas._error?[]:eventMetricEntries(christmas,'christmas');
 const halloweenMetrics=halloween._error?[]:eventMetricEntries(halloween,'halloween');
 const easterMetrics=easter.error?[]:[{label:'Activity records',value:easter.count}].filter(x=>x.value>0);
 grid.innerHTML=[
  renderSeasonalCard('Easter Eggs','🥚',easterMetrics),
  renderSeasonalCard('Christmas Town','❄️',christmasMetrics),
  renderSeasonalCard('Trick or Treat','👻',halloweenMetrics)
 ].join('');
 status.textContent='Updated '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 eventInsightsLoaded=true;
}
+Math.round(n).toLocaleString('en-US'):'Price unavailable'}
function cityFindEscape(value){return esc(String(value??''))}
function parseLogCategories(payload){return rowsFrom(payload,['logcategories','log_categories','categories']).map(x=>({id:String(x.id??x.value??''),title:String(x.title??x.name??'')})).filter(x=>x.id&&x.title)}
function extractLogItems(entry){
 const data=entry?.data||entry?.details?.data||{},found=[];
 const add=(raw,qty)=>{const id=raw&&typeof raw==='object'?(raw.id??raw.item_id??raw.item):raw;if(id!=null&&/^\d+$/.test(String(id)))found.push({itemId:String(id),qty:Math.max(1,Number(qty)||1)})};
 if(Array.isArray(data.items))data.items.forEach(x=>add(x,x?.qty??x?.quantity??1));
 if(data.item!=null||data.item_id!=null)add(data.item??data.item_id,data.quantity??data.qty??1);
 return found;
}
function normalizeLogRows(payload){
 const root=apiRoot(payload),raw=root?.log??root?.logs??[];
 if(Array.isArray(raw))return raw;
 if(raw&&typeof raw==='object')return Object.entries(raw).map(([id,row])=>({id,...row}));
 return [];
}
function saveCityFindHistory(){localStorage.setItem(CITY_FINDS_STORE,JSON.stringify(cityFindRows));localStorage.setItem(CITY_FINDS_CURSOR,JSON.stringify(cityFindCursor))}
async function loadCityFindCatalog(force=false){
 const d=await api('/torn/items',{},force?{force:true}:{});
 const items=rowsFrom(d,['items']),map={};
 items.forEach(item=>{const id=String(item.id??item.item_id??'');if(id)map[id]={id,name:item.name||('Item #'+id),marketValue:Number(item.market_value??item.market_price??item.price??0)||0,circulation:Number(item.circulation??item.in_circulation??item.circulation_count??0)||0}});
 cityFindItems=map;return map;
}
async function resolveCityFindCategory(force=false){
 const d=await api('/torn/logcategories',{},force?{force:true}:{});
 const match=parseLogCategories(d).find(x=>/city\s*find|city\s*finds/i.test(x.title));
 if(!match)throw Error('Could not identify the City Finds log category in Torn API.');
 cityFindLogCategory=match.id;return match.id;
}
async function fetchCityFindLogPage(cursor){
 const params={cat:cityFindLogCategory,limit:100};
 if(cursor?.nanostamp)params.nanostamp=cursor.nanostamp;
 else if(cursor?.to)params.to=cursor.to;
 const d=await api('/user/log',params),root=apiRoot(d);
 return {entries:normalizeLogRows(d),nanostamp:root?._metadata?.nanostamp||null};
}
async function loadCityFinds(force=false){
 if(cityFindsBusy)return;
 const status=$('cityFindsStatus'),summary=$('cityFindsSummary');
 if(!status||!summary)return;
 if(!key){status.textContent='Connect a Torn API key with user:log, torn:logcategories and torn:items access.';return}
 cityFindsBusy=true;status.textContent='Syncing City Finds from Torn API…';
 try{
  if(!Object.keys(cityFindItems).length||force)await loadCityFindCatalog(force);
  if(!cityFindLogCategory)await resolveCityFindCategory(force);
  let pages=0,added=0,hasMore=true;const wasComplete=!!cityFindCursor?.complete;
  const seen=new Set(cityFindRows.map(x=>String(x.logId)));
  while(pages<20&&hasMore){
   const page=await fetchCityFindLogPage(cityFindCursor);const entries=page.entries;pages++;
   if(!entries.length){hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true};break}
   let pageOldest=Infinity;
   for(const entry of entries){
    const ts=Number(entry.timestamp)||0;if(ts>0)pageOldest=Math.min(pageOldest,ts);
    const details=entry.details||{},title=String(details.title||entry.title||''),category=String(details.category||entry.category||'');
    if(/dump|trash|scavenge/i.test(title+' '+category))continue;
    const items=extractLogItems(entry);if(!items.length)continue;
    const logId=String(entry.id??entry.log_id??(ts+'_'+JSON.stringify(entry.data||{})));
    if(seen.has(logId))continue;seen.add(logId);
    items.forEach(item=>cityFindRows.push({logId,timestamp:ts,itemId:item.itemId,qty:item.qty}));
    added++;
   }
   if(wasComplete){hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true}}
   else if(entries.length<100){hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true}}
   else if(page.nanostamp)cityFindCursor={to:null,nanostamp:page.nanostamp,complete:false}
   else if(pageOldest!==Infinity)cityFindCursor={to:Math.max(0,pageOldest-1),nanostamp:null,complete:false}
   else {hasMore=false;cityFindCursor={to:null,nanostamp:null,complete:true}}
   saveCityFindHistory();
  }
  cityFindsLoaded=true;renderCityFinds();
  status.textContent=pages+' API page(s) checked · '+added+' new log(s) · '+cityFindRows.length+' item entries'+(cityFindCursor?.complete?' · History complete':' · More history available; sync again to continue');
 }catch(e){status.textContent='City Finds unavailable: '+(e.message||'API error');renderCityFinds()}
 finally{cityFindsBusy=false}
}
function renderCityFinds(){
 const summary=$('cityFindsSummary');if(!summary)return;
 const counts={},firstTs=cityFindRows.reduce((m,x)=>Math.min(m,Number(x.timestamp)||m),Infinity);
 let totalItems=0,totalValue=0;
 cityFindRows.forEach(row=>{const id=String(row.itemId),qty=Math.max(1,Number(row.qty)||1),item=cityFindItems[id]||{name:'Item #'+id,marketValue:0,circulation:0};if(!counts[id])counts[id]={id,name:item.name,qty:0,value:item.marketValue,circulation:item.circulation};counts[id].qty+=qty;totalItems+=qty;totalValue+=qty*item.marketValue});
 const days=Number.isFinite(firstTs)?Math.max(1,Math.ceil((Date.now()/1000-firstTs)/86400)):0;
 const rarest=Object.values(counts).filter(x=>x.circulation>0).sort((a,b)=>a.circulation-b.circulation)[0];
 const common=Object.values(counts).sort((a,b)=>b.qty-a.qty)[0];
 summary.innerHTML=[
  ['Days tracked',days?days.toLocaleString('en-US'):'—','Since first logged find'],
  ['Items found',totalItems.toLocaleString('en-US'),'Across '+cityFindRows.length.toLocaleString('en-US')+' log entries']
 ].map(x=>'<div class="card"><div class="klabel">'+x[0]+'</div><div class="kpi">'+x[1]+'</div><div class="tiny">'+x[2]+'</div></div>').join('');
 $('cityFindsRarest').innerHTML=rarest?'<div class="item"><strong>'+cityFindEscape(rarest.name)+'</strong><small>'+rarest.circulation.toLocaleString('en-US')+' in circulation · '+rarest.qty.toLocaleString('en-US')+' found · '+cityFindMoney(rarest.value)+'/item</small></div>':'<div class="empty">Circulation data is not available for the found items.</div>';
 $('cityFindsCommon').innerHTML=common?'<div class="item"><strong>'+cityFindEscape(common.name)+'</strong><small>'+common.qty.toLocaleString('en-US')+' found · '+cityFindMoney(common.value)+'/item</small></div>':'<div class="empty">No City Finds have been imported yet.</div>';
 $('cityFindsRecent').innerHTML=cityFindRows.slice().sort((a,b)=>b.timestamp-a.timestamp).slice(0,12).map(row=>{const item=cityFindItems[row.itemId]||{name:'Item #'+row.itemId,marketValue:0};return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+cityFindEscape(item.name)+'</strong><span class="pill">× '+row.qty+'</span></div><small>'+new Date(row.timestamp*1000).toLocaleString('en-GB')+' · '+cityFindMoney(item.marketValue*row.qty)+'</small></div>'}).join('')||'<div class="empty">No recent finds.</div>';
}
function eventMetricEntries(payload,type){
 const root=apiRoot(payload),found=[];
 const aliases={
  coupons:'Coupons',bucks:'Bucks',bronze:'Bronze keys',silver:'Silver keys',golden:'Golden keys',
  hats:'Hats',ornaments:'Ornaments','snow globes':'Snow globes',snow_globes:'Snow globes',
  current:'Treats available',total:'Treats collected',basket_upgrades:'Basket upgrades'
 };
 const wanted=type==='christmas'
  ?new Set(['coupons','bucks','bronze','silver','golden','hats','ornaments','snow globes','snow_globes'])
  :new Set(['current','total','basket_upgrades']);
 const visit=(obj,path=[],depth=0)=>{
  if(!obj||typeof obj!=='object'||depth>5)return;
  if(Array.isArray(obj)){const key=path[path.length-1]||'';if(wanted.has(key.toLowerCase().replace(/_/g,' '))&&obj.length)found.push({label:aliases[key]||key,value:obj.length});return}
  Object.entries(obj).forEach(([key,value])=>{
   const normalized=key.toLowerCase().replace(/_/g,' ');
   if(value&&typeof value==='object')visit(value,[...path,key],depth+1);
   else if(wanted.has(normalized)&&Number.isFinite(Number(value))){
    const label=aliases[key]||aliases[normalized]||key;
    if(!found.some(x=>x.label===label))found.push({label,value:Number(value)});
   }
  });
 };
 visit(root);
 return found.filter(x=>x.value>0);
}
function eventMetricMarkup(metrics){
 if(!metrics.length)return '<div class="event-no-data">No reward progress available.</div>';
 return '<div class="event-metrics">'+metrics.map(x=>'<div class="event-metric"><span>'+cityFindEscape(x.label)+'</span><strong>'+Number(x.value).toLocaleString('en-US')+'</strong></div>').join('')+'</div>';
}
function renderSeasonalCard(title,icon,metrics,footnote=''){
 return '<article class="event-reward-card"><div class="event-reward-heading"><span class="event-reward-icon">'+icon+'</span><strong>'+title+'</strong></div>'+eventMetricMarkup(metrics)+(footnote?'<div class="event-reward-footnote">'+cityFindEscape(footnote)+'</div>':'')+'</article>';
}
async function loadEventLogSummary(regex,force){
 const cats=await api('/torn/logcategories',{},force?{force:true}:{});
 const category=parseLogCategories(cats).find(x=>regex.test(x.title));
 if(!category)return {count:0};
 const logs=await api('/user/log',{cat:category.id,limit:100});
 return {count:normalizeLogRows(logs).length};
}
async function loadEventInsights(force=false){
 if(eventInsightsLoaded&&!force)return;
 const status=$('eventInsightsStatus'),grid=$('eventInsightsGrid');if(!status||!grid)return;
 if(!key){status.textContent='API key required';return}
 status.textContent='Updating…';
 const [christmas,halloween,easter]=await Promise.all([
  safe('/user/christmastown',{},force?{force:true}:{}),
  safe('/user/halloween',{},force?{force:true}:{}),
  loadEventLogSummary(/easter|egg hunt/i,force).catch(e=>({error:e.message}))
 ]);
 const christmasMetrics=christmas._error?[]:eventMetricEntries(christmas,'christmas');
 const halloweenMetrics=halloween._error?[]:eventMetricEntries(halloween,'halloween');
 const easterMetrics=easter.error?[]:[{label:'Activity records',value:easter.count}].filter(x=>x.value>0);
 grid.innerHTML=[
  renderSeasonalCard('Easter Eggs','🥚',easterMetrics),
  renderSeasonalCard('Christmas Town','❄️',christmasMetrics),
  renderSeasonalCard('Trick or Treat','👻',halloweenMetrics)
 ].join('');
 status.textContent='Updated '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
 eventInsightsLoaded=true;
}
