const CACHE_NAME = "torn-command-center-v121";
const APP_SHELL = ["./","./index.html","./css/main.css","./js/core/state.js","./js/features/notifications.js","./js/background/storage.js","./js/background/diagnostics.js","./js/background/monitoring.js","./js/core/runtime.js","./js/features/travel-status.js","./js/features/resources.js","./js/services/torn/client.js","./js/core/session.js","./js/features/city.js","./js/services/torn/legacy-bazaar.js","./js/features/market.js","./js/services/weav3r/client.js","./js/features/market-bazaar.js","./js/features/inventory.js","./js/features/chain.js","./js/features/faction.js","./js/features/travel-profile.js","./js/services/travel-stock.js","./js/features/travel-opportunities.js","./js/features/targets.js","./js/services/ffscouter/client.js","./js/services/tornstats/spy.js","./js/features/target-details.js","./js/core/technical.js","./js/features/calendar.js","./js/features/events-insights.js","./js/features/loot-settings.js","./js/services/tornstats/loot.js","./js/features/loot.js","./js/features/racing.js","./js/app.js","./manifest.webmanifest","./version.json","./icons/tcc-192.png"];
const BG_DB = "tcc-background-v1";
const BG_TAG = "tcc-alert-check";
const TORN_API = "https://api.torn.com/v2";

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, {cache:"no-store"}).then(response => {
    if (response && response.ok) {
      const copy=response.clone();
      caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy));
    }
    return response;
  }).catch(()=>caches.match(event.request).then(cached=>cached||caches.match("./index.html"))));
});

function openBgDb() {
  return new Promise((resolve,reject) => {
    const req=indexedDB.open(BG_DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore("state");
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
async function bgGet(key) {
  const db=await openBgDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("state","readonly"),req=tx.objectStore("state").get(key);
    req.onsuccess=()=>{db.close();resolve(req.result)};
    req.onerror=()=>{db.close();reject(req.error)};
  });
}
async function bgSet(key,value) {
  const db=await openBgDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("state","readwrite");
    tx.objectStore("state").put(value,key);
    tx.oncomplete=()=>{db.close();resolve()};
    tx.onerror=()=>{db.close();reject(tx.error)};
  });
}
async function torn(path,key,params={}) {
  const url=new URL(TORN_API+path);
  for(const [name,value] of Object.entries(params)) if(value!==undefined&&value!==null&&value!=="") url.searchParams.set(name,String(value));
  const response=await fetch(url.toString(),{headers:{Authorization:"ApiKey "+key,Accept:"application/json"},cache:"no-store"});
  const data=await response.json();
  if(!response.ok || data.error) throw new Error(data.error?.error||data.error?.message||("Torn API HTTP "+response.status));
  return data;
}
function num(v) {
  if(v && typeof v==="object") return Number(v.remaining??v.current??v.value);
  return Number(v);
}
async function claimFinishedRaceIds(ids) {
  const db=await openBgDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("state","readwrite"),store=tx.objectStore("state"),req=store.get("racing-finished-seen");
    let result=null;
    req.onsuccess=()=>{const previous=Array.isArray(req.result)?req.result:null,unique=[...new Set((ids||[]).map(String))],known=new Set(previous||[]),newIds=previous?unique.filter(id=>!known.has(id)):[];result={firstCheck:!previous,newIds};store.put([...new Set([...(previous||[]),...unique])].slice(-300),"racing-finished-seen")};
    req.onerror=()=>{try{tx.abort()}catch{}};
    tx.oncomplete=()=>{db.close();resolve(result||{firstCheck:false,newIds:[]})};
    tx.onerror=()=>{db.close();reject(tx.error)};
  });
}
function normalizeTornEvents(data) {
  const rows=Array.isArray(data?.events)?data.events:Array.isArray(data?.data?.events)?data.data.events:Array.isArray(data?.newevents)?data.newevents:[];
  return rows.map(e=>{
    const raw=String(e?.event??e?.text??e?.description??e?.message??"").trim();
    const text=raw.replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&#39;|&apos;/gi,"'").replace(/&quot;/gi,'"').replace(/\s+/g," ").trim();
    const timestamp=String(e?.timestamp??e?.time??""),href=String(e?.href??e?.url??""),id=e?.id??e?.event_id??e?.uid;
    return {fingerprint:String(id??[timestamp,href,text].join("|")),text:text||"A new event was recorded in Torn."};
  }).filter(e=>e.fingerprint&&e.text);
}
async function claimTornEventFingerprints(events) {
  const db=await openBgDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("state","readwrite"),store=tx.objectStore("state"),req=store.get("torn-events-seen");
    let result=null;
    req.onsuccess=()=>{
      const previous=Array.isArray(req.result)?req.result:null,unique=[...new Map((events||[]).map(e=>[String(e.fingerprint),e])).values()],known=new Set(previous||[]),newEvents=previous?unique.filter(e=>!known.has(String(e.fingerprint))):[];
      result={firstCheck:!previous,newEvents};
      store.put([...new Set([...(previous||[]),...unique.map(e=>String(e.fingerprint))])].slice(-300),"torn-events-seen");
    };
    req.onerror=()=>{try{tx.abort()}catch{}};
    tx.oncomplete=()=>{db.close();resolve(result||{firstCheck:false,newEvents:[]})};
    tx.onerror=()=>{db.close();reject(tx.error)};
  });
}
async function logEvent(level,event,details={}) {
  try {
    const rows=(await bgGet("diagnostic-logs"))||[];
    rows.push({at:Date.now(),source:"service-worker",level,event,details});
    await bgSet("diagnostic-logs",rows.slice(-150));
  } catch(error) {
    // Logging must never stop alert monitoring.
  }
}
async function notify(id,title,body,prefs) {
  if(prefs && prefs[id]===false) { await logEvent('info','Notification skipped: preference disabled',{id}); return false; }
  await logEvent('info','Sending notification',{id,title});
  try { await self.registration.showNotification(title,{body,tag:"tcc-"+id+"-"+Date.now(),renotify:true,requireInteraction:true,vibrate:[200,100,200],silent:false,icon:"./icons/tcc-192.png",badge:"./icons/tcc-192.png",data:{url:"./"}}); await logEvent('success','Notification sent',{id,title}); return true; } catch(error) { await logEvent('error','Failed to display notification',{id,message:error.message}); return false; }
}
async function backgroundCheck() {
  const openWindows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  const visibleWindows=openWindows.filter(client=>client.visibilityState==="visible");
  if(visibleWindows.length) {
    await logEvent("info","Background check skipped: app is visible",{visibleWindows:visibleWindows.length,totalWindows:openWindows.length});
    return;
  }
  const started=Date.now();
  await logEvent('info','Background check started',{});
  const cfg=await bgGet("config");
  if(!cfg || !cfg.key || cfg.monitor?.enabled===false) { await logEvent('warn','Check skipped: configuration or monitoring is disabled',{hasConfig:!!cfg,hasKey:!!cfg?.key,monitorEnabled:cfg?.monitor?.enabled}); return; }
  if(typeof navigator!=="undefined" && navigator.onLine===false) { await logEvent('warn','Check skipped: device is offline',{}); return; }
  const prefs=cfg.notifications||{},monitor=cfg.monitor||{},states=(await bgGet("alarm-states"))||{};
  const now=Date.now(),chainWatch=cfg.chainWatch||{},watchOn=chainWatch.enabled===true;
  async function due(name,interval){const last=Number(await bgGet("poll-"+name))||0;if(now-last<interval)return false;await bgSet("poll-"+name,now);return true;}
  const specs=[
    {name:"bars",path:"/user/bars",interval:30000,always:true},
    {name:"cooldowns",path:"/user/cooldowns",interval:30000,always:true},
    {name:"money",path:"/user/money",interval:30000,always:true},
    {name:"cityshops",path:"/torn/cityshops",interval:60000,enabled:((await bgGet("config"))?.cityShopAlerts||[]).some(x=>x.enabled!==false)},
    {name:"races",path:"/user/races",interval:1800000,params:{limit:100}},
    {name:"events",path:"/user/newevents",interval:Math.max(5000,Math.min(86400000,Number(monitor.eventsIntervalSeconds)||30000)),params:{striptags:1,timestamp:Math.floor(now/1000)}},
    {name:"wars",path:"/faction/wars",interval:watchOn?30000:3600000},
    {name:"chain",path:"/faction/chain",interval:30000,enabled:watchOn}
  ];
  const dueSpecs=[];
  for(const spec of specs)if(spec.always||(spec.enabled!==false&&await due(spec.name,spec.interval)))dueSpecs.push(spec);
  const jobs=await Promise.allSettled(dueSpecs.map(spec=>torn(spec.path,cfg.key,spec.params||{})));
  const results={};for(let i=0;i<dueSpecs.length;i++){const spec=dueSpecs[i],j=jobs[i];results[spec.name]=j;await logEvent(j.status==='fulfilled'?'success':'error','Torn API request: '+spec.path,j.status==='fulfilled'?{status:'ok',schedule:spec.interval/1000+'s'}:{status:'error',message:j.reason?.message||'Unknown error'});}
  const barsResult=results.bars,cooldownsResult=results.cooldowns,moneyResult=results.money,racesResult=results.races,warsResult=results.wars,chainResult=results.chain,eventsResult=results.events;
  if(barsResult?.status==="fulfilled") {
    const raw=barsResult.value, bars=raw.bars||raw;
    for(const k of ["energy","nerve","happy"]) {
      const b=bars[k]; if(!b) continue;
      const cur=num(b.current),max=num(b.maximum);
      if(Number.isFinite(cur)&&Number.isFinite(max)&&max>0) {
        const active=cur>=max,sk="bar_"+k,prior=states[sk];
        await logEvent("info","Resource state checked",{resource:k,current:cur,maximum:max,full:active,previousState:prior??null,alertEnabled:prefs[k+"_full"]!==false});
        if(active&&prior!==true) await notify(k+"_full",({energy:"Energy",nerve:"Nerve",happy:"Happy"})[k]+" full", "Resource full: "+cur+"/"+max+".",prefs);
        states[sk]=active;
      }
    }
    const life=bars.life;
    if(life) {
      const cur=num(life.current),max=num(life.maximum),threshold=max*Number(monitor.lifeThreshold??100)/100;
      if(Number.isFinite(cur)&&Number.isFinite(max)&&max>0) {
        const active=cur<threshold,prior=states.life_below_threshold;
        if(active&&prior!==true) await notify("life_low","Life below threshold","Health: "+cur+"/"+max+".",prefs);
        states.life_below_threshold=active;
      }
    }
  }
  if(cooldownsResult?.status==="fulfilled") {
    const raw=cooldownsResult.value, cd=raw.cooldowns||raw;
    for(const k of ["drug","medical","booster"]) {
      if(cd[k]===undefined||cd[k]===null) continue;
      const sec=num(cd[k]); if(!Number.isFinite(sec)) continue;
      if(k==="booster") {
        const threshold=Math.max(0,Number(monitor.boosterThresholdHours??24))*3600;
        const active=threshold>0&&sec>0&&sec<=threshold,prior=states.booster_below_threshold;
        await logEvent("info","Cooldown de Booster avaliado",{secondsRemaining:sec,thresholdSeconds:threshold,insideThreshold:active,previousState:prior??null,alertEnabled:prefs.booster_soon!==false});
        if(active&&prior!==true) await notify("booster_soon","Booster cooldown below threshold","Approximately "+Math.ceil(sec/3600)+" h.",prefs);
        states.booster_below_threshold=active;
      }
      const active=sec<=0,sk="cd_"+k,prior=states[sk];
      if(active&&prior===false) await notify("cooldown_done",({drug:"Drug",medical:"Medical",booster:"Booster"})[k]+" cooldown terminado","This resource is available again.",prefs);
      states[sk]=active;
    }
  }
  if(moneyResult?.status==="fulfilled") {
    const raw=moneyResult.value,m=raw.money||raw,cash=num(m.wallet??m.money_onhand??m.cash_onhand??m.onhand);
    if(Number.isFinite(cash)) {
      const previous=await bgGet("cash-last");
      if(previous!==undefined&&cash-Number(previous)>=Math.max(1,Number(monitor.cashIncreaseThreshold)||100000))
        await notify("cash_increase","Cash on Hand increased","Increased by $"+(cash-Number(previous)).toLocaleString("en-US")+". Balance: $"+cash.toLocaleString("en-US")+".",prefs);
      await bgSet("cash-last",cash);
    }
  }
  if(results.cityshops?.status==="fulfilled") {
    const data=results.cityshops.value,raw=data.cityshops||data.data?.cityshops,shops=Array.isArray(raw)?raw:Object.entries(raw||{}).map(([id,shop])=>({id,...(shop||{})})),alerts=(cfg.cityShopAlerts||[]).filter(x=>x.enabled!==false),found=new Map();
    for(const shop of shops){const inv=shop.items??shop.inventory??[],items=Array.isArray(inv)?inv:Object.entries(inv||{}).map(([id,it])=>({id,...(it||{})}));for(const item of items){const id=item?.id??item?.item_id;if(id==null)continue;const stockRaw=item.stock?.current??item.stock?.maximum??item.stock??item.amount??item.quantity??item.in_stock??0,stock=Number(stockRaw);if(Number.isFinite(stock)&&stock>0)found.set(String(id),{name:item.name||("Item #"+id),shop:shop.name||("Shop "+shop.id),stock,price:item.price})}}
    const states=(await bgGet("city-shop-alert-states"))||{};
    for(const alert of alerts){const id=String(alert.id),match=found.get(id),active=!!match;if(active&&states[id]!==true)await notify("city_shop_item","🏬 City shop item available",match.name+" is available at "+match.shop+" · Stock: "+match.stock+(match.price!=null?" · $"+Number(match.price).toLocaleString("en-US"):""),prefs);states[id]=active}
    await bgSet("city-shop-alert-states",states);
  }
  if(eventsResult?.status==="fulfilled") {
    const events=normalizeTornEvents(eventsResult.value),claim=await claimTornEventFingerprints(events);
    await logEvent("info","Torn new events checked",{returned:events.length,firstCheck:claim.firstCheck,newEvents:claim.newEvents.length,intervalSeconds:Math.max(5,Math.floor(Number(monitor.eventsIntervalSeconds)||30))});
    for(const event of claim.newEvents) await notify("torn_event","📜 Torn Event",event.text.slice(0,240),prefs);
  }
  if(racesResult?.status==="fulfilled") {
    const raw=racesResult.value;
    const races=raw.races||raw.user?.races||raw.data?.races||(Array.isArray(raw)?raw:[]);
    const finished=[];
    for(const race of races) {
      if(!race||typeof race!=="object") continue;
      const id=String(race.id??race.race_id??race.racing_id??"");
      if(!id) continue;
      const status=String(race.status??race.state??"").toLowerCase();
      const done=status==="finished";
      if(done) finished.push({id,race});
    }
    const claim=await claimFinishedRaceIds(finished.map(x=>x.id));
    await logEvent("info","Races checked",{returned:races.length,finished:finished.length,firstCheck:claim.firstCheck,newFinished:claim.newIds.length});
    for(const entry of finished) if(claim.newIds.includes(entry.id)) {
      const race=entry.race;
      const mine=(race.results||[]).find(result=>cfg.playerId!=null&&String(result.driver_id)===String(cfg.playerId));
      const position=mine?.position??race.position??race.place??race.rank;
      const track=race.track_name??race.track?.name??"";
      const title=race.title||"Race";
      const result=[title,track,position!=null?"Position #"+position:"",mine?.car_item_name||""].filter(Boolean).join(" · ");
      await notify("race_finished","🏁 Race finished",result||"Your race has finished. Open TCC to see the result.",prefs);
    }
  }
  const rankedWar=warsResult?.status==="fulfilled"?(warsResult.value.wars?.ranked??null):null;
  if(chainResult?.status==="fulfilled"){const raw=chainResult.value,chain=raw.chain??raw.faction?.chain??null;await logEvent("info","Chain Watch state checked",chain?{enabled:true,chainId:chain.id??null,remainingSeconds:Number(chain.timeout)||0}:{enabled:true,active:false});}
  const warStart=rankedWar&&Number(rankedWar.start)>0?Number(rankedWar.start)*1000:null;
  await logEvent("info","War status checked",rankedWar?{warId:rankedWar.war_id,start:warStart?new Date(warStart).toISOString():null,hasStart:!!warStart}:{rankedWar:false});
  if(warStart) {
    const start=warStart,now=Date.now(),left=start-now;
    if(Number.isFinite(start)&&left>=-5*60*1000) {
      const fired=(await bgGet("war-fired"))||{};
      if(fired.warId!==rankedWar.war_id){for(const key of Object.keys(fired))if(key!=="warId")delete fired[key];fired.warId=rankedWar.war_id;}
      const alerts=[["war_48h",48*3600000,"War starts in 48 hours","Time to prepare your energy stack."],["war_6h",6*3600000,"War starts in 6 hours","Final energy stack preparation."],["war_1h",3600000,"War starts in 1 hour","The war is about to start."],["war_start",0,"The war has started!","It's time to take action."]];
      for(const [id,ms,title,body] of alerts) if(left<=ms&&!fired[id]&&left>=-5*60*1000) {await notify(id,title,body,prefs);fired[id]=true;}
      await bgSet("war-fired",fired);
    }
  }
  if(cfg.tsKey) {
    try {
      const response=await fetch("https://www.tornstats.com/api/v2/"+encodeURIComponent(cfg.tsKey)+"/loot",{headers:{Accept:"application/json"},cache:"no-store"});
      const loot=await response.json();
      if(response.ok&&loot.status!==false&&!loot.error) {
        const lp=cfg.lootPrefs||{},levels=lp.levels||{},npcs=lp.npcs||{},leads=lp.leadMinutes||{},fired=(await bgGet("loot-fired"))||{},now=Math.floor(Date.now()/1000);
        for(const [npcId,npc] of Object.entries(loot)) {
          if(!/^\d+$/.test(npcId)||!npc||typeof npc!=="object"||npcs[npcId]===false) continue;
          for(const level of [2,3,4,5]) {
            if(!levels[level]) continue;
            const ts=Number(npc["loot_"+level]),lead=Math.max(1,Number(leads[level])||5)*60,alarmKey=npcId+"_"+level+"_"+ts;
            if(Number.isFinite(ts)&&ts>0&&now>=ts-lead&&now<ts&&!fired[alarmKey]) {
              await notify("loot_level",(npc.name||("NPC "+npcId))+" — Loot level "+level,"Expected spawn in "+(leads[level]||5)+" minutes.",prefs);
              fired[alarmKey]=Date.now();
            }
          }
        }
        await bgSet("loot-fired",fired);
      }
    } catch(error) {
      // TornStats is optional; Torn monitoring continues even if this source is unavailable.
    }
  }
  await bgSet("alarm-states",states);
  const errors=jobs.filter(x=>x.status==='rejected').map(x=>x.reason?.message||'API error');
  await bgSet("background-last-run",{at:Date.now(),durationMs:Date.now()-started,errors});
  await logEvent(errors.length?'warn':'success','Background check completed',{durationMs:Date.now()-started,errorCount:errors.length,errors});
}
self.addEventListener("periodicsync", event => {
  if(event.tag===BG_TAG) event.waitUntil(backgroundCheck().catch(async error=>{await logEvent('error','General background check failure',{message:error.message,stack:String(error.stack||'').slice(0,500)});throw error;}));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
    for(const client of list) if("focus" in client) return client.focus();
    if(clients.openWindow) return clients.openWindow("./");
  }));
});
