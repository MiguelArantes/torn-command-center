'use strict';
async function loadOwnBazaarData(force=false){
 const opts=force?{force:true}:{};
 const v2=await safe('/user/bazaar',{cat:'All',limit:100,offset:0},opts);
 let chosen=v2,rows=flattenRows(getDataRoot(v2));
 if(v2._error||!rows.length){
  const v1=await fetchOwnBazaarV1(),legacyRows=flattenRows(getDataRoot(v1));
  if(!v1._error&&legacyRows.length){chosen=v1;chosen._source='API v1 fallback'}
  else{chosen={...v2,_fallbackError:v1._error||'Neither API v2 nor API v1 returned recognizable listings.'}}
 }
 return chosen;
}
async function loadStocks(force=false){
 if(!key){$('stocksData').innerHTML='<div class="empty">Set up your API key first.</div>';return}
 $('stocksData').innerHTML='<div class="empty">Loading market, portfolio and 1-year history…</div>';
 $('stocksForecastStatus').textContent='Collecting 1-year history for each stock…';
 const opts=force?{force:true}:{};
 const [market,owned]=await Promise.all([safe('/torn/stocks',{},opts),safe('/user/stocks',{},opts)]);
 if(market._error){$('stocksData').innerHTML='<div class="bad">Could not load the market: '+esc(market._error)+'</div>';return}
 cache.stocks=market.stocks||market.data?.stocks||[];
 cache.userStocks=owned._error?null:(owned.stocks||owned.data?.stocks||[]);
 cache.stockForecasts={};
 $('stocksUpdated').textContent='Updated: '+new Date().toLocaleString('en-US')+(owned._error?' · Portfolio unavailable: '+owned._error:'');
 renderStocks();
 const list=cache.stocks.filter(st=>st&&st.id!=null);
 let done=0,failed=0,next=0;
 const workers=Array.from({length:Math.min(4,list.length)},async()=>{
  while(next<list.length){
   const st=list[next++];
   const d=await safe('/torn/'+encodeURIComponent(st.id)+'/stocks',{cat:'year'},opts);
   if(!d._error){
    const detail=d.stocks||d.data?.stocks||d;
    cache.stockForecasts[String(st.id)]=estimateStockYear(detail);
   }else{
    cache.stockForecasts[String(st.id)]={direction:'unknown',confidence:'No Data',reason:'1-year history unavailable',forecasts:{}};
   }
   done++;if(d._error)failed++;
   if(done%5===0||done===list.length){
    $('stocksForecastStatus').textContent='1-year history analysed: '+done+'/'+list.length+(failed?' · '+failed+' unavailable':'');
    renderStocks();
   }
  }
 });
 await Promise.all(workers);
 $('stocksForecastStatus').textContent='Forecasts calculated from 1 year of API history, aggregated into daily medians · '+done+' stocks analysed'+(failed?' · '+failed+' without history':'')+'.';
 renderStocks();
}
function estimateStockYear(stock){
  const chart=stock?.chart||{},hist=Array.isArray(chart.history)?chart.history:[];
  const allObservations=hist.map(x=>({t:Number(x.timestamp),p:Number(x.price)})).filter(x=>Number.isFinite(x.t)&&Number.isFinite(x.p)&&x.p>0).sort((a,b)=>a.t-b.t);
  const latestTime=allObservations.length?allObservations[allObservations.length-1].t:0;
  const cutoff=latestTime-365*86400;
  const observations=allObservations.filter(x=>x.t>=cutoff);
  const byDay=new Map();
  observations.forEach(x=>{
   const day=Math.floor(x.t/86400)*86400;
   if(!byDay.has(day))byDay.set(day,[]);
   byDay.get(day).push(x.p);
  });
  const median=values=>{
   const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
   return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
  };
  const points=[...byDay.entries()].map(([t,prices])=>({t,p:median(prices)})).sort((a,b)=>a.t-b.t);
  const horizons=[7,15,30];
  const unavailable=reason=>({direction:'unknown',confidence:'Very Low',estimated:null,errorPct:null,errorStdDev:null,accuracy:0,pairs:0,cyclesAvailable:0,reason});
  if(points.length<2){
   const forecasts={};horizons.forEach(d=>forecasts[d]=unavailable('Insufficient historical observations'));
   return {...unavailable('Insufficient historical observations'),forecasts,points:points.length,observations:observations.length};
  }
  const historyCoverageDays=Math.max(0,(points[points.length-1].t-points[0].t)/86400);
  const ema=[],alpha=2/(7+1);
  points.forEach((point,i)=>ema[i]=i===0?point.p:alpha*point.p+(1-alpha)*ema[i-1]);
  const indexAtOrBefore=timestamp=>{
   let lo=0,hi=points.length-1,answer=-1;
   while(lo<=hi){const mid=(lo+hi)>>1;if(points[mid].t<=timestamp){answer=mid;lo=mid+1}else hi=mid-1}
   return answer;
  };
  const indexAtOrAfter=timestamp=>{
   let lo=0,hi=points.length-1,answer=-1;
   while(lo<=hi){const mid=(lo+hi)>>1;if(points[mid].t>=timestamp){answer=mid;hi=mid-1}else lo=mid+1}
   return answer;
  };
  const momentumAt=i=>{
   const k=indexAtOrBefore(points[i].t-7*86400);
   if(k<0||k>=i||ema[k]<=0||ema[i]<=0)return null;
   const elapsedDays=(points[i].t-points[k].t)/86400;
   if(!Number.isFinite(elapsedDays)||elapsedDays<=0)return null;
   return Math.pow(ema[i]/ema[k],1/elapsedDays);
  };
  const currentMomentum=momentumAt(points.length-1);
  if(!currentMomentum){
   const forecasts={};horizons.forEach(d=>forecasts[d]=unavailable('Not enough observations separated by at least seven days'));
   return {...unavailable('Not enough observations separated by at least seven days'),forecasts,points:points.length,observations:observations.length,historyCoverageDays:Math.round(historyCoverageDays)};
  }
  const forecasts={};
  horizons.forEach(days=>{
   const errors=[];
   const horizonSeconds=days*86400,usedPairs=new Set();
   // Test every available non-overlapping horizon cycle, not an arbitrary fixed seven.
   // Reserve seven days at the start for the EMA momentum warm-up.
   const cyclesAvailable=Math.max(0,Math.floor((historyCoverageDays-7)/days));
   for(let step=cyclesAvailable;step>=1;step--){
    const originTarget=points[points.length-1].t-step*horizonSeconds;
    const targetTime=originTarget+horizonSeconds;
    const i=indexAtOrBefore(originTarget),j=indexAtOrAfter(targetTime);
    if(i<0||j<0||j<=i)continue;
    const pairKey=i+':'+j;if(usedPairs.has(pairKey))continue;usedPairs.add(pairKey);
    const momentum=momentumAt(i);if(!momentum)continue;
    const predicted=points[i].p*Math.pow(momentum,days),actual=points[j].p;
    if(!Number.isFinite(predicted)||predicted<=0||!Number.isFinite(actual)||actual<=0)continue;
    errors.push(Math.abs(predicted-actual)/actual*100);
   }
   const pairs=errors.length;
   const errorPct=pairs?errors.reduce((sum,value)=>sum+value,0)/pairs:null;
   const errorVariance=pairs?errors.reduce((sum,value)=>sum+Math.pow(value-errorPct,2),0)/pairs:null;
   const errorStdDev=errorVariance===null?null:Math.sqrt(errorVariance);
   const errorScore=errorPct===null?0:errorPct<=2?100:errorPct<=4?85:errorPct<=7?65:errorPct<=12?40:errorPct<=20?20:0;
   const stabilityScore=errorStdDev===null?0:errorStdDev<=1?100:errorStdDev<=2?85:errorStdDev<=4?65:errorStdDev<=8?40:errorStdDev<=12?20:0;
   // Cycle count is horizon-specific: roughly 30 cycles represent a strong sample.
   const cycleScore=Math.min(1,pairs/30)*100;
   const confidenceScore=errorScore*0.4+stabilityScore*0.3+cycleScore*0.3;
   const confidence=confidenceScore>=90?'Very High':confidenceScore>=80?'High':confidenceScore>=65?'Medium':confidenceScore>=50?'Low':'Very Low';
   const raw=(Math.pow(currentMomentum,days)-1)*100;
   const direction=Math.abs(raw)<0.45?'sideways':raw>0?'up':'down';
   forecasts[days]={direction,confidence,confidenceScore:Math.round(confidenceScore),estimated:Math.max(-30,Math.min(30,raw)),days,errorPct,errorStdDev,pairs,cyclesAvailable,points:points.length,historyCoverageDays:Math.round(historyCoverageDays),backtestWindowDays:cyclesAvailable*days};
  });
  return {...forecasts[7],forecasts,points:points.length,observations:observations.length,historyCoverageDays:Math.round(historyCoverageDays),reason:'One-year Torn API history aggregated into daily medians; EMA(7) plus momentum. Backtest tests all available non-overlapping cycles per horizon, with a seven-day momentum warm-up. Confidence combines MAPE (40%), error dispersion (30%) and the number of tested cycles (30%).'};
}
function renderStockForecast(f,horizon='7',currentPrice=null){
 if(!f)return '<small class="muted">Forecast: calculating…</small>';
 const horizons=horizon==='all'?[7,15,30]:[Number(horizon)];
 const labels={up:'UP ↑',down:'DOWN ↓',sideways:'SIDEWAYS ↔',unknown:'—'};
 const rows=horizons.map(days=>{
  const v=f.forecasts?.[days],change=Number.isFinite(v?.estimated)?(v.estimated>0?'+':'')+v.estimated.toFixed(1)+'%':'—';
  const price=Number(currentPrice),prediction=Number.isFinite(price)&&price>0&&Number.isFinite(v?.estimated)?money(price*(1+v.estimated/100)):'—';
  const direction=v?.direction||'unknown',confidence=v?.confidence||'No Data';
  const directionClass=direction==='up'?'up':direction==='down'?'down':'sideways';
  const confidenceClass=confidence==='Very High'?'very-high':confidence==='High'?'high':confidence==='Medium'?'medium':confidence==='Low'?'low':confidence==='Very Low'?'very-low':'no-data';
  const changeClass=Number.isFinite(v?.estimated)?(v.estimated>0?'forecast-positive':v.estimated<0?'forecast-negative':''):'';
  return '<tr><td class="num">'+days+'</td><td class="num">'+prediction+'</td><td class="num '+changeClass+'">'+change+'</td><td><span class="forecast-direction '+directionClass+'">'+(labels[direction]||labels.unknown)+'</span></td><td><span class="forecast-confidence '+confidenceClass+'">'+esc(confidence)+'</span></td></tr>';
 }).join('');
 return '<div class="table-scroll stock-forecast-scroll" style="margin-top:9px"><table class="market-table stock-forecast-table"><thead><tr><th>Days</th><th>Prediction</th><th>Forecast</th><th>Direction</th><th>Confidence</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}function renderStocks(){
 const all=Array.isArray(cache.stocks)?cache.stocks:[],q=($('stocksFilter')?.value||'').trim().toLowerCase();
 const horizon=$('stocksDaysFilter')?.value||'7',direction=$('stocksDirectionFilter')?.value||'all',confidence=$('stocksConfidenceFilter')?.value||'all',sort=$('stocksSort')?.value||'name';
 const selectedForecast=f=>horizon==='all'?f?.forecasts?.[7]:f?.forecasts?.[horizon];
 let rows=all.filter(st=>{
  const f=cache.stockForecasts?.[String(st.id)]||{},v=selectedForecast(f);
  const matchesText=(String(st.name||'')+' '+String(st.acronym||'')+' '+String(st.id||'')).toLowerCase().includes(q);
  const matchesDirection=direction==='all'||(direction==='unknown'?!v||v.direction==='unknown':v?.direction===direction);
  const confidenceKey=String(v?.confidence||'No Data').trim().toLowerCase().replace(/\s+/g,'_');
  const matchesConfidence=confidence==='all'||confidenceKey===confidence;
  return matchesText&&matchesDirection&&matchesConfidence;
 });
 rows.sort((a,b)=>{
  if(sort==='estimate_desc'||sort==='estimate_asc'){
   const av=Number(selectedForecast(cache.stockForecasts?.[String(a.id)])?.estimated),bv=Number(selectedForecast(cache.stockForecasts?.[String(b.id)])?.estimated);
   const an=Number.isFinite(av),bn=Number.isFinite(bv);
   if(an!==bn)return an?-1:1;
   if(an&&av!==bv)return sort==='estimate_desc'?bv-av:av-bv;
  }
  return String(a.name||'').localeCompare(String(b.name||''));
 });
 $('stocksData').innerHTML=rows.length?rows.map((st,index)=>{
  const price=Number(st.market?.price),forecast=cache.stockForecasts?.[String(st.id)];
  return '<div class="item"><div class="row" style="justify-content:space-between;align-items:center;gap:10px"><div style="min-width:0;flex:1"><strong>'+esc(st.name||'Stock #'+st.id)+'</strong><small>'+esc(st.acronym||'')+' · ID '+esc(st.id)+'</small></div><div style="text-align:right;white-space:nowrap"><strong>'+(Number.isFinite(price)?money(price):'—')+'</strong><small>Current price</small></div></div>'+renderStockForecast(forecast,horizon,price)+'</div>';
 }).join(''):'<div class="empty">'+(all.length?'No stocks match these filters.':'No stock data available.')+'</div>';
}

async function loadMarket(force=false){
 if(!key){$('bazaar').textContent='Set up your API key first.';return}
 $('bazaar').innerHTML='<div class="empty">Loading your listings…</div>';
 const opts=force?{force:true}:{};
  const [b,catalog]=await Promise.all([loadOwnBazaarData(force),force||!cache.itemCatalog?safe('/torn/items',{},opts):Promise.resolve(cache.itemCatalog)]);
 cache.bazaar=b;
 if(catalog&&!catalog._error){cache.itemCatalog=catalog;cache.itemNames=buildItemNames(catalog)}
 $('bazaar').innerHTML=b._error?'<span class="bad">'+esc(b._error)+'</span>':renderOwnBazaar(b);
 renderWatch();
 const firstListing=ownBazaarRows()[0];if(firstListing&&!$('publicBazaarItem').value){const id=itemId(firstListing);if(id){$('publicBazaarItem').value=itemName(firstListing,id);await loadWeav3rItem(id);}}
}
async function loadItemMarket(){const id=$('marketItemId').value.trim();if(!/^\d+$/.test(id)){toast('Enter a numeric Item ID.');return}$('itemmarket').textContent='Loading listings…';const d=await safe('/market/'+encodeURIComponent(id)+'/itemmarket');cache.itemmarket=d;cache.itemmarketExpanded=false;$('itemmarket').innerHTML=d._error?'<span class="bad">'+esc(d._error)+'</span>':renderItemMarketTable(d)}
function findItemMarketPayload(o){if(!o||typeof o!=='object')return null;if(o.itemmarket&&typeof o.itemmarket==='object')return o.itemmarket;if(o.data?.itemmarket)return o.data.itemmarket;if(Array.isArray(o.listings))return o;for(const v of Object.values(o)){if(v&&typeof v==='object'){const found=findItemMarketPayload(v);if(found)return found}}return null}
function renderItemMarketTable(data){const payload=findItemMarketPayload(data),list=payload?.listings||payload?.itemmarket?.listings||[];const item=payload?.item||{};if(!Array.isArray(list)||!list.length)return '<div class="empty">No listings are available for this item, or the API did not return listings with price/quantity.</div>'+`<div class="tiny">${esc(item.name||'Item')} · Average: ${item.average_price?money(item.average_price):'—'}</div>`+'<details class="data-debug"><summary>Response Diagnostics</summary><pre>'+esc(JSON.stringify(data,null,2))+'</pre></details>';const expanded=!!cache.itemmarketExpanded,shown=expanded?list:list.slice(0,8);const rows=shown.map((x,i)=>`<tr><td>${i+1}</td><td class="num">${x.price==null?'—':money(x.price)}</td><td class="num">${x.amount==null?'—':Number(x.amount).toLocaleString('en-GB')}</td><td>${x.item?.uid||x.uid||'—'}</td><td>${x.item?.stats?esc(JSON.stringify(x.item.stats)):'—'}</td></tr>`).join('');return `<div class="market-summary"><strong>${esc(item.name||'Item #'+($('marketItemId')?.value||''))}</strong><span>${list.length} listings</span><span>Average: ${item.average_price?money(item.average_price):'—'}</span></div><div class="table-scroll"><table class="market-table"><thead><tr><th>#</th><th>Price</th><th>Qtd.</th><th>UID</th><th>Stats</th></tr></thead><tbody>${rows}</tbody></table></div>${list.length>8?`<button class="secondary" style="width:100%;margin-top:9px" onclick="toggleItemMarketRows()">${expanded?'Show less':'View remaining '+(list.length-8)+' listings'}</button>`:''}<details class="data-debug"><summary>Response Diagnostics</summary><pre>${esc(JSON.stringify(data,null,2))}</pre></details>`}
function toggleItemMarketRows(){cache.itemmarketExpanded=!cache.itemmarketExpanded;$('itemmarket').innerHTML=renderItemMarketTable(cache.itemmarket)}
function renderMarket(){if(cache.bazaar)$('bazaar').innerHTML=cache.bazaar._error?'<span class="bad">'+esc(cache.bazaar._error)+'</span>':renderOwnBazaar(cache.bazaar);if(cache.itemmarket)$('itemmarket').innerHTML=cache.itemmarket._error?'<span class="bad">'+esc(cache.itemmarket._error)+'</span>':renderItemMarketTable(cache.itemmarket)}
function getDataRoot(o){
 if(!o||typeof o!=='object')return o;
 return o.data??o.inventory??o.bazaar??o.items??o;
}
function flattenRows(node,out=[],keyHint=''){
 if(Array.isArray(node)){node.forEach(v=>flattenRows(v,out,keyHint));return out}
 if(!node||typeof node!=='object')return out;
 const nestedItem=node.item&&typeof node.item==='object'?node.item:null;
 const explicitId=Number(node.item_id??node.itemId??nestedItem?.id??nestedItem?.ID??node.ID??node.id??0);
 const hasQty=['quantity','qty','amount','available','stock','count','quantity_available','items_available'].some(k=>node[k]!==undefined&&node[k]!==null);
 const hasPrice=['price','unit_price','cost','price_per_item','price_each'].some(k=>node[k]!==undefined&&node[k]!==null);
 const hasItemName=typeof (node.name??node.item_name??nestedItem?.name)==='string';
 const hasNested=Object.values(node).some(v=>v&&typeof v==='object');
 if(explicitId>0&&(hasQty||hasPrice||hasItemName||!hasNested)){out.push({...node,_keyHint:keyHint});return out}
 const entries=Object.entries(node).filter(([k,v])=>v&&typeof v==='object');
 if(entries.length){entries.forEach(([k,v])=>flattenRows(v,out,k));return out}
 if(/^[0-9]+$/.test(keyHint)&&(hasQty||hasPrice||hasItemName)){out.push({...node,item_id:Number(keyHint),_keyHint:keyHint})}
 return out;
}
function itemId(x){return Number(x?.item_id??x?.itemId??x?.item?.id??x?.item?.ID??x?.ID??x?.id??x?._keyHint??0)}
function itemQty(x){
 const sources=[x,x?.item,x?.details,x?.item_details,x?.stack].filter(v=>v&&typeof v==='object');
 for(const source of sources)for(const k of ['quantity','qty','amount','available','stock','count','quantity_available','items_available','total_quantity']){
  const raw=source[k];if(raw===undefined||raw===null||raw==='')continue;
  const n=typeof raw==='string'?Number(raw.replace(/,/g,'')):Number(raw);
  if(Number.isFinite(n)&&n>=0)return n;
 }
 // Torn inventory can return one record per individual item instance.
 return 1;
}
function itemPrice(x){for(const k of ['price','unit_price','cost','price_per_item','price_each']){const n=Number(x?.[k]);if(Number.isFinite(n)&&n>=0)return n}return null}
function buildItemNames(data){
 const names={},categories={};
 function walk(node,keyHint=''){
  if(Array.isArray(node)){node.forEach(v=>walk(v));return}
  if(!node||typeof node!=='object')return;
  const id=Number(node.item_id??node.itemId??node.ID??node.id??(/^[0-9]+$/.test(keyHint)?keyHint:0));
  const name=node.name??node.item_name??node.title??node.item?.name;
  if(id>0&&typeof name==='string'&&name.trim())names[id]=name.trim();
  const rawCat=String(node.category??node.type??node.item_type??node.type_name??'').toLowerCase();
  if(id>0&&rawCat){let cat='Other';if(rawCat.includes('drug'))cat='Drugs';else if(rawCat.includes('boost')||rawCat.includes('energy drink')||rawCat.includes('can'))cat='Boosters';else if(rawCat.includes('alcohol')||rawCat.includes('bottle'))cat='Alcohol';else if(rawCat.includes('candy')||rawCat.includes('sweet'))cat='Candy';else if(rawCat.includes('medical')||rawCat.includes('medical'))cat='Medical';else if(rawCat.includes('primary'))cat='Primary';else if(rawCat.includes('secondary'))cat='Secondary';else if(rawCat.includes('melee'))cat='Melee';else if(rawCat.includes('defensive')||rawCat.includes('armor'))cat='Defensive';else if(rawCat.includes('temporary'))cat='Temporary';categories[id]=cat;}
  Object.entries(node).forEach(([k,v])=>{if(v&&typeof v==='object')walk(v,k)});
 }
 walk(data);cache.itemCategories=categories;return names;
}
function itemName(x,id){return x?.name||x?.item_name||x?.item?.name||cache.itemNames?.[id]||'Item #'+id}
function inventoryRows(){return flattenRows(getDataRoot(cache.inventoryRaw||{}))}
function ownBazaarRows(){return flattenRows(getDataRoot(cache.bazaar||{}))}
function renderOwnBazaar(data){
 const rows=ownBazaarRows(),byItem={};let units=0,listingValue=0,hasValue=false;
 rows.forEach(x=>{const id=itemId(x);if(!id)return;const qty=itemQty(x),price=itemPrice(x);if(!byItem[id])byItem[id]={id,name:itemName(x,id),qty:0,prices:[],value:0};byItem[id].qty+=qty;if(price!==null){byItem[id].prices.push(price);byItem[id].value+=price*qty;listingValue+=price*qty;hasValue=true}units+=qty});
 const items=Object.values(byItem).sort((a,b)=>a.name.localeCompare(b.name));
 if(!items.length){return '<div class="empty">No personal listings were found in the API response. Check whether you have active Bazaar listings. '+esc(data?._fallbackError||data?._error||'The response contains no rows with a recognisable ID, quantity and price.')+'</div><details class="data-debug"><summary>API Response (Diagnostics)</summary><pre>'+esc(JSON.stringify(data,null,2))+'</pre></details>'}
 const html=items.map(x=>`<div class="inv-row"><div class="inv-main"><div class="inv-name">${esc(x.name)}</div><div class="inv-id">Item ID ${x.id}</div></div><div class="inv-counts"><div class="inv-count"><strong>${x.qty.toLocaleString('en-GB')}</strong><span class="inv-count-label">For sale</span></div><div class="inv-count"><strong>${x.prices.length?money(Math.min(...x.prices)):'—'}</strong><span class="inv-count-label">Your Price</span></div><button onclick="compareOwnItem(${x.id})">Compare</button></div></div>`).join('');
 return `<div class="tiny">Source: ${esc(data?._source||'Torn API v2')} · Your Listings</div><div class="data-panel"><div class="data-tile"><div class="data-label">Item Types</div><div class="data-value">${items.length}</div></div><div class="data-tile"><div class="data-label">Units for Sale</div><div class="data-value">${units.toLocaleString('en-GB')}</div></div><div class="data-tile"><div class="data-label">Listed Value</div><div class="data-value">${hasValue?money(listingValue):'—'}</div><div class="data-hint">Sum of price × quantity when available</div></div></div><div class="inv-list">${html}</div><details class="data-debug"><summary>Response Diagnostics da API</summary><pre>${esc(JSON.stringify(data,null,2))}</pre></details>`;
}
