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
function cityFindMoney(value){const n=Number(value);return Number.isFinite(n)?'$'+Math.round(n).toLocaleString('en-US'):'—'}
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
 const perDay=days?totalValue/days:0,perItem=totalItems?totalValue/totalItems:0;
 summary.innerHTML=[
  ['Days tracked',days?days.toLocaleString('en-US'):'—','Since first logged find'],
  ['Items found',totalItems.toLocaleString('en-US'),'Across '+cityFindRows.length.toLocaleString('en-US')+' log entries'],
  ['Current total value',cityFindMoney(totalValue),'Using current market values'],
  ['Average / day',days?cityFindMoney(perDay):'—','Current value ÷ days tracked'],
  ['Average / item',totalItems?cityFindMoney(perItem):'—','Current value ÷ items found']
 ].map(x=>'<div class="card"><div class="klabel">'+x[0]+'</div><div class="kpi">'+x[1]+'</div><div class="tiny">'+x[2]+'</div></div>').join('');
 $('cityFindsRarest').innerHTML=rarest?'<div class="item"><strong>'+cityFindEscape(rarest.name)+'</strong><small>'+rarest.circulation.toLocaleString('en-US')+' in circulation · '+rarest.qty.toLocaleString('en-US')+' found · '+cityFindMoney(rarest.value)+'/item</small></div>':'<div class="empty">Circulation data is not available for the found items.</div>';
 $('cityFindsCommon').innerHTML=common?'<div class="item"><strong>'+cityFindEscape(common.name)+'</strong><small>'+common.qty.toLocaleString('en-US')+' found · '+cityFindMoney(common.value)+'/item</small></div>':'<div class="empty">No City Finds have been imported yet.</div>';
 $('cityFindsRecent').innerHTML=cityFindRows.slice().sort((a,b)=>b.timestamp-a.timestamp).slice(0,12).map(row=>{const item=cityFindItems[row.itemId]||{name:'Item #'+row.itemId,marketValue:0};return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+cityFindEscape(item.name)+'</strong><span class="pill">× '+row.qty+'</span></div><small>'+new Date(row.timestamp*1000).toLocaleString('en-GB')+' · '+cityFindMoney(item.marketValue*row.qty)+'</small></div>'}).join('')||'<div class="empty">No recent finds.</div>';
}
function eventValueLines(payload){
 const root=apiRoot(payload),out=[];
 const visit=(obj,prefix='',depth=0)=>{if(!obj||typeof obj!=='object'||depth>2)return;Object.entries(obj).forEach(([k,v])=>{if(v==null)return;const label=(prefix?prefix+' · ':'')+k.replace(/_/g,' ');if(typeof v==='number'||typeof v==='string'||typeof v==='boolean')out.push(label+': '+String(v));else if(Array.isArray(v))out.push(label+': '+v.length+' entries');else visit(v,label,depth+1)})};
 visit(root);return out.slice(0,8);
}
function eventCard(title,icon,payload,error,source){
 if(error)return '<div class="card"><strong>'+icon+' '+title+'</strong><div class="tiny bad" style="margin-top:6px">'+cityFindEscape(error)+'</div></div>';
 const lines=eventValueLines(payload);
 return '<div class="card"><strong>'+icon+' '+title+'</strong><div class="tiny" style="margin-top:6px">'+(lines.length?lines.map(cityFindEscape).join('<br>'):'API connected; no event progress returned.')+'</div><div class="tiny muted" style="margin-top:6px">'+source+'</div></div>';
}
async function loadEventLogSummary(regex,force){
 const cats=await api('/torn/logcategories',{},force?{force:true}:{});
 const category=parseLogCategories(cats).find(x=>regex.test(x.title));
 if(!category)return {count:0};
 const logs=await api('/user/log',{cat:category.id,limit:100});
 const entries=normalizeLogRows(logs);let itemCount=0,totalValue=0,pricedItems=0;
 entries.forEach(entry=>extractLogItems(entry).forEach(item=>{const qty=item.qty||1,price=Number(cityFindItems[item.itemId]?.marketValue)||0;itemCount+=qty;if(price>0){totalValue+=price*qty;pricedItems+=qty}}));
 return {count:entries.length,itemCount,totalValue,pricedItems};
}
async function loadEventInsights(force=false){
 if(eventInsightsLoaded&&!force)return;
 const status=$('eventInsightsStatus'),grid=$('eventInsightsGrid');if(!status||!grid)return;
 if(!key){status.textContent='API key required';return}
 status.textContent='Reading event data from Torn API…';
 const jobs=[['Christmas Town','/user/christmastown'],['Trick or Treat','/user/halloween'],['Christmas catalogue','/torn/christmastown'],['Halloween catalogue','/torn/halloween']];
 const results=await Promise.all(jobs.map(async ([name,path])=>({name,path,data:await safe(path,{},force?{force:true}:{})})));
 const byName=Object.fromEntries(results.map(x=>[x.name,x]));
 const christmas=byName['Christmas Town'],halloween=byName['Trick or Treat'];
 if(!Object.keys(cityFindItems).length)await loadCityFindCatalog(force);
 const easterLogs=await loadEventLogSummary(/easter|egg hunt/i,force).catch(e=>({error:e.message}));
 const npcLogs=await loadEventLogSummary(/npc|loot/i,force).catch(e=>({error:e.message}));
 const blackFridayLogs=await loadEventLogSummary(/black friday/i,force).catch(e=>({error:e.message}));
 const html=[
  eventCard('Easter Eggs','🥚',easterLogs,easterLogs.error||(!easterLogs.count?'No matching Easter Egg Hunt logs found.':null),easterLogs.count?easterLogs.count+' log entries · '+easterLogs.itemCount+' eggs/items · '+cityFindMoney(easterLogs.totalValue)+' current value':'Torn user logs'),
  eventCard('Seasonal NPCs','🎭',npcLogs,npcLogs.error||(!npcLogs.count?'No matching NPC / loot logs found.':null),npcLogs.count?npcLogs.count+' log entries · '+npcLogs.itemCount+' items · '+cityFindMoney(npcLogs.totalValue)+' current value':'Torn user logs'),
  eventCard('Christmas Town','❄️',christmas.data,christmas.data?._error,'user/christmastown'),
  eventCard('Black Friday','🛍️',blackFridayLogs,blackFridayLogs.error||(!blackFridayLogs.count?'No dedicated Black Friday data exposed by the API.':null),blackFridayLogs.count?blackFridayLogs.count+' log entries · '+blackFridayLogs.itemCount+' items · '+cityFindMoney(blackFridayLogs.totalValue)+' current value':'Torn user logs'),
  eventCard('Trick or Treat','👻',halloween.data,halloween.data?._error,'user/halloween')
 ];
 grid.innerHTML=html.join('');status.textContent='Torn API · '+new Date().toLocaleTimeString('en-GB');eventInsightsLoaded=true;
}
