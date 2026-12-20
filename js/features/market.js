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
  const horizons=[7,15,30],DAY=86400;
  const unavailable=reason=>({direction:'unknown',confidence:'Very Low',estimated:null,errorPct:null,errorStdDev:null,r2:null,accuracy:0,pairs:0,cyclesAvailable:0,reason});
  if(points.length<2){
   const forecasts={};horizons.forEach(d=>forecasts[d]=unavailable('Insufficient historical observations'));
   return {...unavailable('Insufficient historical observations'),forecasts,points:points.length,observations:observations.length};
  }
  const historyCoverageDays=Math.max(0,(points[points.length-1].t-points[0].t)/DAY);
  const ema=[],emaLong=[],alpha=2/(7+1),alphaLong=2/(30+1),logPrices=points.map(x=>Math.log(x.p));
  points.forEach((point,i)=>{
   ema[i]=i===0?point.p:alpha*point.p+(1-alpha)*ema[i-1];
   emaLong[i]=i===0?logPrices[i]:alphaLong*logPrices[i]+(1-alphaLong)*emaLong[i-1];
  });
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
   const k=indexAtOrBefore(points[i].t-7*DAY);
   if(k<0||k>=i||ema[k]<=0||ema[i]<=0)return null;
   const elapsedDays=(points[i].t-points[k].t)/DAY;
   if(!Number.isFinite(elapsedDays)||elapsedDays<=0)return null;
   return Math.log(ema[i]/ema[k])/elapsedDays;
  };
  const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0;
  const std=xs=>xs.length?Math.sqrt(mean(xs.map(x=>(x-mean(xs))**2))):0;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const weekOfMonth=t=>Math.min(4,Math.floor((new Date(t*1000).getUTCDate()-1)/7));
  const seasonalStats=endIndex=>{
   const weekday=Array.from({length:7},()=>[]),weekMonth=Array.from({length:5},()=>[]),weekend=[];
   const daily=[];
   for(let i=1;i<=endIndex;i++){
    const elapsed=(points[i].t-points[i-1].t)/DAY;
    if(elapsed<0.75||elapsed>1.5)continue;
    const r=Math.log(points[i].p/points[i-1].p);
    const date=new Date(points[i].t*1000),dow=date.getUTCDay(),wom=weekOfMonth(points[i].t);
    daily.push(r);weekday[dow].push(r);weekMonth[wom].push(r);
    if(dow===0||dow===6)weekend.push(r);
   }
   const overall=mean(daily),shrink=values=>values.length/(values.length+12)*(mean(values)-overall);
   return {overall,daily,dailyCount:daily.length,weekday,weekend,weekMonth,shrink};
  };
  const dailySeasonalEffect=(stats,timestamp)=>{
   if(!stats.dailyCount)return 0;
   const date=new Date(timestamp*1000),dow=date.getUTCDay(),wom=weekOfMonth(timestamp),isWeekend=dow===0||dow===6;
   const dayEffect=stats.shrink(stats.weekday[dow]);
   const periodEffect=stats.shrink(isWeekend?stats.weekend:stats.daily);
   const weekEffect=stats.shrink(stats.weekMonth[wom]);
   return 0.45*dayEffect+0.20*periodEffect+0.35*weekEffect;
  };
  const seasonalReturn=(stats,originTime,days)=>{
   let total=0,reliability=0;
   for(let d=1;d<=days;d++){
    total+=dailySeasonalEffect(stats,originTime+d*DAY);
    const date=new Date((originTime+d*DAY)*1000),dow=date.getUTCDay(),wom=weekOfMonth(originTime+d*DAY),isWeekend=dow===0||dow===6;
    reliability+=Math.min(1,stats.weekday[dow].length/12)*0.45+Math.min(1,(isWeekend?stats.weekend:stats.daily).length/20)*0.20+Math.min(1,stats.weekMonth[wom].length/12)*0.35;
   }
   return {value:total,reliability:days?reliability/days:0};
  };
  const estimateMeanReversion=endIndex=>{
   const xs=[],ys=[];
   for(let k=1;k<=endIndex;k++){
    const elapsed=(points[k].t-points[k-1].t)/DAY;
    if(elapsed<0.75||elapsed>1.5)continue;
    xs.push(logPrices[k-1]-emaLong[k-1]);
    ys.push(logPrices[k]-logPrices[k-1]);
   }
   if(xs.length<25)return 0;
   const mx=mean(xs),my=mean(ys);
   let covariance=0,variance=0;
   for(let k=0;k<xs.length;k++){covariance+=(xs[k]-mx)*(ys[k]-my);variance+=(xs[k]-mx)**2}
   if(variance<=1e-10)return 0;
   return clamp(-covariance/variance,0,0.12);
  };
  const simulatePath=(i,days,momentum,stats,mode,kappa)=>{
   let predicted=logPrices[i];
   const anchor=emaLong[i],path=[];
   const hasSeasonality=mode==='momentum-seasonal'||mode.endsWith('-seasonal');
   const dynamic=mode.startsWith('dynamic-');
   const halfLife=dynamic?Number(mode.split('-')[1]):14;
   for(let d=1;d<=days;d++){
    const drift=dynamic?momentum*Math.pow(0.5,(d-1)/halfLife):momentum;
    const reversion=dynamic?-kappa*(predicted-anchor):0;
    const seasonal=hasSeasonality?dailySeasonalEffect(stats,points[i].t+d*DAY):0;
    predicted+=drift+reversion+seasonal;
    path.push(clamp((Math.exp(predicted-logPrices[i])-1)*100,-30,30));
   }
   return path;
  };
  const contextAt=i=>{
   const point=points[i],momentum=momentumAt(i)||0,up=momentum>=0;
   const start=indexAtOrAfter(point.t-365*DAY),window=points.slice(Math.max(0,start),i+1);
   const high=Math.max(...window.map(x=>x.p)),low=Math.min(...window.map(x=>x.p));
   const distance=up?(high-point.p)/high:(point.p-low)/low;
   let trendDays=0;
   for(let k=i;k>0;k--){
    const change=Math.sign(points[k].p-points[k-1].p);
    if(change===(up?1:-1))trendDays++;else break;
   }
   const priorIndex=indexAtOrBefore(point.t-7*DAY),priorMomentum=priorIndex>=0?momentumAt(priorIndex):null;
   const acceleration=priorMomentum===null?0:momentum-priorMomentum;
   const returns=[];
   for(let k=Math.max(1,i-29);k<=i;k++){
    const elapsed=(points[k].t-points[k-1].t)/DAY;
    if(elapsed>=0.75&&elapsed<=1.5)returns.push(Math.log(points[k].p/points[k-1].p));
   }
   const volatility=std(returns);
   const extremeScore=50+50*clamp(distance/0.15,0,1);
   const durationScore=100-40*clamp(trendDays/90,0,1);
   const accelerationScore=acceleration>=0?85:clamp(85+acceleration*1800,35,85);
   const volatilityScore=100-clamp(volatility*1000,0,50);
   const score=extremeScore*0.35+durationScore*0.25+accelerationScore*0.25+volatilityScore*0.15;
   return {score,up,high,low,distance,trendDays,acceleration,volatility};
  };
  const r2Score=r2=>r2===null||!Number.isFinite(r2)?0:r2<=0?0:r2>=0.75?100:r2>=0.5?80:r2>=0.25?60:r2>=0.1?40:20;
  const confidenceLabel=s=>s>=90?'Very High':s>=80?'High':s>=65?'Medium':s>=50?'Low':'Very Low';
  const currentMomentum=momentumAt(points.length-1);
  if(currentMomentum===null){
   const forecasts={};horizons.forEach(d=>forecasts[d]=unavailable('Not enough observations separated by at least seven days'));
   return {...unavailable('Not enough observations separated by at least seven days'),forecasts,points:points.length,observations:observations.length,historyCoverageDays:Math.round(historyCoverageDays)};
  }
  const currentContext=contextAt(points.length-1),currentKappa=estimateMeanReversion(points.length-1),forecasts={};
  horizons.forEach(days=>{
   const modes=['momentum','momentum-seasonal','dynamic-7','dynamic-7-seasonal','dynamic-14','dynamic-14-seasonal','dynamic-30','dynamic-30-seasonal'];
   const candidateErrors=Object.fromEntries(modes.map(mode=>[mode,[]]));
   const candidateActual=Object.fromEntries(modes.map(mode=>[mode,[]]));
   const candidatePredicted=Object.fromEntries(modes.map(mode=>[mode,[]]));
   const horizonSeconds=days*DAY,usedPairs=new Set();
   const cyclesAvailable=Math.max(0,Math.floor((historyCoverageDays-7)/days));
   for(let step=cyclesAvailable;step>=1;step--){
    const originTarget=points[points.length-1].t-step*horizonSeconds,targetTime=originTarget+horizonSeconds;
    const i=indexAtOrBefore(originTarget),j=indexAtOrAfter(targetTime);
    if(i<0||j<0||j<=i)continue;
    const pairKey=i+':'+j;if(usedPairs.has(pairKey))continue;usedPairs.add(pairKey);
    const momentum=momentumAt(i);if(momentum===null)continue;
    const actualLogReturn=Math.log(points[j].p/points[i].p),stats=seasonalStats(i),kappa=estimateMeanReversion(i);
    modes.forEach(mode=>{
     const path=simulatePath(i,days,momentum,stats,mode,kappa),predictedLogReturn=Math.log(1+path[path.length-1]/100);
     candidateErrors[mode].push(Math.abs(Math.exp(predictedLogReturn-actualLogReturn)-1)*100);
     candidateActual[mode].push(actualLogReturn);candidatePredicted[mode].push(predictedLogReturn);
    });
   }
   const calcR2=(actual,predicted)=>{
    if(actual.length<2)return null;
    const avg=mean(actual),ssTot=actual.reduce((s,v)=>s+(v-avg)**2,0),ssRes=actual.reduce((s,v,i)=>s+(v-predicted[i])**2,0);
    return ssTot>0?1-ssRes/ssTot:null;
   };
   const metrics={};
   Object.keys(candidateErrors).forEach(mode=>{
    metrics[mode]={mae:mean(candidateErrors[mode]),r2:calcR2(candidateActual[mode],candidatePredicted[mode]),errors:candidateErrors[mode]};
   });
   const baseline=metrics.momentum,baselineMae=baseline.errors.length?baseline.mae:null;
   const acceptable=mode=>candidateErrors[mode].length>=8&&baselineMae!==null&&metrics[mode].mae<baselineMae*0.99&&(metrics[mode].r2===null||baseline.r2===null||metrics[mode].r2>=baseline.r2-0.03);
   let selectedMode='momentum';
   modes.filter(mode=>mode!=='momentum').forEach(mode=>{
    if(acceptable(mode)&&(selectedMode==='momentum'||metrics[mode].mae<metrics[selectedMode].mae))selectedMode=mode;
   });
   const errors=metrics[selectedMode].errors,r2=metrics[selectedMode].r2;
   const errorPct=errors.length?mean(errors):null,errorStdDev=std(errors),pairs=errors.length;
   const errorScore=errorPct===null?0:errorPct<=2?100:errorPct<=4?85:errorPct<=7?65:errorPct<=12?40:errorPct<=20?20:0;
   const stabilityScore=errorPct===null?0:errorStdDev<=1?100:errorStdDev<=2?85:errorStdDev<=4?65:errorStdDev<=8?40:errorStdDev<=12?20:0;
   const cycleScore=Math.min(1,pairs/30)*100;
   const stats=seasonalStats(points.length-1),seasonal=seasonalReturn(stats,points[points.length-1].t,days);
   const path=simulatePath(points.length-1,days,currentMomentum,stats,selectedMode,currentKappa);
   const raw=path[path.length-1]??0;
   const usesSeasonality=selectedMode==='momentum-seasonal'||selectedMode.endsWith('-seasonal');
   const seasonalAlignment=Math.sign(seasonal.value)===Math.sign(currentMomentum*days)?1:Math.sign(seasonal.value)===0?0:-1;
   const seasonalStrength=clamp(Math.abs(seasonal.value)*1000,0,1);
   const seasonalityScore=usesSeasonality?50+30*seasonalAlignment*seasonalStrength*seasonal.reliability:50;
   const contextScore=currentContext.score;
   const confidenceScore=errorScore*0.20+r2Score(r2)*0.15+stabilityScore*0.15+cycleScore*0.10+contextScore*0.20+seasonalityScore*0.20;
   const guardedScore=(r2!==null&&r2<0)||errorPct>20?Math.min(confidenceScore,79):confidenceScore;
   const confidence=confidenceLabel(guardedScore),direction=Math.abs(raw)<0.45?'sideways':raw>0?'up':'down';
   const halfLife=selectedMode.startsWith('dynamic-')?Number(selectedMode.split('-')[1]):null;
   const model=selectedMode==='momentum'?'EMA + momentum':selectedMode==='momentum-seasonal'?'EMA + momentum + seasonality':'Decaying momentum ('+halfLife+'-day half-life) + mean reversion'+(usesSeasonality?' + seasonality':'');
   forecasts[days]={direction,confidence,confidenceScore:Math.round(guardedScore),estimated:clamp(raw,-30,30),path,days,errorPct,errorStdDev,r2:r2===null?null:Number(r2.toFixed(4)),baselineR2:baseline.r2===null?null:Number(baseline.r2.toFixed(4)),pairs,cyclesAvailable,points:points.length,historyCoverageDays:Math.round(historyCoverageDays),backtestWindowDays:cyclesAvailable*days,model,modelMode:selectedMode,meanReversionSpeed:Number(currentKappa.toFixed(4)),contextScore:Math.round(contextScore),seasonalityScore:Math.round(seasonalityScore),seasonalAdjustmentPct:usesSeasonality?Number(((Math.exp(seasonal.value)-1)*100).toFixed(3)):0,trendDays:currentContext.trendDays,distanceToRelevantExtremePct:Number((currentContext.distance*100).toFixed(2)),volatility:Number((currentContext.volatility*100).toFixed(3))};
  });
  return {...forecasts[7],forecasts,points:points.length,observations:observations.length,historyCoverageDays:Math.round(historyCoverageDays),reason:'One-year Torn API history aggregated into daily medians. The model tests constant momentum against nonlinear paths with 7-, 14- and 30-day momentum half-lives and historically estimated mean reversion toward EMA(30). Optional seasonal effects are retained only when walk-forward backtests improve error by at least 1% without materially degrading R². Each horizon selects its best supported candidate; confidence retains the existing market-context and out-of-sample diagnostics.'};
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
  const confidenceDetails=v?('Model: '+(v.model||'baseline')+' · MAPE: '+(Number.isFinite(v.errorPct)?v.errorPct.toFixed(2)+'%':'n/a')+' · OOS R²: '+(Number.isFinite(v.r2)?v.r2.toFixed(3):'n/a')+' · Context: '+(v.contextScore??'n/a')+'/100 · Seasonality: '+(v.seasonalityScore??'n/a')+'/100 · Mean-reversion speed: '+(v.meanReversionSpeed??'n/a')+' · Backtest cycles: '+(v.pairs??0)):'';
  const confidenceClass=confidence==='Very High'?'very-high':confidence==='High'?'high':confidence==='Medium'?'medium':confidence==='Low'?'low':confidence==='Very Low'?'very-low':'no-data';
  const changeClass=Number.isFinite(v?.estimated)?(v.estimated>0?'forecast-positive':v.estimated<0?'forecast-negative':''):'';
  return '<tr><td class="num">'+days+'</td><td class="num">'+prediction+'</td><td class="num '+changeClass+'">'+change+'</td><td><span class="forecast-direction '+directionClass+'">'+(labels[direction]||labels.unknown)+'</span></td><td><span class="forecast-confidence '+confidenceClass+'" title="'+esc(confidenceDetails)+'">'+esc(confidence)+'</span></td></tr>';
 }).join('');
 const pathDays=horizon==='all'?30:Number(horizon),pathForecast=f.forecasts?.[pathDays],pathValues=Array.isArray(pathForecast?.path)?[0,...pathForecast.path]:[];
 let pathHtml='';
 if(pathValues.length>1){
  const min=Math.min(0,...pathValues),max=Math.max(0,...pathValues),span=max-min||1;
  const coords=pathValues.map((value,i)=>{
   const x=(i/(pathValues.length-1)*176+2).toFixed(1),y=(29-((value-min)/span)*24).toFixed(1);
   return x+','+y;
  }).join(' ');
  const zeroY=(29-((0-min)/span)*24).toFixed(1);
  pathHtml='<div class="forecast-path" title="Daily projected path over '+pathDays+' days"><svg viewBox="0 0 180 34" role="img" aria-label="Nonlinear projected price path"><line x1="2" y1="'+zeroY+'" x2="178" y2="'+zeroY+'" stroke="currentColor" opacity=".25" stroke-dasharray="2 3"/><polyline points="'+coords+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><small class="muted">Projected path · '+pathDays+' days · '+esc(pathForecast?.model||'model')+'</small></div>';
 }
 return '<div class="table-scroll stock-forecast-scroll" style="margin-top:9px"><table class="market-table stock-forecast-table"><thead><tr><th>Days</th><th>Prediction</th><th>Forecast</th><th>Direction</th><th>Confidence</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+pathHtml;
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
