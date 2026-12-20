'use strict';
const API='https://api.torn.com/v2';
let key=localStorage.getItem('tcc_api_key')||'';
let cache={stocks:null,userStocks:null,stockForecasts:{},inventory:[],inventoryRaw:null,bazaar:null,itemmarket:null,publicBazaar:{},marketLoading:{},marketErrors:{},itemCatalog:null,chain:null,faction:null,travel:null,travelStocks:null,travelStockRows:[],bars:null,profile:null,money:null};
let keyRejected=false;
const readJSON=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k)||'')}catch{return fallback}};
let local={watchlist:readJSON('tcc_watchlist',[]),targets:readJSON('tcc_targets',[])};
let targetSearchCache={};
const NOTIFICATION_GROUPS=[
 {title:'⚔️ Faction & War',items:[['war_announce','War announced'],['war_48h','War — 48 hours before'],['war_6h','Guerra — 6 hours antes'],['war_1h','Guerra — 1 hour antes'],['war_start','War starts'],['war_attack','Incoming attack / war activity']]},
 {title:'⚡ Player status',items:[['energy_full','Energy full'],['nerve_full','Nerve full'],['happy_full','Happy full'],['life_low','Life below maximum'],['booster_soon','Booster cooldown below threshold'],['cooldown_done','Cooldown completed']]},
 {title:'⛓ Chain & Faction',items:[['chain_end','Chain perto do fim'],['chain_bonus','Bonus / chain milestone'],['faction_event','Event da faction']]},
 {title:'💰 Mercado & Bazaar',items:[['market_price','Market price alert'],['market_opportunity','Oportunidade de compra/venda'],['bazaar_sale','Venda no Bazaar'],['bazaar_change','Bazaar listing change'],['cash_increase','Aumento de Cash on Hand']]},
 {title:'✈️ Travel & Players',items:[['travel_arrival_soon','Travel — arrival approaching'],['travel_return','Travel return'],['travel_stock','Overseas stock / opportunity'],['watchlist_online','Watchlist player online'],['watchlist_change','Followed player update']]},
 {title:'🛡 NPC & Loot',items:[['npc_spawn','NPC available'],['loot_ready','Loot available'],['loot_level','New loot level']]},
 {title:'🏁 Racing',items:[['race_finished','Race finished']]}
];
let notificationPrefs=Object.assign(Object.fromEntries(NOTIFICATION_GROUPS.flatMap(g=>g.items.map(([id])=>[id,true]))),readJSON('tcc_notification_prefs',{}));
function saveTravelAlertLead(){alarmMonitorPrefs.travelAlertLeadSeconds=[5,60].includes(Number($('travelAlertLeadSeconds')?.value))?Number($('travelAlertLeadSeconds').value):60;localStorage.setItem('tcc_alarm_monitor_prefs',JSON.stringify(alarmMonitorPrefs));syncBackgroundConfig();}
function saveNotificationPrefs(){localStorage.setItem('tcc_notification_prefs',JSON.stringify(notificationPrefs));renderNotificationSettings();syncBackgroundConfig()}
function renderNotificationSettings(){const root=$('notificationSettings');if(!root)return;root.innerHTML=NOTIFICATION_GROUPS.map(g=>`<div class="data-group"><div class="data-group-title">${g.title}</div>${g.items.map(([id,label])=>`<label class="row" style="justify-content:space-between;margin:0;padding:7px 0;border-top:1px solid var(--line)"><span>${label}</span><input type="checkbox" style="width:20px;height:20px" ${notificationPrefs[id]!==false?'checked':''} onchange="setNotificationPref('${id}',this.checked)"></label>`).join('')}</div>`).join('');const master=$('notifyMaster');if(master){const vals=Object.values(notificationPrefs);master.checked=vals.length>0&&vals.every(Boolean);master.indeterminate=vals.some(Boolean)&&!master.checked}updateNotificationPermissionStatus()}
function setNotificationPref(id,value){notificationPrefs[id]=!!value;localStorage.setItem('tcc_notification_prefs',JSON.stringify(notificationPrefs));syncBackgroundConfig();const master=$('notifyMaster');if(master){const vals=Object.values(notificationPrefs);master.checked=vals.every(Boolean);master.indeterminate=vals.some(Boolean)&&!master.checked}}
function toggleAllNotifications(value){Object.keys(notificationPrefs).forEach(id=>notificationPrefs[id]=!!value);localStorage.setItem('tcc_notification_prefs',JSON.stringify(notificationPrefs));renderNotificationSettings();syncBackgroundConfig()}
function updateNotificationPermissionStatus(){const el=$('notificationPermissionStatus');if(!el)return;if(!('Notification'in window)){el.textContent='This context ('+location.protocol+') does not support the Notifications API. Open the app in a supported browser/origin.';return}el.textContent='Browser permission: '+({granted:'allowed',denied:'blocked',default:'not authorized yet'}[Notification.permission]||Notification.permission)+' · origin: '+location.protocol+' (notifications may require HTTPS/localhost).'}
async function requestNotificationPermission(){if(!('Notification'in window)){toast('This browser does not support notifications.');return}try{const p=await Notification.requestPermission();updateNotificationPermissionStatus();toast(p==='granted'?'Notifications are allowed in this browser.':p==='denied'?'Permission blocked in browser settings.':'Permission not granted.')}catch(e){toast('Could not request permission: '+e.message)}}
async function testNotification(){await recordTccLog('info','Manual notification test started',{permission:('Notification'in window)?Notification.permission:'unsupported'});if(!('Notification'in window)||Notification.permission!=='granted'){toast('Allow notifications first.');return}try{const reg=await navigator.serviceWorker.ready;await reg.showNotification('Torn Command Center',{body:'Test notification. If Android allows priority alerts, it should appear at the top of the screen.',icon:'./icons/tcc-192.png',badge:'./icons/tcc-192.png',tag:'tcc-test',renotify:true,requireInteraction:true,vibrate:[200,100,200]});await recordTccLog('success','Test notification displayed',{});}catch(e){await recordTccLog('error','Test notification failed',{message:e.message});toast('Could not display notification: '+e.message)}}



// Local-only background monitoring: same-origin IndexedDB is shared with the Service Worker.
const TCC_BG_DB='tcc-background-v1',TCC_BG_TAG='tcc-alert-check';
function bgDb(){return new Promise((resolve,reject)=>{const q=indexedDB.open(TCC_BG_DB,1);q.onupgradeneeded=()=>q.result.createObjectStore('state');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})}
async function bgSet(k,v){const db=await bgDb();return new Promise((resolve,reject)=>{const tx=db.transaction('state','readwrite');tx.objectStore('state').put(v,k);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(tx.error)}})}
async function bgGet(k){const db=await bgDb();return new Promise((resolve,reject)=>{const tx=db.transaction('state','readonly'),req=tx.objectStore('state').get(k);req.onsuccess=()=>{db.close();resolve(req.result)};req.onerror=()=>{db.close();reject(req.error)}})}
async function recordTccLog(level,event,details={}){try{const rows=(await bgGet('diagnostic-logs'))||[];rows.push({at:Date.now(),source:'app',level,event,details});await bgSet('diagnostic-logs',rows.slice(-150));}catch(e){console.warn('TCC log write failed',e)}}
function renderTccLogs(rows){const box=$('tccLogs'),count=$('tccLogCount'),status=$('tccLogStatus');if(!box)return;const data=Array.isArray(rows)?rows.slice().reverse():[];if(count)count.textContent=data.length+' entries';if(status)status.textContent='Local storage · '+(data.length?'last event: '+new Date(data[0].at).toLocaleString('en-GB'):'no events recorded');box.innerHTML=data.length?data.map(x=>{const d=x.details||{};return '<div style="padding:8px 9px;border-bottom:1px solid var(--line);font-size:11px"><div style="display:flex;justify-content:space-between;gap:8px"><strong>'+esc(x.event||'Event')+'</strong><span class="muted">'+new Date(x.at).toLocaleString('en-GB')+'</span></div><div class="tiny">'+esc((x.source||'app')+' · '+(x.level||'info'))+'</div>'+(Object.keys(d).length?'<pre style="margin:6px 0 0;max-height:110px">'+esc(JSON.stringify(d,null,2))+'</pre>':'')+'</div>'}).join(''):'<div class="empty">No entries yet. Check here after a monitoring run.</div>'}
async function refreshTccLogs(){try{renderTccLogs((await bgGet('diagnostic-logs'))||[])}catch(e){const s=$('tccLogStatus');if(s)s.textContent='Could not read logs: '+e.message}}
async function clearTccLogs(){if(!confirm('Delete diagnostic logs from this device?'))return;await bgSet('diagnostic-logs',[]);renderTccLogs([])}
async function exportTccLogs(){try{const rows=(await bgGet('diagnostic-logs'))||[];const blob=new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='tcc-diagnostic-logs.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){toast('Could not export: '+e.message)}}
async function syncBackgroundConfig(){if(!('indexedDB'in window))return;try{await bgSet('config',{key,playerId:cache.profile?.id||null,notifications:notificationPrefs,monitor:alarmMonitorPrefs,chainWatch:{enabled:chainWatchEnabled,intervals:chainWatchIntervals},war:readJSON('tcc_war_schedule',null),tsKey:readJSON('tcc_external_apis',{}).tsKey||'',lootPrefs:readJSON('tcc_loot_alarm_prefs',{}),updated:Date.now()});await recordTccLog('info','Monitoring settings synchronized',{monitorEnabled:alarmMonitorPrefs.enabled!==false,foregroundIntervalSeconds:Math.max(5,Math.min(30,Number(alarmMonitorPrefs.interval)||30)),backgroundRequestedIntervalSeconds:Math.max(5,Math.min(30,Number(alarmMonitorPrefs.interval)||30))});updateBackgroundStatus()}catch(e){await recordTccLog('error','Failed to synchronize settings',{message:e.message});const el=$('backgroundSyncStatus');if(el)el.textContent='Could not save local background settings: '+e.message}}
async function updateBackgroundStatus(){
 refreshTccLogs();
 const summary=$('backgroundSyncStatus'),list=$('backgroundSystemChecks');
 if(!summary||!list)return;
 const checks=[];
 const add=(name,ok,detail,kind='required')=>checks.push({name,ok,detail,kind});
 const standalone=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true;
 add('App instalada (PWA)',standalone,standalone?'The app is installed.':'The app appears to be open in a browser. Install it on your home screen for better background support.','recommended');
 add('Secure connection (HTTPS)',window.isSecureContext,window.isSecureContext?'Secure context is active.':'HTTPS is required for background services.');
 add('Notifications',('Notification'in window)&&Notification.permission==='granted',!('Notification'in window)?'This browser does not support notifications.':('Permission: '+Notification.permission+'.'));
 add('Torn API key',!!key,key?'Key configured.':'Connect your Torn API key.');
 add('IndexedDB',('indexedDB'in window),('indexedDB'in window)?'Local storage is available.':'IndexedDB is unavailable.');
 add('Automatic monitoring',alarmMonitorPrefs.enabled!==false,alarmMonitorPrefs.enabled!==false?'Foreground monitoring is active.':'Automatic monitoring is disabled.');
 let reg=null,hasSW=false,hasPeriodic=false,registered=false,periodicPermission='unknown';
 if('serviceWorker'in navigator){
  try{reg=await navigator.serviceWorker.getRegistration('./');hasSW=!!(reg&&reg.active);if(!reg)reg=await navigator.serviceWorker.ready;hasSW=!!reg.active;hasPeriodic=!!reg.periodicSync;if(hasPeriodic){const tags=await reg.periodicSync.getTags();registered=tags.includes(TCC_BG_TAG)}}
  catch(e){await recordTccLog('error','System check: Service Worker inspection failed',{message:e.message})}
 }
 add('Service Worker',hasSW,hasSW?'Active.':'Not active or not registered.');
 add('Periodic Background Sync suportado',hasPeriodic,hasPeriodic?'This browser supports Periodic Background Sync.':'This browser/device does not support this feature.');
 if(hasPeriodic){
  try{periodicPermission=(await navigator.permissions.query({name:'periodic-background-sync'})).state}catch(e){periodicPermission='unavailable'}
  add('Background Sync permission',periodicPermission==='granted','Status: '+periodicPermission+'.');
  add('Background Sync registration',registered,registered?'Registration '+TCC_BG_TAG+' active.':'Registration is not active yet.');
 }else add('Background Sync registration',false,'Cannot be registered in this browser.');
 add('Internet connection',navigator.onLine!==false,navigator.onLine===false?'Device is offline.':'Device is online.');
 const good=checks.filter(x=>x.ok).length,required=checks.filter(x=>x.kind==='required'),requiredGood=required.filter(x=>x.ok).length;
 list.innerHTML=checks.map(x=>'<div class="row" style="justify-content:space-between;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid var(--line)"><div style="min-width:0"><strong style="font-size:12px">'+esc(x.name)+'</strong><div class="tiny">'+esc(x.detail)+'</div></div><span class="'+(x.ok?'ok':x.kind==='recommended'?'warn':'bad')+'" style="white-space:nowrap;font-size:11px;font-weight:700">'+(x.ok?'ACTIVE':x.kind==='recommended'?'RECOMMENDED':'MISSING')+'</span></div>').join('');
 const last=await bgGet('background-last-run').catch(()=>null);
 let msg=requiredGood+'/'+required.length+' requisitos essenciais ativos.';
 if(last?.at)msg+=' Last run: '+new Date(last.at).toLocaleString('en-GB')+(last.errors?.length?' · erros: '+last.errors.join('; '):'');
 else msg+=' No background run has been recorded yet.';
 summary.textContent=msg;
 await recordTccLog('info','System readiness checked',{checks:checks.map(x=>({name:x.name,ok:x.ok,kind:x.kind})),periodicPermission,registered,lastBackgroundRun:last?.at||null});
}async function enableBackgroundMonitoring(){try{await recordTccLog('info','Background activation started',{secureContext:window.isSecureContext,serviceWorkerSupported:'serviceWorker'in navigator,periodicSyncSupported:!!(navigator.serviceWorker&&'periodicSync'in ServiceWorkerRegistration.prototype),notificationPermission:('Notification'in window)?Notification.permission:'unsupported'});if(!('Notification'in window)||!('serviceWorker'in navigator)){await recordTccLog('error','Background activation failed: required APIs not supported',{});toast('This browser does not support notifications or Service Workers.');return}const permission=await Notification.requestPermission();await recordTccLog(permission==='granted'?'success':'warn','Notification permission checked',{permission});if(permission!=='granted'){updateNotificationPermissionStatus();toast('Notification permission is required.');return}if(!key){await recordTccLog('error','Background activation stopped: Torn API key missing',{});toast('Connect your Torn API key first.');return}alarmMonitorPrefs.enabled=true;alarmMonitorPrefs.interval=Math.max(5,Math.min(30,Number($('alarmPollSeconds')?.value)||Number(alarmMonitorPrefs.interval)||30));localStorage.setItem('tcc_alarm_monitor_prefs',JSON.stringify(alarmMonitorPrefs));if($('alarmMonitorEnabled'))$('alarmMonitorEnabled').checked=true;if($('alarmPollSeconds'))$('alarmPollSeconds').value=String(alarmMonitorPrefs.interval);startAlarmMonitor();await syncBackgroundConfig();const reg=await navigator.serviceWorker.ready;await recordTccLog('success','Service Worker ready for background tasks',{scope:reg.scope,state:reg.active?.state||'unknown'});if(!('periodicSync'in reg)){await recordTccLog('error','Periodic Background Sync not supported by this registration',{});updateBackgroundStatus();toast('Foreground monitoring is active; this device does not support Periodic Background Sync.');return}let perm='unknown';try{perm=(await navigator.permissions.query({name:'periodic-background-sync'})).state}catch(e){await recordTccLog('warn','Could not query Periodic Background Sync permission',{name:e.name,message:e.message})}await recordTccLog(perm==='granted'?'success':'warn','Periodic Background Sync permission checked',{permission:perm});if(perm!=='granted'){toast('Foreground monitoring is active; Chrome did not grant periodic sync permission.');await updateBackgroundStatus();return}const backgroundSeconds=Math.max(5,Math.min(30,Number(alarmMonitorPrefs.interval)||30));await reg.periodicSync.register(TCC_BG_TAG,{minInterval:backgroundSeconds*1000});const tags=await reg.periodicSync.getTags();const registered=tags.includes(TCC_BG_TAG);await recordTccLog(registered?'success':'error','Periodic Background Sync registration result',{tag:TCC_BG_TAG,registered,tags,requestedMinIntervalMs:backgroundSeconds*1000,permission:perm});await updateBackgroundStatus();toast(registered?'Background registered; execution depends on Android/Chrome scheduling.':'Chrome did not confirm background registration.')}catch(e){await recordTccLog('error','Background activation failed',{name:e.name,message:e.message,stack:String(e.stack||'').slice(0,500)});const el=$('backgroundSyncStatus');if(el)el.textContent='Background activation failed: '+e.message;toast('Background activation failed: '+e.message)}}

// Central alarm monitor. It polls only while this HTML is open; browser/Android may suspend it in background.
let alarmMonitorTimer=null;
let alarmMonitorPrefs=Object.assign({enabled:true,interval:30,lifeThreshold:100,boosterThresholdHours:24,cashIncreaseThreshold:100000,sound:false,vibrate:true,travelAlertLeadSeconds:60},readJSON('tcc_alarm_monitor_prefs',{}));
if(!localStorage.getItem('tcc_alarm_monitor_migrated_v3')){alarmMonitorPrefs.enabled=true;alarmMonitorPrefs.interval=30;localStorage.setItem('tcc_alarm_monitor_migrated_v3','1');}
alarmMonitorPrefs.interval=30;localStorage.setItem('tcc_alarm_monitor_prefs',JSON.stringify(alarmMonitorPrefs));
const API_RATE_LIMITS={torn:{label:"Torn API",perMinute:100},weav3r:{label:"TornW3B / Weav3r"},ffscouter:{label:"FFScouter"},yata:{label:"YATA"},torntracker:{label:"Torn Tracker"}};
function recordApiRequest(apiName){const all=readJSON("tcc_api_request_log",{}),now=Date.now(),rows=Array.isArray(all[apiName])?all[apiName]:[];rows.push(now);all[apiName]=rows.filter(t=>now-t<3600000);localStorage.setItem("tcc_api_request_log",JSON.stringify(all));renderApiUsage();}
function renderApiUsage(){const el=$("apiUsageStatus");if(!el)return;const all=readJSON("tcc_api_request_log",{}),now=Date.now(),seconds=Math.max(5,Math.min(30,Number(alarmMonitorPrefs.interval)||30)),perMinute=Math.ceil(240/seconds);el.innerHTML='<div class="data-group-title">📊 API Usage — Last Hour</div>'+Object.entries(API_RATE_LIMITS).map(([id,cfg])=>{const rows=all[id]||[],n=rows.filter(t=>now-t<3600000).length,lastMinute=rows.filter(t=>now-t<60000).length,limit=cfg.perMinute?cfg.perMinute+" requests in any rolling 60-second window":"Hourly limit not published",near=cfg.perMinute&&lastMinute>=80?'<span class="bad"> · approaching the limit!</span>':"";return '<div class="row" style="justify-content:space-between;padding:5px 0;border-top:1px solid var(--line)"><span>'+cfg.label+'</span><strong>'+n+' requests/hour</strong></div><div class="tiny">Last 60 sec: '+lastMinute+' · Limit: '+limit+near+'</div>'}).join("")+'<div class="tiny" style="margin-top:6px">Torn allows a maximum of 100 requests per user in any rolling 60-second window, across all API keys. The TCC counter only tracks requests made by this app; other tools also use the same quota. Hourly limits for the other APIs have not been published or confirmed.</div><div class="tiny">Automatic monitoring: approximately '+perMinute+' Torn requests per minute, with the current interval of '+seconds+' seconds (estimate excluding other apps or modules).</div>';}
function saveAlarmMonitorSettings(){alarmMonitorPrefs={...alarmMonitorPrefs,enabled:!!$('alarmMonitorEnabled')?.checked,interval:Math.max(5,Math.min(30,Number($('alarmPollSeconds')?.value)||30)),lifeThreshold:Number($('lifeAlertThreshold')?.value)||100,boosterThresholdHours:Number($('boosterAlertThreshold')?.value??24),cashIncreaseThreshold:Math.max(1,Number($('cashIncreaseThreshold')?.value)||100000),sound:!!$('alarmSoundEnabled')?.checked,vibrate:!!$('alarmVibrateEnabled')?.checked};if($('alarmPollSeconds'))$('alarmPollSeconds').value=String(alarmMonitorPrefs.interval);localStorage.setItem('tcc_alarm_monitor_prefs',JSON.stringify(alarmMonitorPrefs));recordTccLog('info','Monitoring preferences saved',{monitorEnabled:alarmMonitorPrefs.enabled,foregroundIntervalSeconds:alarmMonitorPrefs.interval});renderApiUsage();syncBackgroundConfig();startAlarmMonitor();}
function loadAlarmMonitorSettings(){if($('alarmMonitorEnabled'))$('alarmMonitorEnabled').checked=alarmMonitorPrefs.enabled!==false;if($('alarmPollSeconds'))$('alarmPollSeconds').value=String(Math.max(5,Math.min(30,Number(alarmMonitorPrefs.interval)||30)));renderApiUsage();if($('lifeAlertThreshold'))$('lifeAlertThreshold').value=String(alarmMonitorPrefs.lifeThreshold||100);if($('boosterAlertThreshold'))$('boosterAlertThreshold').value=String(alarmMonitorPrefs.boosterThresholdHours??24);if($('cashIncreaseThreshold'))$('cashIncreaseThreshold').value=String(alarmMonitorPrefs.cashIncreaseThreshold??100000);if($('travelAlertLeadSeconds'))$('travelAlertLeadSeconds').value=String([5,60].includes(Number(alarmMonitorPrefs.travelAlertLeadSeconds))?Number(alarmMonitorPrefs.travelAlertLeadSeconds):(Number(alarmMonitorPrefs.travelAlertLeadMinutes)===1?60:60));if($('alarmSoundEnabled'))$('alarmSoundEnabled').checked=!!alarmMonitorPrefs.sound;if($('alarmVibrateEnabled'))$('alarmVibrateEnabled').checked=alarmMonitorPrefs.vibrate!==false;}
function playAlarmFeedback(){if(alarmMonitorPrefs.vibrate&&navigator.vibrate)try{navigator.vibrate([180,80,180])}catch{}if(alarmMonitorPrefs.sound){try{const C=window.AudioContext||window.webkitAudioContext;if(C){const c=new C(),o=c.createOscillator(),g=c.createGain();o.connect(g);g.connect(c.destination);o.frequency.value=880;g.gain.value=.08;o.start();o.stop(c.currentTime+.22);o.onended=()=>c.close()}}catch{}}}
function sendTccNotice(id,title,body){if(notificationPrefs[id]===false){recordTccLog('info','Alert skipped: preference disabled',{id});return}playAlarmFeedback();recordTccLog('info','Alerta em primeiro plano solicitado',{id,title,body});if(!('Notification'in window)||Notification.permission!=='granted'){toast(title+' — '+body);recordTccLog('warn','Native notification unavailable; in-app alert displayed',{id,permission:('Notification'in window)?Notification.permission:'unsupported'});return}if('serviceWorker'in navigator){navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,{body,tag:'tcc-'+id,renotify:true,requireInteraction:true,vibrate:[200,100,200],icon:'./icons/tcc-192.png',badge:'./icons/tcc-192.png',data:{url:'./'}})).then(()=>recordTccLog('success','Foreground notification displayed',{id,title})).catch(e=>{recordTccLog('error','Foreground notification failed',{id,message:e.message});toast(title+' — '+body)});return}try{new Notification(title,{body,tag:'tcc-'+id,renotify:true});recordTccLog('success','Browser notification displayed',{id,title})}catch(e){recordTccLog('error','Browser notification failed',{id,message:e.message});toast(title+' — '+body)}}
function alertState(keyName,active,id,title,body,firstSample=true){const states=readJSON('tcc_alarm_states',{}),prior=states[keyName],shouldNotify=!!active&&prior!==true&&(prior!==undefined||firstSample);if(shouldNotify){recordTccLog('info','Alert condition triggered',{state:keyName,notificationId:id,previousState:prior??null});sendTccNotice(id,title,body)}states[keyName]=!!active;localStorage.setItem('tcc_alarm_states',JSON.stringify(states));}
function evaluateResourceAlerts(){const bars=cache.bars?.bars||cache.bars||{},cd=cache.cooldowns?.cooldowns||cache.cooldowns||{};for(const k of ['energy','nerve','happy']){const b=bars[k];if(!b)continue;const cur=Number(b.current),max=Number(b.maximum);if(!Number.isFinite(cur)||!Number.isFinite(max)||max<=0)continue;alertState('bar_'+k,cur>=max,k+'_full',k==='energy'?'Energy full':k==='nerve'?'Nerve full':'Happy full',`Resource full: ${cur}/${max}.`)}
 const life=bars.life;if(life){const cur=Number(life.current),max=Number(life.maximum);if(Number.isFinite(cur)&&Number.isFinite(max)&&max>0){const threshold=max*Number(alarmMonitorPrefs.lifeThreshold||100)/100;const low=cur<threshold;alertState('life_below_threshold',low,'life_low','Life below maximum',`Your life is at ${cur}/${max} (${Math.round(cur/max*100)}%).`);}}
 for(const k of ['drug','medical','booster']){if(cd[k]==null)continue;const value=cd[k],sec=Number(value&&typeof value==='object'?(value.remaining??value.current??value.value):value);if(!Number.isFinite(sec))continue;if(k==='booster'){const threshold=Math.max(0,Number(alarmMonitorPrefs.boosterThresholdHours??24))*3600;const soon=threshold>0&&sec>0&&sec<=threshold;alertState('booster_below_threshold',soon,'booster_soon','Cooldown de Booster below do limite',`Booster available in ${formatClock(sec)}.`);}alertState('cd_'+k,sec<=0,'cooldown_done',({drug:'Drug',medical:'Medical',booster:'Booster'})[k]+' cooldown terminado','This resource is available again.',false);}}
async function checkCashOnHand(){const d=await safe('/user/money');if(d._error){$('money').textContent='Unavailable';$('money').title=d._error;return}const m=d.money||d;const raw=m.wallet??m.money_onhand??m.cash_onhand??m.onhand;const cash=typeof raw==='number'?raw:(raw!==undefined&&raw!==null&&raw!==''?Number(raw):NaN);if(!Number.isFinite(cash)){$('money').textContent='Unavailable';$('money').title='The API did not return your wallet balance.';return}cache.money=cash;$('money').textContent=money(cash);$('money').title='Cash on Hand · carteira';const previous=localStorage.getItem('tcc_cash_on_hand_last');if(previous!==null){const old=Number(previous),increase=cash-old,threshold=Math.max(1,Number(alarmMonitorPrefs.cashIncreaseThreshold)||100000);if(Number.isFinite(old)&&increase>=threshold)sendTccNotice('cash_increase','Cash on Hand increased','Increased by '+money(increase)+'. Current balance: '+money(cash)+'.')}localStorage.setItem('tcc_cash_on_hand_last',String(cash));}
let alarmMonitorInFlight=false;
let alarmMonitorEffectiveInterval=30;
async function claimFinishedRaceIds(ids){const db=await bgDb();return new Promise((resolve,reject)=>{const tx=db.transaction('state','readwrite'),store=tx.objectStore('state'),req=store.get('racing-finished-seen');let result=null;req.onsuccess=()=>{const previous=Array.isArray(req.result)?req.result:null,unique=[...new Set((ids||[]).map(String))],known=new Set(previous||[]),newIds=previous?unique.filter(id=>!known.has(id)):[];result={firstCheck:!previous,newIds};store.put([...new Set([...(previous||[]),...unique])].slice(-300),'racing-finished-seen')};req.onerror=()=>{try{tx.abort()}catch{}};tx.oncomplete=()=>{db.close();resolve(result||{firstCheck:false,newIds:[]})};tx.onerror=()=>{db.close();reject(tx.error)}})}
async function checkFinishedRaces(data){const races=Array.isArray(data?.races)?data.races:Array.isArray(data?.user?.races)?data.user.races:Array.isArray(data?.data?.races)?data.data.races:[];const finished=races.filter(r=>r&&String(r.status||r.state||'').toLowerCase()==='finished'&&r.id!=null);const claim=await claimFinishedRaceIds(finished.map(r=>r.id));await recordTccLog('info','Races checked in the foreground',{returned:races.length,finished:finished.length,firstCheck:claim.firstCheck,newFinished:claim.newIds.length});for(const race of finished){if(!claim.newIds.includes(String(race.id)))continue;const track=race.track_name||race.track?.name||racingTrack(race.track_id)?.title||'',mine=(race.results||[]).find(x=>String(x.driver_id)===String(cache.profile?.id)),position=mine?.position,car=mine?.car_item_name,body=[race.title||'Race',track,position!=null?'Position #'+position:null,car].filter(Boolean).join(' · ');sendTccNotice('race_finished','🏁 Race finished',body||'Your race has finished. Open TCC to see the result.')}}
function apiPollDue(name,intervalMs){const keyName='tcc_api_poll_'+name,last=Number(localStorage.getItem(keyName)||0),now=Date.now();if(now-last<intervalMs)return false;localStorage.setItem(keyName,String(now));return true}
async function alarmMonitorTick(){if(!key||alarmMonitorPrefs.enabled===false||alarmMonitorInFlight)return;alarmMonitorInFlight=true;const started=Date.now();try{
 const stamp=Math.floor(Date.now()/1000),tasks=[];
 tasks.push((async()=>{const b=await safe('/user/bars',{timestamp:stamp});if(!b._error){cache.bars=b.bars||b;buildResourceTimers();evaluateResourceAlerts();await recordTccLog('success','Torn /user/bars query completed',{})}else await recordTccLog('error','Torn API request failed: /user/bars',{message:b._error})})());
 tasks.push((async()=>{const c=await safe('/user/cooldowns',{timestamp:stamp});if(!c._error){cache.cooldowns=c;await recordTccLog('success','Torn /user/cooldowns query completed',{})}else await recordTccLog('error','Torn API request failed: /user/cooldowns',{message:c._error})})());
 tasks.push(checkCashOnHand());
 if(apiPollDue('races',30*60*1000))tasks.push((async()=>{const races=await safe('/user/races',{limit:100,timestamp:stamp});if(!races._error){await recordTccLog('success','Torn /user/races query completed',{schedule:'30 minutes'});await checkFinishedRaces(races)}else await recordTccLog('error','Torn API request failed: /user/races',{message:races._error})})());
 const warInterval=chainWatchEnabled?30*1000:60*60*1000;
 if(apiPollDue('wars',warInterval))tasks.push(refreshFactionWarSchedule(false));
 if(chainWatchEnabled&&apiPollDue('chain',30*1000))tasks.push(refreshChainFromApi());
 await Promise.allSettled(tasks);checkWarReminders();checkLootAlarms();await checkTravelArrival();
 const el=$('alarmMonitorStatus');if(el)el.textContent='Monitoring active · bars/cooldowns/cash 30s · races 30m · faction wars '+(chainWatchEnabled?'30s':'1h')+' · duration '+Math.round((Date.now()-started)/1000)+' s.';
 await recordTccLog('success','Foreground check completed',{durationMs:Date.now()-started});
 }catch(e){await recordTccLog('error','Foreground check error',{message:e.message});const el=$('alarmMonitorStatus');if(el)el.textContent='Monitoring error: '+e.message}finally{alarmMonitorInFlight=false}}
function startAlarmMonitor(){if(alarmMonitorTimer)clearInterval(alarmMonitorTimer);const el=$('alarmMonitorStatus');if(alarmMonitorPrefs.enabled===false){if(el)el.textContent='Automatic monitoring is off.';return}if(!key){if(el)el.textContent='Connect the Torn API to start monitoring.';return}alarmMonitorEffectiveInterval=30;alarmMonitorTick();alarmMonitorTimer=setInterval(alarmMonitorTick,30000);if(el)el.textContent='Monitoring active · endpoint-specific schedules.';}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&alarmMonitorPrefs.enabled!==false)startAlarmMonitor()});

let warCheckTimer=null,warSyncTimer=null;
function warSchedule(){return readJSON('tcc_war_schedule',null)}
function factionRankedWar(data){return data?.wars?.ranked??data?.faction?.wars?.ranked??data?.ranked??null}
function renderWarSchedule(){const s=warSchedule(),el=$('warScheduleStatus');if(!el)return;if(s?.start){const dt=new Date(s.start);el.textContent='Synced with faction · War #'+(s.warId||'—')+' · Starts: '+dt.toLocaleString('en-GB')+' · Alerts: 48h, 6h, 1h and start.'}else el.textContent='Your faction has no ranked war scheduled right now.'}
async function refreshFactionWarSchedule(showToast=false){
 localStorage.setItem('tcc_api_poll_wars',String(Date.now()));
 if(!key){const el=$('warScheduleStatus');if(el)el.textContent='Connect your API key to check faction data.';return}
 const d=await safe('/faction/wars');
 if(d._error){const el=$('warScheduleStatus');if(el)el.textContent='Could not check faction war: '+d._error;return}
 const war=factionRankedWar(d);
 if(!war||!Number(war.start)){localStorage.removeItem('tcc_war_schedule');syncBackgroundConfig();renderWarSchedule();if(showToast)toast('Your faction has no ranked war scheduled.');return}
 const start=new Date(Number(war.start)*1000).toISOString(),old=warSchedule();
 const changed=old?.warId!==war.war_id||old?.start!==start;
 if(changed){localStorage.setItem('tcc_war_schedule',JSON.stringify({start,warId:war.war_id,source:'faction',updated:new Date().toISOString()}));localStorage.removeItem('tcc_war_fired');syncBackgroundConfig()}
 renderWarSchedule();checkWarReminders();
 if(showToast)toast(changed?'War clock synced with faction.':'Faction clock was already up to date.')
}
function checkWarReminders(){const s=warSchedule();if(!s?.start)return;const start=new Date(s.start).getTime(),now=Date.now(),left=start-now;if(left<0){renderWarSchedule();return}const fired=readJSON('tcc_war_fired',{});const alerts=[['war_48h',48*3600000,'War starts in 48 hours','Time to start stacking energy.'],['war_6h',6*3600000,'War starts in 6 hours','Final energy stack preparation.'],['war_1h',3600000,'War starts in 1 hour','The war is about to start. Get ready!'],['war_start',0,'The war has started!','Time to take action.']];for(const [id,ms,title,body] of alerts){if(left<=ms&&!fired[id]&&left>=-5*60000){sendTccNotice(id,title,body);fired[id]=true;localStorage.setItem('tcc_war_fired',JSON.stringify(fired))}}}
function startWarReminderChecks(){renderWarSchedule();if(warCheckTimer)clearInterval(warCheckTimer);if(warSyncTimer)clearInterval(warSyncTimer);checkWarReminders();warCheckTimer=setInterval(checkWarReminders,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkWarReminders()})}


let externalApis=readJSON('tcc_external_apis',{tsUrl:'',tsKey:'',ffKey:'',customApiName:'',customApiUrl:''});
const $=id=>document.getElementById(id);
let toastTimer;
function toast(s){$('toast').textContent=s;$('toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').style.display='none',3000)}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function money(n){const v=Number(n);return n==null||!Number.isFinite(v)?'—':'$'+v.toLocaleString('en-US')}
function first(o,paths){for(const p of paths){let v=o;for(const k of p.split('.'))v=v?.[k];if(v!==undefined&&v!==null)return v}return null}
const FIELD_META={
 destination:['📍','Destination'],method:['✈️','Meio de transporte'],departed_at:['🛫','Departure'],arrival_at:['🛬','Estimated Arrival'],time_left:['⏳','Time Remaining'],
 drug:['💊','Drug cooldown'],medical:['🩹','Medical cooldown'],booster:['⚡','Booster cooldown'],
 energy:['⚡','Energy'],nerve:['🧠','Nerve'],happy:['😊','Happy'],life:['❤️','Life'],
 current:['📊','Current'],maximum:['🎯','Maximum'],level:['🏅','Level'],rank:['🎖️','Rank'],
 money:['💵','Cash'],status:['📡','Status'],name:['👤','Name'],id:['🆔','ID'],quantity:['📦','Quantity'],price:['💰','Price'],stock:['📦','Stock']
};
function humanLabel(k){return FIELD_META[k]?.[1]||String(k).replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase())}
function fieldIcon(k){return FIELD_META[k]?.[0]||'📌'}
function duration(v){let n=Math.max(0,Number(v)||0);if(n===0)return 'Available';const d=Math.floor(n/86400);n%=86400;const h=Math.floor(n/3600);n%=3600;const m=Math.floor(n/60),sec=n%60;return [d?d+'d':'',h?h+'h':'',m?m+'m':'',(!d&&!h&&!m)?sec+'s':''].filter(Boolean).join(' ')}
function dateValue(v){const d=new Date(Number(v)*1000);return Number.isFinite(d.getTime())?d.toLocaleString('en-GB',{dateStyle:'short',timeStyle:'short'}):'—'}
function displayField(k,v){
 if(v===null||v===undefined||v==='')return '—';
 if(k==='time_left'||['drug','medical','booster'].includes(k))return duration(v);
 if(k.endsWith('_at')&&Number(v)>1000000000)return dateValue(v);
 if(k==='money'||k==='price'||k==='cost'||k==='cash')return money(v);
 if(typeof v==='boolean')return v?'Yes':'No';
 if(typeof v==='object')return Array.isArray(v)?v.length+' entries':'Detalhes';
 return String(v);
}
function renderTiles(o,exclude=[]){
 return Object.entries(o).filter(([k,v])=>!exclude.includes(k)&&(['string','number','boolean'].includes(typeof v)||v===null)).map(([k,v])=>`<div class="data-tile"><div class="data-icon">${fieldIcon(k)}</div><div class="data-label">${esc(humanLabel(k))}</div><div class="data-value">${esc(displayField(k,v))}</div></div>`).join('');
}
function renderObject(o){
 if(!o||typeof o!=='object')return `<div class="data-tile"><div class="data-value">${esc(o)}</div></div>`;
 const obj=Array.isArray(o)?{entries:o.length}:o;
 const tiles=renderTiles(obj);
 const nested=Object.entries(obj).filter(([k,v])=>v&&typeof v==='object').map(([k,v])=>{
  if(Array.isArray(v))return `<div class="data-group"><div class="data-group-title">${fieldIcon(k)} ${esc(humanLabel(k))} <span class="pill">${v.length}</span></div>${v.length?v.slice(0,20).map((x,i)=>`<div class="data-row"><span>#${i+1}</span><strong>${esc(typeof x==='object'?x.name||x.item_name||JSON.stringify(x):x)}</strong></div>`).join(''):'<div class="muted">No entries</div>'}</div>`;
  return `<div class="data-group"><div class="data-group-title">${fieldIcon(k)} ${esc(humanLabel(k))}</div>${renderObject(v)}</div>`;
 }).join('');
 return `<div class="data-panel">${tiles||''}</div>${nested}<details class="data-debug"><summary>View Technical Response (JSON)</summary><pre>${esc(JSON.stringify(o,null,2))}</pre></details>`;
}
function travelTransportIcon(method){const m=String(method||'').toLowerCase();if(/private|car|limousine|vehicle/.test(m))return '🚘';if(/air|plane|flight|business|standard/.test(m))return '✈️';if(/boat|ship|sea/.test(m))return '🚢';return '✈️'}
let travelCountdownTimer=null,travelRefreshInFlight=false;
function travelArrivalTimestamp(o){const t=o?.travel||o||{};const a=Number(t.arrival_at);if(Number.isFinite(a)&&a>1000000000)return a;const left=Number(t.time_left);return Number.isFinite(left)&&left>0?(Number(cache.travelFetchedAt||Date.now())/1000+left):null}
function travelSecondsRemaining(){const arrival=travelArrivalTimestamp(cache.travel);return arrival==null?null:Math.max(0,Math.floor(arrival-Date.now()/1000))}
function setTravelSnapshot(d){cache.travel=d;cache.travelFetchedAt=Date.now();const t=d?.travel||d||{};if(t.arrival_at)cache.travelArrivalKey=String(t.arrival_at);else if(t.departed_at)cache.travelArrivalKey=String(t.departed_at)+'_'+String(t.destination||'');renderTravelClock();}
function renderTravelClock(){const el=$('travelCountdownValue');if(!el)return;const left=travelSecondsRemaining();el.textContent=left==null?'—':left<=0?'Arrived':duration(left);const state=$('travelCountdownState');if(state){state.textContent=left==null?'Status unavailable':left<=0?'Arrived':'In progress';state.className='pill '+(left==null?'':left<=0?'ok':'warn')}}
function startTravelCountdown(){if(travelCountdownTimer)clearInterval(travelCountdownTimer);travelCountdownTimer=setInterval(()=>{renderTravelClock();checkTravelArrival()},1000)}
async function checkTravelArrival(){if(!key||!cache.travel||travelRefreshInFlight)return;const arrival=travelArrivalTimestamp(cache.travel),now=Date.now()/1000;if(arrival==null||arrival<=now)return;const left=arrival-now;const lead=[5,60].includes(Number(alarmMonitorPrefs.travelAlertLeadSeconds))?Number(alarmMonitorPrefs.travelAlertLeadSeconds):60;if(left>lead)return;const t=cache.travel?.travel||cache.travel||{},tripKey=String(t.arrival_at||t.departed_at||'')+'_'+String(t.destination||'');if(!tripKey)return;const sent=readJSON('tcc_travel_alerts_sent',{});if(sent[tripKey])return;sent[tripKey]=Date.now();localStorage.setItem('tcc_travel_alerts_sent',JSON.stringify(sent));const label=lead===5?'5 seconds':'1 minute';sendTccNotice('travel_arrival_soon','✈️ Arrival approaching',String(t.destination||'Your destination')+' — '+label+' remaining.');travelRefreshInFlight=true;try{const d=await safe('/user/travel',{}, {force:true});if(!d._error){setTravelSnapshot(d);const box=$('travelData');if(box)box.innerHTML=renderTravel(d)}}finally{travelRefreshInFlight=false}}
function renderTravel(o){
 const t=o?.travel||o||{};if(t._error)return `<div class="bad">${esc(t._error)}</div>`;
 const left=travelSecondsRemaining(),arrived=left!=null&&left<=0;
 const from=t.departed_at?dateValue(t.departed_at):'—',to=t.arrival_at?dateValue(t.arrival_at):'—';
 return `<div class="data-group"><div class="row" style="justify-content:space-between"><div class="data-group-title">✈️ Viagem</div><span class="pill ${arrived?'ok':'warn'}">${arrived?'Chegado':'Em viagem'}</span></div>
 <div class="data-panel"><div class="data-tile"><div class="data-icon">📍</div><div class="data-label">Destination</div><div class="data-value">${esc(t.destination||'—')}</div></div>
 <div class="data-tile"><div class="data-icon" style="font-size:30px">${travelTransportIcon(t.method)}</div><div class="data-label">Transporte</div><div class="data-value">${esc(t.method||'—')}</div></div>
 <div class="data-tile"><div class="data-icon">⏳</div><div class="data-label">Time Remaining</div><div class="data-value" id="travelCountdownValue">${left==null?'—':arrived?'Arrived':duration(left)}</div><div class="data-hint"><span id="travelCountdownState" class="pill ${arrived?'ok':'warn'}">${left==null?'Status unavailable':arrived?'Arrived':'In progress'}</span></div></div></div>
 <div class="data-row"><span>Departure</span><strong>${esc(from)}</strong></div><div class="data-row"><span>Estimated Arrival</span><strong>${esc(to)}</strong></div></div>
 <details class="data-debug"><summary>View Technical Response (JSON)</summary><pre>${esc(JSON.stringify(o,null,2))}</pre></details>`;
}
// Resource countdowns are calculated from the Torn bars/cooldowns payload.
let resourceTimerInterval=null,resourceTimerBase=[];
function asSeconds(v){if(v==null)return null;const n=Number(v);return Number.isFinite(n)?n:null}
function barFullSeconds(bar){if(!bar||typeof bar!=='object')return null;const cur=asSeconds(bar.current),max=asSeconds(bar.maximum);if(cur==null||max==null)return null;if(cur>=max)return 0;const inc=asSeconds(bar.increment)||1,interval=asSeconds(bar.interval);if(interval==null||interval<=0)return asSeconds(bar.fulltime);let tick=asSeconds(bar.ticktime);if(tick==null)tick=interval;return Math.max(0,tick+Math.max(0,Math.ceil((max-cur)/inc)-1)*interval)}
function formatClock(sec){if(sec==null)return '—';sec=Math.max(0,Math.floor(sec));const d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60),s=sec%60;return (d?d+'d ':'')+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')}
function buildResourceTimers(){const bars=cache.bars?.bars||cache.bars||{},cd=cache.cooldowns?.cooldowns||cache.cooldowns||{};const specs=[['energy','⚡ Energy','full'],['nerve','🧠 Nerve','full'],['happy','😊 Happy','full'],['life','❤️ Life','level'],['drug','💊 Drug cooldown','zero'],['medical','🩹 Medical cooldown','zero'],['booster','🥤 Booster cooldown','zero']];resourceTimerBase=specs.map(([k,label,mode])=>{if(mode==='full'||mode==='level'){const b=bars[k];return {key:k,label,mode,current:asSeconds(b?.current),maximum:asSeconds(b?.maximum),remaining:mode==='full'?barFullSeconds(b):null,captured:Date.now()}}const v=asSeconds(cd[k]);return {key:k,label,mode,remaining:v==null?null:Math.max(0,v),captured:Date.now()}});renderResourceTimers()}
function renderResourceTimers(){const root=$('resourceTimers');if(!root)return;root.innerHTML=resourceTimerBase.map(x=>{const elapsed=(Date.now()-x.captured)/1000,left=x.remaining==null?null:Math.max(0,x.remaining-elapsed),done=left===0;const progress=x.mode==='full'&&x.current!=null&&x.maximum?`${x.current} / ${x.maximum}`:'';const state=x.mode==='level'?(x.current==null||x.maximum==null?'No data':`${x.current} / ${x.maximum}`):left==null?'No data':done?(x.mode==='full'?'Full':'Available'):formatClock(left);const hint=x.mode==='level'?'Alert when the value drops below maximum':progress||(x.mode==='full'?'Until full':'Until zero');return `<div class="data-tile"><div class="data-label">${x.label}</div><div class="data-value" data-resource-timer="${x.key}">${state}</div><div class="data-hint">${hint}</div></div>`}).join('')||'<div class="empty">No data de temporizadores.</div>'}
function startResourceTimerTicker(){if(resourceTimerInterval)clearInterval(resourceTimerInterval);resourceTimerInterval=setInterval(renderResourceTimers,1000)}
function renderCooldowns(o){
 const c=o?.cooldowns||o||{};const keys=[['drug','💊','Drugs'],['medical','🩹','Medical'],['booster','⚡','Booster']];
 return `<div class="data-panel">${keys.map(([k,icon,label])=>{const v=Number(c[k]??0),ready=v<=0;return `<div class="data-tile"><div class="row" style="justify-content:space-between"><div class="data-icon">${icon}</div><span class="pill ${ready?'ok':'warn'}">${ready?'Ready':'Cooldown'}</span></div><div class="data-label">${label}</div><div class="data-value">${duration(v)}</div><div class="data-hint">${ready?'Available to use':'Time until available'}</div></div>`}).join('')}</div>
 <details class="data-debug"><summary>View Technical Response (JSON)</summary><pre>${esc(JSON.stringify(o,null,2))}</pre></details>`;
}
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
async function safe(path,params,options={}){try{return await api(path,params,options)}catch(e){return {_error:e.message}}}
function setConnection(label,cls){$('connection').textContent=label;$('connection').className='pill '+(cls||'')}
function showTab(id){document.querySelectorAll('.section').forEach(x=>x.classList.toggle('active',x.id===id));document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x.dataset.tab===id));if(id==='city'&&!cache.city)loadCity();if(id==='market'&&!cache.bazaar)loadMarket();if(id==='stocks'&&!cache.stocks)loadStocks();if(id==='inventory'&&!cache.inventoryRaw)loadInventory();if(id==='chain'&&(!cache.faction||!cache.chain))loadFaction();if(id==='travel'){if(!cache.travel)loadTravel();if(!cache.travelStocks)loadTravelStocks();}if(id==='targets')renderTargets();if(id==='loot'&&!lootRowsCache.length)loadLoot();if(id==='racing'&&!racingData.stats)loadRacing();if(id==='calendar'&&!tornCalendarEvents.length)loadTornEvents()}
function toggleKeyVisibility(){const el=$('apiKey'),btn=$('toggleKeyBtn');if(el.type==='text'){el.type='password';btn.textContent='Mostrar'}else{el.type='text';btn.textContent='Hide'}}
function saveKey(){const v=$('apiKey').value.trim();if(!/^[A-Za-z0-9]{16}$/.test(v)){toast('The API key must contain exactly 16 alphanumeric characters.');return}keyRejected=false;key=v;localStorage.setItem('tcc_api_key',v);syncBackgroundConfig();connect()}
function forgetKey(){key='';clearTornResponseCache();localStorage.removeItem('tcc_api_key');syncBackgroundConfig();$('apiKey').value='';setConnection('Disconnected','');$('welcome').textContent='Connect your API key to get started.';toast('API key removed from this device.')}
async function connect(){if(!/^[A-Za-z0-9]{16}$/.test(key)){key='';localStorage.removeItem('tcc_api_key');clearTornResponseCache();setConnection('Missing key','bad');toast('Enter a valid 16-character API key.');return}keyRejected=false;clearTornResponseCache();setConnection('Connecting…','warn');try{await syncBackgroundConfig();setConnection('Connected','ok');toast('Connected to Torn.');await refreshAll(false)}catch(e){setConnection(keyRejected?'Invalid key':'Error','bad');toast('Could not connect: '+e.message+(keyRejected?' A chave guardada foi apagada; confirma-a e tenta novamente.':''))}}
async function refreshAll(force=true){if(!key){showTab('technical');toast('Set up your API key first.');return}const opts=force?{force:true}:{};const [p,b,c,t]=await Promise.all([safe('/user/basic',{},opts),safe('/user/bars',{},opts),safe('/user/cooldowns',{},opts),safe('/user/travel',{},opts)]);
 if(!p._error){cache.profile=p.profile||p;$('welcome').textContent=(cache.profile.name||'Player')+' · ID '+(cache.profile.id||'');$('level').textContent=cache.profile.level??'—';$('rank').textContent=cache.profile.rank||'Profile'}
 if(!b._error){cache.bars=b.bars||b;const en=first(b,['bars.energy','energy']),ne=first(b,['bars.nerve','nerve']);$('energy').textContent=en?`${en.current??'?'} / ${en.maximum??'?'}`:'—';$('nerve').textContent=ne?`${ne.current??'?'} / ${ne.maximum??'?'}`:'—'}
 if(!c._error){cache.cooldowns=c;$('status').innerHTML=renderCooldowns(c)}else $('status').innerHTML='<span class="bad">'+esc(c._error)+'</span>';if(!b._error)buildResourceTimers();else $('status').innerHTML='<span class="bad">'+esc(c._error)+'</span>';
 if(!t._error){setTravelSnapshot(t);const travelBox=$('travelData');if(travelBox)travelBox.innerHTML=renderTravel(t)}
 evaluateResourceAlerts();startAlarmMonitor();
 const errors=[p,b,c,t].filter(x=>x._error).map(x=>x._error);$('alerts').innerHTML=errors.length?errors.map(x=>'<div class="item bad">'+esc(x)+'</div>').join(''):'<div class="item"><strong>Connection Active</strong><small>Main data updated. Other modules load when you open them.</small></div>';updateModuleStatus();}
async function loadCity(){if(!key){$('cityData').innerHTML='<div class="empty">Set up your API key first.</div>';return}$('cityData').innerHTML='<div class="empty">Loading stock…</div>';const d=await safe('/torn/cityshops');if(d._error){$('cityData').innerHTML='<div class="bad">'+esc(d._error)+'</div>';return}cache.city=d;renderCity();toast('City shops updated.');}
function getCityShops(){
 const raw=cache.city?.cityshops||cache.city?.data?.cityshops;
 if(!raw||typeof raw!=='object')return [];
 const source=Array.isArray(raw)?raw:Object.entries(raw).map(([id,shop])=>({id,...(shop||{})}));
 return source.filter(sh=>sh&&sh.id!=null).map(sh=>{
  const inv=sh.items??sh.inventory??[];
  const items=Array.isArray(inv)?inv:Object.entries(inv||{}).map(([id,it])=>({id,...(it||{})}));
  return {id:String(sh.id),name:sh.name||('Shop '+sh.id),items:items.map(it=>({...it,id:it.id??it.item_id??null,stock:it.stock??it.in_stock??null}))};
 });
}
function getSelectedCityShops(shops){const saved=localStorage.getItem('tcc_city_shops_selected');if(saved===null)return shops.map(x=>x.id);try{return JSON.parse(saved).filter(id=>shops.some(x=>x.id===id))}catch{return shops.map(x=>x.id)}}
function setCityShops(all){const shops=getCityShops();localStorage.setItem('tcc_city_shops_selected',JSON.stringify(all?shops.map(x=>x.id):[]));renderCity();}
function toggleCityShop(id,checked){const ids=getSelectedCityShops(getCityShops()).filter(x=>x!==id);if(checked)ids.push(id);localStorage.setItem('tcc_city_shops_selected',JSON.stringify(ids));renderCity();}
function cityShopIcon(name,index=0){const n=String(name||'').toLowerCase();const rules=[[/big al|gun|weapon|armour|armor/,'🔫'],[/bits|byte|computer|electronic|tech/,'💻'],[/clothing|apparel|fashion/,'👕'],[/drug|pharmacy|medical/,'💊'],[/jewel/,'💎'],[/grocery|market|supermarket/,'🛒'],[/car|motor|vehicle/,'🚗'],[/flower/,'🌷'],[/toy|gift/,'🧸'],[/sweet|candy/,'🍬'],[/sports|fitness/,'🏀'],[/hair|salon/,'💇'],[/pawn/,'⚖️'],[/restaurant|cafe|food|diner/,'🍔'],[/book|education/,'📚'],[/music|record/,'🎸'],[/paint|art/,'🎨'],[/travel|airline/,'✈️']];const match=rules.find(([re])=>re.test(n));if(match)return match[1];const fallback=['🏬','🧰','🪴','🛠️','🎯','🧢','🧩','🛍️','🪙','🧵','🧪','🧯'];return fallback[Math.abs([...n].reduce((a,c)=>a+c.charCodeAt(0),0)+index)%fallback.length];}
function renderCity(){if(!cache.city)return;const q=($('cityFilter')?.value||'').trim().toLowerCase();const shops=getCityShops();const selected=getSelectedCityShops(shops);$('cityShopChecks').innerHTML=shops.length?shops.map((sh,index)=>`<button type="button" class="city-shop-chip ${selected.includes(sh.id)?'active':''}" aria-pressed="${selected.includes(sh.id)}" onclick="toggleCityShop('${esc(sh.id)}',${!selected.includes(sh.id)})"><span class="shop-icon">${cityShopIcon(sh.name,index)}</span><span class="shop-name">${esc(sh.name)}</span></button>`).join(''):'<div class="empty">The response does not contain a recognized shop list.</div>';const rows=[];shops.filter(sh=>selected.includes(sh.id)).forEach(sh=>sh.items.forEach(it=>{if(!it||it.id==null)return;const rawStock=it.stock?.current??it.stock?.maximum??it.stock??it.amount??it.quantity??it.in_stock??0;const stock=Number(rawStock);if(!Number.isFinite(stock)||stock<=0)return;const row={id:it.id,name:it.name||('Item #'+it.id),type:it.type||'',stock,price:it.price??null,shop:sh.name};if((row.name+' '+row.type+' '+row.shop+' '+it.id).toLowerCase().includes(q))rows.push(row)}));rows.sort((a,b)=>a.name.localeCompare(b.name));$('cityData').innerHTML=rows.length?rows.map(x=>`<div class="item city-stock-item"><div class="row" style="justify-content:space-between;align-items:center;gap:10px"><strong>${esc(x.name)}</strong><span class="city-stock-qty">× ${x.stock.toLocaleString('en-GB')}</span></div><small>${esc(x.shop)} · ${x.price==null?'Price unavailable':money(x.price)}${x.type?' · '+esc(x.type):''} · ID ${esc(x.id)}</small></div>`).join(''):shops.length?'<div class="empty">'+(selected.length?'No products with available stock in this selection.':'Select a shop above to view its products.')+'</div>':'<div class="empty">Could not interpret the shops returned by the API.</div>';}


async function fetchOwnBazaarV1(){
 const url=new URL('https://api.torn.com/user/');url.searchParams.set('selections','bazaar');url.searchParams.set('key',key);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const r=await fetch(url.toString(),{headers:{Accept:'application/json','Authorization':'ApiKey '+key},cache:'no-store',signal:controller.signal});const j=await r.json();if(j?.error)throw Error('API v1 '+(j.error.code??'')+': '+(j.error.error||'Error'));if(!r.ok)throw Error('HTTP '+r.status);return j}catch(e){return {_error:e.name==='AbortError'?'The alternative Bazaar request timed out.':e.message||'The alternative request failed.'}}finally{clearTimeout(timer)}
}
async function loadOwnBazaarData(){
 const v2=await safe('/user/bazaar',{cat:'All',limit:100,offset:0});
 let chosen=v2,rows=flattenRows(getDataRoot(v2));
 if(v2._error||!rows.length){
  const v1=await fetchOwnBazaarV1(),legacyRows=flattenRows(getDataRoot(v1));
  if(!v1._error&&legacyRows.length){chosen=v1;chosen._source='API v1 fallback'}
  else{chosen={...v2,_fallbackError:v1._error||'Neither API v2 nor API v1 returned recognizable listings.'}}
 }
 return chosen;
}
async function loadStocks(){
 if(!key){$('stocksData').innerHTML='<div class="empty">Set up your API key first.</div>';return}
 $('stocksData').innerHTML='<div class="empty">Loading market, portfolio and 1-year history…</div>';
 $('stocksForecastStatus').textContent='Collecting 1-year history for each stock…';
 const [market,owned]=await Promise.all([safe('/torn/stocks'),safe('/user/stocks')]);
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
   const d=await safe('/torn/'+encodeURIComponent(st.id)+'/stocks',{cat:'year'});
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

async function loadMarket(){
 if(!key){$('bazaar').textContent='Set up your API key first.';return}
 $('bazaar').innerHTML='<div class="empty">Loading your listings…</div>';
 const [b,catalog]=await Promise.all([loadOwnBazaarData(),cache.itemCatalog?Promise.resolve(cache.itemCatalog):safe('/torn/items')]);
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
async function fetchWeav3rMarket(id){
 const cacheKey=String(id),cached=cache.publicBazaar?.[cacheKey];
 if(cached&&Date.now()-cached.fetchedAt<60000)return cached.data;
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
async function resolveItemId(input){
 if(!cache.itemCatalog){const catalog=await safe('/torn/items');if(!catalog._error){cache.itemCatalog=catalog;cache.itemNames=buildItemNames(catalog)}}
 const names=cache.itemNames||buildItemNames(cache.itemCatalog||{});cache.itemNames=names;
 let id=/^\d+$/.test(input)?Number(input):Number(Object.keys(names).find(k=>names[k].toLowerCase()===input.toLowerCase())||0);
 if(!id){const found=Object.entries(names).filter(([k,v])=>v.toLowerCase().includes(input.toLowerCase())).slice(0,8);if(found.length===1)id=Number(found[0][0]);else if(found.length>1){$('publicBazaars').innerHTML='<div class="item"><strong>Multiple items found:</strong>'+found.map(([k,v])=>`<div class="row" style="justify-content:space-between;padding:6px 0"><span>${esc(v)} <small>ID ${k}</small></span><button onclick="choosePublicBazaarItem('${k}')">Ver bazares</button></div>`).join('')+'</div>';return 0}}
 return id;
}
async function loadPublicBazaars(){
 const input=$('publicBazaarItem').value.trim();if(!input){toast('Enter an item name or ID.');return}
 $('publicBazaars').innerHTML='<div class="empty">A procurar listings no TornW3B…</div>';
 const id=await resolveItemId(input);if(!id)return;
 await loadWeav3rItem(id);
}
async function compareOwnItem(id){$('publicBazaarItem').value=cache.itemNames?.[id]||String(id);await loadWeav3rItem(id)}
function choosePublicBazaarItem(id){$('publicBazaarItem').value=String(id);loadPublicBazaars()}
async function loadWeav3rItem(id){
 $('publicBazaars').innerHTML='<div class="empty">Querying TornW3B…</div>';
 try{const data=await fetchWeav3rMarket(id);cache.publicBazaarItemId=id;$('publicBazaars').innerHTML=renderPublicBazaars(data,id)}
 catch(e){$('publicBazaars').innerHTML=`<div class="bad">${esc(e.message)}</div><div class="toolbar"><a class="btnlink" href="https://weav3r.dev/" target="_blank" rel="noopener noreferrer">Open TornW3B ↗</a></div>`}
}
function renderPublicBazaars(data,id){
 const all=data.listings||[],rows=all.filter(x=>!x.sponsored).map(x=>({price:Number(x.price),qty:Number(x.quantity)||0,seller:x.player_name||'Player',uid:x.player_id,updated:x.last_checked})).filter(x=>Number.isFinite(x.price)&&x.price>=0).sort((a,b)=>a.price-b.price);
 const totalUnits=rows.reduce((n,r)=>n+r.qty,0),prices=rows.map(r=>r.price),itemLabel=data.item_name||cache.itemNames?.[id]||'Item #'+id;
 if(!rows.length)return `<div class="empty">TornW3B has no listings available for ${esc(itemLabel)} neste momento.</div><div class="tiny">Resposta recebida: ${all.length} listings, incluindo eventuais listings patrocinados.</div>`;
 const own=ownBazaarRows().filter(x=>itemId(x)===Number(id)),ownPrice=own.map(itemPrice).filter(x=>x!==null),floor=Math.min(...prices),ownFloor=ownPrice.length?Math.min(...ownPrice):null,delta=ownFloor===null?null:ownFloor-floor;
 return `<div class="data-panel"><div class="data-tile"><div class="data-label">Aggregated Listings</div><div class="data-value">${rows.length}</div></div><div class="data-tile"><div class="data-label">Available Units</div><div class="data-value">${totalUnits.toLocaleString('en-GB')}</div></div><div class="data-tile"><div class="data-label">Lowest Price</div><div class="data-value">${money(floor)}</div></div>${ownFloor!==null?`<div class="data-tile"><div class="data-label">Your Price lowest</div><div class="data-value">${money(ownFloor)}</div><div class="data-hint">${delta===0?'Matches Lowest Price':delta>0?'Above lowest by '+money(delta):'Below lowest by '+money(-delta)}</div></div>`:''}</div><div class="tiny">${esc(itemLabel)} · Item ID ${id} · Source: TornW3B · prices may be delayed by a few minutes.</div><div class="inv-list">${rows.map((r,i)=>`<div class="inv-row"><div class="inv-main"><div class="inv-name">${i===0?'🥇 ':''}${esc(r.seller)}</div><div class="inv-id">${r.qty.toLocaleString('en-GB')} unidade(s)${r.updated?' · Updated '+(Number.isFinite(Number(r.updated))?dateValue(r.updated):new Date(r.updated).toLocaleString('en-GB')):''}</div></div><div class="inv-count"><strong>${money(r.price)}</strong><span class="inv-count-label">Price/unit</span></div><a class="btnlink" href="https://www.torn.com/bazaar.php?userId=${encodeURIComponent(r.uid)}" target="_blank" rel="noopener noreferrer">Open ↗</a></div>`).join('')}</div>`;
}
const INVENTORY_CATEGORIES=['Primary','Secondary','Melee','Temporary','Defensive','Medical','Drugs','Candy','Alcohol','Boosters'];
async function fetchAllInventory(freshTimestamp){
 // Torn v2 uses its own singular category names. The category displayed
 // in the interface is normalized separately so that 'Drugs'/'Boosters' are not sent.
 const categories=[['Primary','Primary'],['Secondary','Secondary'],['Melee','Melee'],['Temporary','Temporary'],['Defensive','Defensive'],['Medical','Medical'],['Drug','Drugs'],['Candy','Candy'],['Alcohol','Alcohol'],['Energy Drink','Boosters'],['Booster','Boosters']];
 const rows=[],errors=[];
 for(const [apiCat,uiCat] of categories){let offset=0,guard=0;while(guard++<20){const d=await safe('/user/inventory',{cat:apiCat,limit:100,offset,timestamp:freshTimestamp});if(d._error){errors.push(apiCat+': '+d._error);break;}const page=flattenRows(getDataRoot(d));page.forEach(x=>{x._category=uiCat;x._apiCategory=apiCat});rows.push(...page);if(page.length<100)break;offset+=100;}}
 const unique=new Map();rows.forEach(x=>{const k=(x.uid!=null?'uid:'+x.uid:'cat:'+x._category+':'+itemId(x)+':'+JSON.stringify(x));if(!unique.has(k))unique.set(k,x)});
 return {rows:[...unique.values()],errors};
}

function inferInventoryCategory(x,id){
 const known=cache.itemCategories?.[id];if(known)return known;
 const n=String(itemName(x,id)).toLowerCase();
 if(n.startsWith('can of ')||n.includes('energy drink'))return 'Boosters';
 if(n.startsWith('bottle of ')||n.includes('beer')||n.includes('wine')||n.includes('tequila'))return 'Alcohol';
 if(/xanax|ecstasy|cannabis|marijuana|heroin|opium|lsd|shrooms|ketamine|speed|pcp|vicodin|cocaine|methamphetamine/.test(n))return 'Drugs';
 if(/first aid|morphine|blood bag|medical|neumune|ipecac/.test(n))return 'Medical';
 if(/candy|chocolate|sweet/.test(n))return 'Candy';
 return x?._category||'Other';
}
async function loadInventory(){
 if(!key){$('inventoryData').innerHTML='<div class="empty">Set up your API key first.</div>';return}
 $('inventoryData').innerHTML='<div class="empty">Loading full inventory…</div>';
 const freshTimestamp=Math.floor(Date.now()/1000);
 const [inventory,b,catalog]=await Promise.all([fetchAllInventory(freshTimestamp),loadOwnBazaarData(),cache.itemCatalog?Promise.resolve(cache.itemCatalog):safe('/torn/items')]);
 if(!catalog._error){cache.itemCatalog=catalog;cache.itemNames=buildItemNames(catalog)}
 const rows=inventory.rows.map(x=>{const id=itemId(x);return {...x,_category:inferInventoryCategory(x,id)}});
 if(!rows.length&&inventory.errors.length){$('inventoryData').innerHTML='<div class="bad">Could not load inventory: '+esc(inventory.errors.join(' · '))+'</div>';return}
 cache.inventoryRaw={data:rows,errors:inventory.errors,fetchedAt:new Date().toISOString(),cacheBypassTimestamp:freshTimestamp,request:'GET /user/inventory without a category filter (all categories)'};cache.inventory=rows;cache.bazaar=b;
 cache.itemNames=cache.itemNames||{};cache.inventoryErrors=inventory.errors;
 renderInventory();
}
async function loadInventoryMarket(id){
 const keyId=String(id);cache.marketLoading[keyId]=true;delete cache.marketErrors[keyId];renderInventory();
 try{await fetchWeav3rMarket(id);}
 catch(e){cache.marketErrors[keyId]=e.message||'Could not query the market.';}
 finally{delete cache.marketLoading[keyId];renderInventory();}
}
function renderInventory(){
 const q=$('invFilter').value.trim().toLowerCase(),cat=$('invCategory')?.value||'',raw=inventoryRows(),onSale=ownBazaarRows();
 const names=cache.itemNames||buildItemNames(cache.itemCatalog||{});cache.itemNames=names;
 const inventoryById={},bazaarById={},rowNames={};
 raw.forEach(x=>{const id=itemId(x);if(!id)return;inventoryById[id]=(inventoryById[id]||0)+itemQty(x);const n=itemName(x,id);if(!/^Item #/.test(n))rowNames[id]=n});
 onSale.forEach(x=>{const id=itemId(x);if(!id)return;bazaarById[id]=(bazaarById[id]||0)+itemQty(x);const n=itemName(x,id);if(!/^Item #/.test(n))rowNames[id]=n});
 const ids=new Set([...Object.keys(inventoryById),...Object.keys(bazaarById)]);
 const rows=[...ids].map(id=>({id:Number(id),name:rowNames[id]||names[id]||'Item #'+id,held:inventoryById[id]||0,sale:bazaarById[id]||0,total:(inventoryById[id]||0)+(bazaarById[id]||0),category:cache.itemCategories?.[id]||inferInventoryCategory([...raw,...onSale].find(x=>itemId(x)===Number(id)),Number(id))})).filter(x=>(!cat||x.category===cat)&&(!q||(x.name+' '+x.id).toLowerCase().includes(q))).sort((a,b)=>a.name.localeCompare(b.name));
 const inventoryUnits=Object.values(inventoryById).reduce((a,b)=>a+b,0),listedUnits=Object.values(bazaarById).reduce((a,b)=>a+b,0),ownedUnits=inventoryUnits+listedUnits;
 const complete=!!cache.bazaar&&!cache.bazaar._error&&!cache.bazaar._fallbackError&&!(cache.inventoryErrors?.length),summary=`<div class="data-panel"><div class="data-tile"><div class="data-icon">🎒</div><div class="data-label">In Inventory</div><div class="data-value">${inventoryUnits.toLocaleString('en-GB')}</div></div><div class="data-tile"><div class="data-icon">🏷️</div><div class="data-label">Listed in Bazaar</div><div class="data-value">${cache.bazaar?(!cache.bazaar._error&&!cache.bazaar._fallbackError?listedUnits.toLocaleString('en-GB'):'—'):'—'}</div></div><div class="data-tile"><div class="data-icon">📦</div><div class="data-label">Stock total teu</div><div class="data-value">${complete?ownedUnits.toLocaleString('en-GB'):'—'}</div><div class="data-hint">${complete?'Inventory + Bazaar':'Dados incompletos — confirma os avisos'}</div></div></div>`;
 const cards=rows.map(x=>{
 const market=cache.publicBazaar?.[String(x.id)],marketRows=(market?.data?.listings||[]).filter(r=>!r.sponsored).map(r=>({price:Number(r.price),qty:Number(r.quantity)||0})).filter(r=>Number.isFinite(r.price)&&r.price>=0);
 const marketFloor=marketRows.length?Math.min(...marketRows.map(r=>r.price)):null,marketUnits=marketRows.reduce((n,r)=>n+r.qty,0);
 const ownPrices=onSale.filter(r=>itemId(r)===x.id).map(itemPrice).filter(p=>p!==null),ownFloor=ownPrices.length?Math.min(...ownPrices):null;
 const diff=ownFloor!==null&&marketFloor!==null?ownFloor-marketFloor:null,loading=!!cache.marketLoading?.[String(x.id)],marketError=cache.marketErrors?.[String(x.id)];
 const marketInfo=market?.data?marketRows.length?`<div class="tiny" style="margin-top:7px">TornW3B · ${marketRows.length} listings · ${marketUnits.toLocaleString('en-GB')} units · lowest ${money(marketFloor)}${ownFloor!==null?' · your lowest price '+money(ownFloor):''}${diff!==null?' · '+(diff>0?'above '+money(diff):diff<0?'below '+money(-diff):'equal to the lowest'):''} · ${new Date(market.fetchedAt).toLocaleTimeString('en-GB')}</div>`:'<div class="tiny" style="margin-top:7px">TornW3B: no public listings available · '+new Date(market.fetchedAt).toLocaleTimeString('en-GB')+'</div>':marketError?`<div class="tiny bad" style="margin-top:7px">${esc(marketError)}</div>`:'';
 return `<div class="inv-row"><div class="inv-main"><div class="inv-name">${esc(x.name)}</div><div class="inv-id">Item ID ${x.id}</div>${marketInfo}<div style="margin-top:6px"><button class="secondary" onclick="loadInventoryMarket(${x.id})" ${loading?'disabled':''}>${loading?'Checking…':market?.data?'Refresh Market':'Search Market'}</button></div></div><div class="inv-counts"><div class="inv-count"><strong>${x.held.toLocaleString('en-GB')}</strong><span class="inv-count-label">Inventory</span></div><div class="inv-count"><strong>${x.sale.toLocaleString('en-GB')}</strong><span class="inv-count-label">Bazaar</span></div><div class="inv-count total"><strong>${x.total.toLocaleString('en-GB')}</strong><span class="inv-count-label">Total</span></div></div></div>`;
 }).join('');
 const status=`<div class="tiny">Inventory checked at ${cache.inventoryRaw?.fetchedAt?new Date(cache.inventoryRaw.fetchedAt).toLocaleTimeString('en-GB'): '—'} (uncached request) · ${raw.length} inventory rows (global paginated query) · ${onSale.length} your listings recognised in Bazaar · ${ids.size} item types · public prices queried on demand (TornW3B)${cache.inventoryErrors?.length?' · Warnings: '+esc(cache.inventoryErrors.join(' | ')):''}${cache.bazaar?(cache.bazaar._error||cache.bazaar._fallbackError)?' · Bazaar: '+esc(cache.bazaar._error||cache.bazaar._fallbackError):'':''}</div>`;
 $('inventoryData').innerHTML=summary+status+(cards?`<div class="inv-list">${cards}</div>`:'<div class="empty">No items found for this filter.</div>')+`<details class="data-debug"><summary>Diagnostics (API responses)</summary><div class="tiny">If the numbers do not match, open this section and send me the contents so I can adapt to the exact format.</div><pre>INVENTORY\n${esc(JSON.stringify(cache.inventoryRaw,null,2))}\n\nBAZAAR\n${esc(JSON.stringify(cache.bazaar,null,2))}</pre></details>`;
}

let factionChainTimer=null,factionAttackRows=[],factionInfoLoadedAt=0,completedChainsLoadedAt=0,chainAlertTimer=null,chainWatchBusy=false;
let chainWatchEnabled=localStorage.getItem('tcc_chain_watch_enabled')==='1';
let chainWatchIntervals=JSON.parse(localStorage.getItem('tcc_chain_watch_intervals')||'{"30":true,"60":false,"120":false}');
[30,60,120].forEach(v=>{chainWatchIntervals[String(v)]=!!chainWatchIntervals[String(v)]});
function renderChainWatchControls(){
 const master=$('chainWatchMaster');if(master){master.textContent='Chain Watch: '+(chainWatchEnabled?'ON':'OFF');master.classList.toggle('on',chainWatchEnabled);master.setAttribute('aria-pressed',String(chainWatchEnabled))}
 [30,60,120].forEach(v=>{const b=$('chainWatch'+v);if(!b)return;const on=!!chainWatchIntervals[String(v)];b.textContent=v+' seconds: '+(on?'ON':'OFF');b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on))});
 const status=$('chainWatchStatus');if(status){const active=[30,60,120].filter(v=>chainWatchIntervals[String(v)]).map(v=>v+'s');status.textContent=!chainWatchEnabled?'Chain Watch is OFF.':active.length?'API check and alert at '+active.join(', ')+' before the chain expires.':'Chain Watch is ON, but no alert times are enabled.'}
}
function toggleChainWatch(){chainWatchEnabled=!chainWatchEnabled;localStorage.setItem('tcc_chain_watch_enabled',chainWatchEnabled?'1':'0');localStorage.removeItem('tcc_api_poll_chain');localStorage.removeItem('tcc_api_poll_wars');if(chainWatchEnabled)unlockChainAttackAlarmAudio();else acknowledgeChainAttackAlarm();renderChainWatchControls();syncBackgroundConfig();if(chainWatchEnabled&&$('chain')?.classList.contains('active'))loadFaction(true);if(alarmMonitorPrefs.enabled!==false)alarmMonitorTick()}
function toggleChainWatchInterval(seconds){const k=String(seconds);chainWatchIntervals[k]=!chainWatchIntervals[k];localStorage.setItem('tcc_chain_watch_intervals',JSON.stringify(chainWatchIntervals));renderChainWatchControls();if(chainWatchEnabled&&$('chain')?.classList.contains('active'))checkChainWatchThresholds()}
renderChainWatchControls();
let chainAttackAlarmAudio=null,chainAttackAlarmTimer=null,chainAttackAlarmRepeatTimer=null,chainAttackAlarmActive=false,chainAttackAlarmSeconds=0;
function unlockChainAttackAlarmAudio(){
 try{const AudioCtx=window.AudioContext||window.webkitAudioContext;if(!AudioCtx)return; if(!chainAttackAlarmAudio)chainAttackAlarmAudio=new AudioCtx();if(chainAttackAlarmAudio.state==='suspended')chainAttackAlarmAudio.resume()}catch(e){console.warn('Chain alarm audio unavailable',e)}
}
function playChainAttackBeep(){
 try{if(!chainAttackAlarmAudio||chainAttackAlarmAudio.state!=='running')return;const ctx=chainAttackAlarmAudio,osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='sine';osc.frequency.value=880;gain.gain.setValueAtTime(.0001,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.18,ctx.currentTime+.03);gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.38);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.4)}catch(e){console.warn('Chain alarm beep failed',e)}
}
function startChainAttackAlarm(seconds){
 chainAttackAlarmActive=true;chainAttackAlarmSeconds=Math.max(chainAttackAlarmSeconds,seconds);const box=$('chainAttackAlarm'),label=$('chainAttackAlarmText');if(box)box.hidden=false;if(label)label.textContent='Chain expires in '+seconds+' seconds. Attack now to keep it alive!';
 sendTccNotice('chain_end','CHAIN EXPIRING — ATTACK NOW!','The chain is below your alert threshold. Attack now to keep it alive!');
 playChainAttackBeep();if(chainAttackAlarmTimer)clearInterval(chainAttackAlarmTimer);chainAttackAlarmTimer=setInterval(()=>{if(chainAttackAlarmActive)playChainAttackBeep()},1100);
 if(chainAttackAlarmRepeatTimer)clearInterval(chainAttackAlarmRepeatTimer);
 chainAttackAlarmRepeatTimer=setInterval(()=>{if(chainAttackAlarmActive){const remaining=window.tccChainDeadline?Math.max(0,Math.ceil((window.tccChainDeadline-Date.now())/1000)):chainAttackAlarmSeconds;const message='The chain has '+remaining+' seconds remaining. Attack now to keep it alive!';sendTccNotice('chain_end','CHAIN EXPIRING — ATTACK NOW!',message);const label=$('chainAttackAlarmText');if(label)label.textContent=message}},15000);
}
function acknowledgeChainAttackAlarm(){
 chainAttackAlarmActive=false;chainAttackAlarmSeconds=0;if(chainAttackAlarmTimer){clearInterval(chainAttackAlarmTimer);chainAttackAlarmTimer=null}if(chainAttackAlarmRepeatTimer){clearInterval(chainAttackAlarmRepeatTimer);chainAttackAlarmRepeatTimer=null}const box=$('chainAttackAlarm');if(box)box.hidden=true;
}
function checkChainWatchThresholds(){
 if(!chainWatchEnabled||!window.tccChainDeadline||chainWatchBusy)return;
 const remaining=Math.ceil((window.tccChainDeadline-Date.now())/1000),chainId=String(window.tccChainId||'unknown');
 [120,60,30].forEach(seconds=>{
  if(!chainWatchIntervals[String(seconds)]||remaining>seconds||remaining<=0)return;
  const key='tcc_chain_watch_fired_'+chainId+'_'+seconds;
  if(localStorage.getItem(key)==='1')return;
  localStorage.setItem(key,'1');
  startChainAttackAlarm(seconds);
  refreshChainFromApi();
 });
}
async function refreshChainFromApi(){
 if(!chainWatchEnabled||chainWatchBusy||!key)return;chainWatchBusy=true;
 const previousDeadline=window.tccChainDeadline||0,previousChainId=String(window.tccChainId||'');
 try{
  const ch=await safe('/faction/chain');localStorage.setItem('tcc_api_poll_chain',String(Date.now()));
  if(!ch._error){
   const fresh=chainPayload(ch),freshId=String(fresh?.id??''),freshTimeout=Number(fresh?.timeout);
   const expectedRemaining=previousDeadline?Math.max(0,(previousDeadline-Date.now())/1000):0;
   const chainChanged=previousChainId&&freshId&&freshId!==previousChainId;
   const timerIncreased=Number.isFinite(freshTimeout)&&previousDeadline>0&&freshTimeout>expectedRemaining+1;
   cache.chain=ch;renderChainWatch(ch);
   if(chainAttackAlarmActive&&(chainChanged||timerIncreased||!fresh||freshTimeout<=0))acknowledgeChainAttackAlarm();
   $('chainUpdated').textContent='Chain API updated: '+new Date().toLocaleTimeString('en-GB');
  }else $('chainUpdated').textContent='Chain API error: '+ch._error;
 }
 finally{chainWatchBusy=false}
}
function chainPayload(d){return d?.chain??d?.faction?.chain??null}
function chainClock(sec){let n=Math.max(0,Math.floor(Number(sec)||0));const h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=n%60;return (h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')}
function renderChainWatch(d){const x=chainPayload(d);if(!x){$('chainData').innerHTML='<div class="empty">There is no active chain right now.</div>';return}const cur=Number(x.current)||0,max=Number(x.max)||0,timeout=Number(x.timeout)||0,pct=max?Math.min(100,cur/max*100):0;$('chainData').innerHTML='<div class="data-panel"><div class="data-tile"><div class="data-label">Hits</div><div class="data-value">'+cur.toLocaleString('en-GB')+(max?' / '+max.toLocaleString('en-GB'):'')+'</div></div><div class="data-tile"><div class="data-label">Time Remaining</div><div class="data-value" id="chainCountdown">'+chainClock(timeout)+'</div></div><div class="data-tile"><div class="data-label">Multiplicador</div><div class="data-value">'+(x.modifier!=null?Number(x.modifier).toFixed(2)+'x':'—')+'</div></div><div class="data-tile"><div class="data-label">Chain ID</div><div class="data-value">'+esc(x.id??'—')+'</div></div></div><div style="height:12px;background:#26364a;border-radius:99px;overflow:hidden;margin:8px 0"><div style="height:100%;width:'+pct+'%;background:var(--green)"></div></div><div class="tiny">'+pct.toFixed(1)+'% of maximum · '+(x.start?('Starts: '+new Date(x.start*1000).toLocaleString('en-GB')):'')+'</div>';window.tccChainDeadline=Date.now()+timeout*1000;window.tccChainId=x.id??'active';updateChainCountdown();if(!chainAlertTimer)chainAlertTimer=setInterval(()=>{updateChainCountdown();checkChainWatchThresholds()},250)}
function updateChainCountdown(){const el=$('chainCountdown');if(el&&window.tccChainDeadline)el.textContent=chainClock(Math.max(0,Math.ceil((window.tccChainDeadline-Date.now())/1000)))}
function factionRows(data){
 const rows=[],seen=new Set();
 function walk(v,depth=0){if(!v||depth>5)return;if(Array.isArray(v)){for(const x of v)walk(x,depth+1);return}if(typeof v!=='object')return;
  if((Array.isArray(v.factions)&&v.factions.length)||v.aggressor||v.defender){const id=Number(v.id??v.war_id??0),sig=String(id||JSON.stringify(v).slice(0,100));if(!seen.has(sig)){seen.add(sig);rows.push(v)}}
  for(const [k,x] of Object.entries(v))if(['rankedwars','ranked','wars','data','warfare','records'].includes(k))walk(x,depth+1)
 }
 walk(data);return rows;
}
function warFactionList(w){if(Array.isArray(w?.factions))return w.factions;if(w?.aggressor&&w?.defender)return [w.aggressor,w.defender];return []}
function warState(w,now){const start=Number(w?.start??w?.started_at??0),end=Number(w?.end??w?.ended_at??0);if(start>now)return 'scheduled';if(start>0&&(!end||end>now))return 'active';if(end>0&&end<=now)return 'ended';return 'unknown'}
function durationLabel(seconds){seconds=Math.max(0,Math.floor(seconds));const d=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.floor(seconds%3600/60);return d?d+'d '+h+'h '+m+'m':h+'h '+m+'m'}
function factionOnlineCount(data){const members=Array.isArray(data?.members)?data.members:Array.isArray(data?.data?.members)?data.data.members:[];return members.filter(m=>{const a=String(m?.last_action?.status??'').toLowerCase(),b=String(m?.status?.state??m?.status??'').toLowerCase();return ['online','idle'].includes(a)||['online','idle'].includes(b)}).length}
function renderFactionHeader(data){const f=data?.basic??data?.faction??data??{};if(!f?.id&&!f?.name)return '<div class="empty">No faction is associated with this API key.</div>';return '<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap"><div><div class="tiny">YOUR FACTION</div><h2 style="margin:3px 0 0">'+esc(f.name||'Faction')+(f.tag?' <span class="muted">['+esc(f.tag)+']</span>':'')+'</h2></div><span class="pill">ID '+esc(f.id??'—')+'</span></div><div class="data-panel" style="margin-top:12px"><div class="data-tile"><div class="data-label">Members</div><div class="data-value">'+esc(f.members??'—')+'</div></div><div class="data-tile"><div class="data-label">Respect</div><div class="data-value">'+(Number.isFinite(Number(f.respect))?Number(f.respect).toLocaleString('en-US'):'—')+'</div></div><div class="data-tile"><div class="data-label">Rank</div><div class="data-value">'+esc(f.rank?.name??f.rank??'—')+'</div></div></div>'}
async function renderFactionWars(factionId){
 const box=$('factionWars');if(!box)return;
 const [active,history]=await Promise.all([safe('/faction/warfareranked'),safe('/faction/rankedwars',{limit:20})]);
 if(active._error&&history._error){box.innerHTML='<span class="bad">'+esc(active._error)+'</span>';return}
 const rows=[...factionRows(active),...factionRows(history)],unique=new Map();
 rows.forEach(w=>{const id=String(w.id??w.war_id??JSON.stringify(w).slice(0,80));if(!unique.has(id))unique.set(id,w)});
 const now=Math.floor(Date.now()/1000),wars=[...unique.values()].map(w=>({...w,_state:warState(w,now)})).filter(w=>w._state!=='unknown');
 wars.sort((a,b)=>({active:0,scheduled:1,ended:2}[a._state]-({active:0,scheduled:1,ended:2}[b._state]))||Number(b.start||0)-Number(a.start||0));
 if(!wars.length){box.innerHTML='<div class="empty">No ranked wars found for this faction.</div>';return}
 const html=await Promise.all(wars.slice(0,8).map(async w=>{
  const sides=warFactionList(w),mine=sides.find(x=>Number(x.id)===Number(factionId))||sides[0]||{},opponent=sides.find(x=>Number(x.id)!==Number(factionId))||sides[1]||{};
  const start=Number(w.start??w.started_at??0),end=Number(w.end??w.ended_at??0),state=w._state,elapsed=state==='scheduled'?'Starts in '+durationLabel(start-now):state==='ended'?durationLabel(Math.max(0,end-start))+' total':durationLabel(now-start)+' elapsed';
  const scoreA=Number(mine.score??0),scoreB=Number(opponent.score??0),total=scoreA+scoreB,pct=total?Math.max(0,Math.min(100,scoreA/total*100)):50;
  let onlineA='—',onlineB='—';
  if(state==='active'){const [ma,mb]=await Promise.all([safe('/faction/'+encodeURIComponent(mine.id)+'/members'),opponent.id?safe('/faction/'+encodeURIComponent(opponent.id)+'/members'):Promise.resolve({_error:'No opponent'})]);if(!ma._error)onlineA=factionOnlineCount(ma);if(!mb._error)onlineB=factionOnlineCount(mb)}
  const label=state==='active'?'ACTIVE':state==='ended'?'ENDED':'SCHEDULED',cls=state==='active'?'ok':state==='scheduled'?'warn':'';
  return '<div class="data-group" style="margin-top:10px"><div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap"><strong>'+esc(w.template?.name||'Ranked War')+'</strong><span class="pill '+cls+'">'+label+'</span></div><div class="tiny" style="margin:5px 0 10px">'+esc(elapsed)+(w.id?' · War #'+esc(w.id):'')+'</div><div class="grid" style="grid-template-columns:1fr 1fr;gap:10px"><div><div class="tiny">'+esc(mine.name||'Your faction')+'</div><div style="font-size:25px;font-weight:800">'+scoreA.toLocaleString('en-US')+'</div><div class="tiny">'+(state==='active'?esc(onlineA)+' online':'Points')+'</div></div><div style="text-align:right"><div class="tiny">'+esc(opponent.name||'Opponent')+'</div><div style="font-size:25px;font-weight:800">'+scoreB.toLocaleString('en-US')+'</div><div class="tiny">'+(state==='active'?esc(onlineB)+' online':'Points')+'</div></div></div><div style="height:8px;border-radius:20px;overflow:hidden;background:var(--line);display:flex;margin-top:10px"><div style="width:'+pct+'%;background:var(--success,#16a34a)"></div><div style="flex:1;background:var(--muted,#64748b)"></div></div></div>'
 }));
 box.innerHTML=html.join('');
}
async function loadFaction(force=false){if(!key){$('factionData').textContent='Set up your API key first.';$('factionWars').textContent='Set up your API key first.';$('chainData').textContent='Set up your API key first.';return}const now=Date.now(),fetchFaction=!cache.faction||force||now-factionInfoLoadedAt>6*60*60*1000;const f=fetchFaction?await safe('/faction/basic',{},force?{force:true}:{}):cache.faction;if(!f._error){cache.faction=f;if(fetchFaction)factionInfoLoadedAt=now}$('factionData').innerHTML=f._error?'<span class="bad">'+esc(f._error)+'</span>':renderFactionHeader(f);if(!f._error){const info=f?.basic??f?.faction??f;if(info?.id)await renderFactionWars(info.id);else $('factionWars').innerHTML='<div class="empty">Join a faction to see ranked wars.</div>'}$('factionWarsUpdated').textContent='Updated: '+new Date().toLocaleTimeString('en-US');if(chainWatchEnabled){const ch=await safe('/faction/chain',{}, {force:true});localStorage.setItem('tcc_api_poll_chain',String(Date.now()));cache.chain=ch;if(ch._error)$('chainData').innerHTML='<span class="bad">'+esc(ch._error)+'</span>';else renderChainWatch(ch);$('chainUpdated').textContent='Updated: '+new Date().toLocaleTimeString('en-GB');if(!chainAlertTimer)chainAlertTimer=setInterval(()=>{updateChainCountdown();checkChainWatchThresholds()},250)}else $('chainData').innerHTML='<div class="empty">Chain Watch is OFF. No chain API checks are running.</div>';if(now-completedChainsLoadedAt>600000)loadCompletedChains()}
function factionAttacksFrom(d){return Array.isArray(d?.attacks)?d.attacks:Array.isArray(d?.data?.attacks)?d.data.attacks:[]}
function attackDate(ts){return Number(ts)>0?new Date(Number(ts)*1000).toLocaleString('en-GB'):'—'}
function attackName(p){return p?.name||('Player '+(p?.id??'?'))}
function renderFactionAttacks(){const box=$('factionAttacks');if(!box)return;const q=($('attackSearch')?.value||'').trim().toLowerCase(),rf=$('attackResultFilter')?.value||'';const rows=factionAttackRows.filter(a=>{const result=String(a.result?.name??a.result??'').toLowerCase(),hay=[attackName(a.attacker),a.attacker?.id,attackName(a.defender),a.defender?.id,result,a.code].join(' ').toLowerCase();return (!q||hay.includes(q))&&(!rf||result.includes(rf))});const respect=rows.reduce((s,a)=>s+(Number(a.respect_gain)||0),0);$('attackSummary').innerHTML=[['Attacks',rows.length],['Respect ganho',respect.toLocaleString('en-GB',{maximumFractionDigits:2})],['More recente',rows.length?attackDate(rows[0].ended):'—']].map(([l,v])=>'<div class="data-tile"><div class="data-label">'+l+'</div><div class="data-value">'+v+'</div></div>').join('');box.innerHTML=rows.length?rows.map(a=>{const result=String(a.result?.name??a.result??'—');return '<div class="item"><div class="row" style="justify-content:space-between;gap:8px"><strong>'+esc(attackName(a.attacker))+' → '+esc(attackName(a.defender))+'</strong><span class="pill">'+esc(result)+'</span></div><small>'+esc(attackDate(a.ended||a.started))+' · #'+esc(a.id??'—')+' · Chain '+esc(a.chain??'—')+' · Respect +'+(Number(a.respect_gain)||0).toLocaleString('en-GB',{maximumFractionDigits:2})+'</small><div class="toolbar"><a class="btnlink" href="https://www.torn.com/loader.php?sid=attackLog&ID='+encodeURIComponent(a.id||'')+'" target="_blank" rel="noopener noreferrer">Open ataque ↗</a></div></div>'}).join(''):'<div class="empty">No attacks match these filters.</div>';renderAttackContributors(rows)}
function renderAttackContributors(rows){const map=new Map();rows.forEach(a=>{const p=a.attacker;if(!p?.id)return;const id=String(p.id),v=map.get(id)||{id,name:attackName(p),hits:0,respect:0};v.hits++;v.respect+=Number(a.respect_gain)||0;map.set(id,v)});const list=[...map.values()].sort((a,b)=>b.hits-a.hits||b.respect-a.respect).slice(0,30);$('attackContributors').innerHTML=list.length?'<div class="table-scroll"><table class="market-table"><thead><tr><th>Player</th><th class="num">Attacks</th><th class="num">Respect</th></tr></thead><tbody>'+list.map(x=>'<tr><td><a href="https://www.torn.com/profiles.php?XID='+encodeURIComponent(x.id)+'" target="_blank" rel="noopener noreferrer">'+esc(x.name)+'</a></td><td class="num">'+x.hits+'</td><td class="num">'+x.respect.toLocaleString('en-GB',{maximumFractionDigits:2})+'</td></tr>').join('')+'</tbody></table></div>':'<div class="empty">No data de atacantes.</div>'}
async function loadFactionAttacks(){if(!key){$('factionAttacks').innerHTML='<div class="empty">Set up your API key.</div>';return}const days=Math.max(1,Number($('attackPeriod')?.value)||7),from=Math.floor(Date.now()/1000)-days*86400;$('factionAttacks').innerHTML='<div class="empty">Loading Attack Logs…</div>';const d=await safe('/faction/attacksfull',{limit:1000,sort:'DESC',from});if(d._error){$('factionAttacks').innerHTML='<div class="notice">Erro nos Attack Logs: '+esc(d._error)+'. Requires a Limited, Full or Custom API key with faction permissions.</div>';return}factionAttackRows=factionAttacksFrom(d);renderFactionAttacks();$('chainUpdated').textContent='Attack Logs: '+factionAttackRows.length+' entries · '+new Date().toLocaleTimeString('en-GB')}
async function loadCompletedChains(){const box=$('completedChains');if(!box||!key)return;const d=await safe('/faction/chains',{limit:20,sort:'DESC'});if(d._error){box.innerHTML='<div class="tiny muted">History unavailable: '+esc(d._error)+'</div>';return}completedChainsLoadedAt=Date.now();const rows=Array.isArray(d.chains)?d.chains:[];box.innerHTML=rows.length?rows.map(x=>'<div class="item"><strong>Chain '+esc(x.chain??'—')+' · '+Number(x.respect||0).toLocaleString('en-GB',{maximumFractionDigits:2})+' respect</strong><small>'+esc(attackDate(x.start))+' → '+esc(attackDate(x.end))+' · ID '+esc(x.id)+'</small></div>').join(''):'<div class="empty">No completed chains.</div>'}
async function loadTravel(){if(!key){$('travelData').textContent='Set up your API key first.';return}const d=await safe('/user/travel',{}, {force:true});if(d._error){$('travelData').innerHTML='<span class="bad">'+esc(d._error)+'</span>';return}setTravelSnapshot(d);$('travelData').innerHTML=renderTravel(d)}
const TRAVEL_COUNTRIES={mex:'Mexico',cay:'Cayman Islands',can:'Canada',haw:'Hawaii',uni:'United Kingdom',arg:'Argentina',swi:'Switzerland',jap:'Japan',chi:'China',uae:'United Arab Emirates',sou:'South Africa'};
async function fetchTravelStockSource(){const urls=['https://www.torn-tracker.com/api/open/v1/travel/stocks','https://yata.yt/api/v1/travel/export/'];let last='Could not query a stock source.';for(const url of urls){try{recordApiRequest(url.includes("yata.yt")?"yata":"torntracker");const r=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(j.countries||j.stocks)return {data:j,source:url.includes('torn-tracker')?'Torn Tracker Open Data':'YATA'};throw Error('Unrecognized response format.')}catch(e){last=e.message}}throw Error(last+' Check whether the browser allows external connections (CORS).')}
function normalizeTravelStocks(j){const rows=[];if(Array.isArray(j?.countries)){j.countries.forEach(c=>(c.items||[]).forEach(i=>rows.push({country:c.country||'',countryName:c.name||TRAVEL_COUNTRIES[c.country]||c.country,itemId:Number(i.item_id),name:i.name||('Item #'+i.item_id),quantity:Number(i.quantity)||0,cost:Number(i.cost)||0,observedAt:i.observed_at||null,age:Number(i.age_s),reporters:Number(i.reporters),source:i.source||''})));}else if(j?.stocks){Object.entries(j.stocks).forEach(([code,c])=>(c?.stocks||[]).forEach(i=>rows.push({country:code,countryName:TRAVEL_COUNTRIES[code]||code,itemId:Number(i.id??i.item_id),name:i.name||('Item #'+(i.id??i.item_id)),quantity:Number(i.quantity)||0,cost:Number(i.cost)||0,observedAt:i.updated_at||i.timestamp||null,age:null,reporters:null,source:'YATA'})));}return rows.filter(x=>x.itemId&&x.quantity>0)}
async function loadTravelStocks(){const box=$('travelStocksData'),status=$('travelStocksStatus');box.innerHTML='<div class="empty">Checking public stock…</div>';status.textContent='Fetching data without using your API key.';try{const result=await fetchTravelStockSource();cache.travelStocks=result.data;cache.travelStockRows=normalizeTravelStocks(result.data);cache.travelStockSource=result.source;cache.travelStocksFetchedAt=new Date();renderTravelStocks();status.textContent=`Source: ${result.source} · ${cache.travelStockRows.length} stocked items · Checked ${cache.travelStocksFetchedAt.toLocaleTimeString('en-GB')}`;if(!cache.travelStockRows.length)box.innerHTML='<div class="empty">The source responded, but returned no items with positive stock.</div>';}catch(e){status.textContent='Stock query failed.';box.innerHTML='<div class="bad">'+esc(e.message)+'</div><div class="tiny">This is a public request and does not use your API key. If the browser blocks access because of CORS, another connection method will be needed.</div>'}}
function renderTravelStocks(){const box=$('travelStocksData');if(!box)return;const country=$('travelStockCountry')?.value||'all',q=($('travelStockSearch')?.value||'').trim().toLowerCase();const rows=(cache.travelStockRows||[]).filter(x=>(country==='all'||x.country===country)&&(!q||(x.name+' '+x.itemId).toLowerCase().includes(q))).sort((a,b)=>a.countryName.localeCompare(b.countryName)||a.name.localeCompare(b.name));if(!rows.length){box.innerHTML='<div class="empty">No stocked items match this filter. Refresh the data or choose another destination.</div>';return}box.innerHTML=rows.map((x,i)=>`<div class="item row" style="align-items:center;gap:10px"><div style="flex:1;min-width:0"><strong>${esc(x.name)}</strong><small>${esc(x.countryName)} · ID ${x.itemId} · ${x.reporters!=null?esc(x.reporters)+' reportes':'source '+esc(x.source||'YATA')}${x.age!=null?' · observed '+duration(x.age):''}</small></div><div style="text-align:right;white-space:nowrap"><strong>${x.quantity.toLocaleString('en-GB')} un.</strong><small style="display:block">Compra: ${money(x.cost)}</small></div><button onclick="selectTravelOpportunity(${i},'${esc(x.country)}',${x.itemId})" title="Calcular oportunidade">＋</button></div>`).join('')}
function selectTravelOpportunity(index,code,id){const country=$('travelStockCountry')?.value||'all';const q=($('travelStockSearch')?.value||'').trim().toLowerCase();const rows=(cache.travelStockRows||[]).filter(x=>(country==='all'||x.country===country)&&(!q||(x.name+' '+x.itemId).toLowerCase().includes(q))).sort((a,b)=>a.countryName.localeCompare(b.countryName)||a.name.localeCompare(b.name));const x=rows[index];if(!x)return;cache.travelOpportunityItem=x;const sel=$('travelOppItem');sel.innerHTML=`<option value="${x.itemId}">${esc(x.name)} — ${esc(x.countryName)}</option>`;sel.value=String(x.itemId);$('travelOppSell').value='';$('travelOppQty').value='1';updateTravelOpportunity();$('travelOppNote').textContent=`Price de compra observado: ${money(x.cost)} por unidade. Enter price de venda esperado para calcular o lucro.`;document.getElementById('travelOppItem').scrollIntoView({behavior:'smooth',block:'center'})}
function updateTravelOpportunity(){const x=cache.travelOpportunityItem;if(!x)return;const qty=Math.max(0,Number($('travelOppQty')?.value||0)),sell=Math.max(0,Number($('travelOppSell')?.value||0)),hours=Math.max(0,Number($('travelOppHours')?.value||0)),cost=qty*x.cost,profit=qty*(sell-x.cost),fmt=v=>'$'+v.toLocaleString('en-US',{maximumFractionDigits:0});$('travelOppCost').textContent=fmt(cost);$('travelOppProfit').textContent=$('travelOppSell').value?fmt(profit):'—';$('travelOppProfit').style.color=profit>=0?'var(--good)':'var(--bad)';$('travelOppPerHour').textContent=$('travelOppSell').value&&hours>0?fmt(profit/hours)+'/h':'—';$('travelOppStock').textContent=x.quantity.toLocaleString('en-GB');$('travelOppNote').textContent=qty>x.quantity?'Warning: selected quantity exceeds observed stock.':`Destination: ${x.countryName}. O stock pode mudar antes da tua chegada.`}
function saveTravelCalc(){const ids=['travelCalcDestination','travelCalcType','travelCalcCapacity','travelCalcBuy','travelCalcSell','travelCalcHours'];const v={};ids.forEach(id=>{const el=$(id);if(el)v[id]=el.value});localStorage.setItem('tcc_travel_calc',JSON.stringify(v));updateTravelCalc()}
function updateTravelCalc(){const n=id=>Number($(id)?.value||0);const qty=Math.max(0,n('travelCalcCapacity')),buy=Math.max(0,n('travelCalcBuy')),sell=Math.max(0,n('travelCalcSell')),hours=Math.max(0,n('travelCalcHours'));const cost=qty*buy,profit=qty*(sell-buy),roi=cost>0?(profit/cost)*100:null;const money=x=>'$'+x.toLocaleString('en-US',{maximumFractionDigits:0});$('travelCalcCost').textContent=money(cost);$('travelCalcProfit').textContent=money(profit);$('travelCalcProfit').style.color=profit>=0?'var(--good)':'var(--bad)';$('travelCalcPerHour').textContent=hours>0?money(profit/hours)+'/h':'—';$('travelCalcRoi').textContent=roi===null?'—':roi.toFixed(1)+'%'}
function initTravelCalc(){const v=readJSON('tcc_travel_calc',{});Object.entries(v||{}).forEach(([id,value])=>{const el=$(id);if(el)el.value=value});updateTravelCalc()}
function saveLocal(k,v){localStorage.setItem(k,JSON.stringify(v))}
function addWatch(){const v=$('watchItem').value.trim();if(!v)return;if(!local.watchlist.includes(v))local.watchlist.push(v);saveLocal('tcc_watchlist',local.watchlist);$('watchItem').value='';renderWatch()}
function renderWatch(){$('watchlist').innerHTML=local.watchlist.length?local.watchlist.map((x,i)=>`<div class="item row"><span style="flex:1">${esc(x)}</span><button onclick="removeWatch(${i})">×</button></div>`).join(''):'<div class="empty">You are not tracking any items yet.</div>'}
function removeWatch(i){local.watchlist.splice(i,1);saveLocal('tcc_watchlist',local.watchlist);renderWatch()}
async function searchTargets(){const name=$('targetSearchName').value.trim();if(name.length<2){toast('Enter at least 2 characters of the name.');return}if(!key){toast('Set up your API key first.');return}$('targetSearchResults').innerHTML='<div class="empty">Searching…</div>';const d=await safe('/user/search',{name});if(d._error){$('targetSearchResults').innerHTML='<div class="bad">'+esc(d._error)+'</div>';return}const rows=first(d,['users','data.users','results','data'])||[];const list=Array.isArray(rows)?rows:[];targetSearchCache={};list.forEach(u=>{const id=String(u.id??u.player_id??'');if(/^\d+$/.test(id))targetSearchCache[id]=String(u.name||'')});$('targetSearchResults').innerHTML=list.length?list.map(u=>`<div class="item row"><div style="flex:1"><strong>${esc(u.name||'Player')}</strong><small>ID ${esc(u.id??u.player_id??'—')} · Level ${esc(u.level??'—')} · ${esc(u.status?.description||u.status||'Status not provided')}</small></div><button onclick="prepareTarget('${esc(u.id??u.player_id??'')}')">Adicionar</button></div>`).join(''):'<div class="empty">Sem resultados. Confirma o nome ou tenta uma pesquisa mais curta.</div>'+renderObject(d)}
function prepareTarget(id){if(!/^\d+$/.test(String(id))){toast('The result does not have a valid ID.');return}$('targetId').value=String(id);$('targetName').value=targetSearchCache[String(id)]||'';$('targetMug').value='0';$('targetWar').value='0';toast('Player added to the form. Choose priorities and save.')}
function saveTargets(){saveLocal('tcc_targets',local.targets)}
function clearTargetForm(){['targetId','targetName','targetStats','targetSource','targetNotes'].forEach(id=>$(id).value='');$('targetMug').value='0';$('targetWar').value='0'}
async function addTarget(){const id=$('targetId').value.trim();if(!/^\d+$/.test(id)){toast('Enter a numeric Player ID.');return}const mugPriority=Number($('targetMug').value),warPriority=Number($('targetWar').value);if(mugPriority<=0&&warPriority<=0){toast('Choose at least one priority: Mug, War, or both.');return}let t=local.targets.find(x=>String(x.id)===id);if(!t){t={id,created:new Date().toISOString()};local.targets.push(t)}t.id=id;t.name=$('targetName').value.trim()||t.name||'';t.mug=mugPriority;t.war=warPriority;t.stats=$('targetStats').value.trim()||t.stats||'';t.source=$('targetSource').value.trim()||t.source||'';t.notes=$('targetNotes').value.trim()||t.notes||'';t.updated=new Date().toISOString();saveTargets();clearTargetForm();renderTargets();const status=$('targetIntelStatus');if(status)status.textContent='Player '+id+' saved · loading public profile…';toast('Target added.');if(key){const d=await safe('/user/'+encodeURIComponent(id)+'/profile');if(!d._error){const p=d.profile||d;t.name=p.name||t.name;t.intel={...(t.intel||{}),level:p.level,rank:p.rank,age:p.age,status:p.status||{},last_action:p.last_action||{},faction:p.faction||null,life:p.life||null,checked:Date.now()};t.publicProfile={...(t.publicProfile||{}),profile:p,checked:Date.now()};delete t.intelError;saveTargets();renderTargets();if(status)status.textContent='Player '+(t.name||id)+' added · profile saved.'}else{t.intelError=d._error;saveTargets();renderTargets();if(status)status.textContent='Player '+id+' saved; public profile unavailable.'}}}
function targetCard(t,kind){const score=kind==='mug'?t.mug:t.war,ix=t.intel||{},st=ix.status||{},state=String(st.state||st.description||'').toLowerCase(),badge=/hospital/.test(state)?'HOSPITAL':/abroad|travel|plane|flying/.test(state)?'ABROAD':'STATUS',stateText=st.description||st.state||'Status not updated',last=ix.last_action?.relative||ix.last_action?.status||'—',pp=t.publicProfile||{},p=pp.profile||{},spy=t.spy?.stats||{},spyTotal=spy.Total??spy.total??null,ffTotal=t.stats||null,statsTotal=spyTotal??ffTotal,statsSource=spyTotal!=null?'TornStats Spy':ffTotal!=null?(t.source||'FFScouter'):'Not available',faction=ix.faction?.name||pp.faction?.name||p.faction?.name||'Not available';const mugSummary=kind==='mug'?'<div class="item" style="margin:8px 0;background:var(--panel2)"><div class="row" style="justify-content:space-between"><strong>'+esc(t.name||p.name||'Player '+t.id)+'</strong><span class="pill">MUG</span></div>'+targetDetailRow('Total Battle Stats',statsTotal!=null?Number(statsTotal).toLocaleString('en-GB')+' · '+statsSource:'Not available')+targetDetailRow('Player ID',t.id)+'</div>':'';const warSummary=kind==='war'?'<div class="item" style="margin:8px 0;background:var(--panel2)"><strong>War Intelligence</strong>'+targetDetailRow('Faction',faction)+targetDetailRow('Strength',spy.Strength??spy.strength??'Not available')+targetDetailRow('Defense',spy.Defense??spy.defense??'Not available')+targetDetailRow('Speed',spy.Speed??spy.speed??'Not available')+targetDetailRow('Dexterity',spy.Dexterity??spy.dexterity??'Not available')+targetDetailRow('Total Battle Stats',statsTotal!=null?Number(statsTotal).toLocaleString('en-GB')+' · '+statsSource:'Not available')+'</div>':'';return `<div class="item"><div class="row"><div style="flex:1"><strong><a href="https://www.torn.com/profiles.php?XID=${encodeURIComponent(t.id)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;text-decoration-color:var(--accent)">${esc(t.name||p.name||'Player '+t.id)} ↗</a></strong><small>ID ${esc(t.id)} · Prioridade ${score?score+'/5':'unranked'} · Level ${esc(ix.level??p.level??'—')}</small></div><span class="pill">${kind==='mug'?'MUG':'WAR'}</span></div>${mugSummary}${warSummary}<div class="row" style="justify-content:space-between;gap:8px;margin:5px 0"><small>${esc(stateText)}</small><span class="pill">${badge}</span></div><small>Last action: ${esc(last)} · Faction: ${esc(faction)}</small>${ix.checked?'<div class="tiny">Updated: '+esc(new Date(ix.checked).toLocaleString('en-GB'))+'</div>':''}${t.notes?`<small>${esc(t.notes)}</small><br>`:''}<div class="toolbar"><button onclick="loadTargetDetails('${esc(t.id)}')">Public Details</button><button onclick="loadFFEstimate('${esc(t.id)}')">FFScouter</button><button onclick="loadTornStatsSpy('${esc(t.id)}')">TornStats Spy</button><button onclick="showLoadoutInfo('${esc(t.id)}')">Equipment / Loadout</button><button onclick="editTarget('${esc(t.id)}')">Edit</button><button onclick="deleteTarget('${esc(t.id)}')">Unfollow</button></div><div id="targetDetails_${esc(t.id)}" class="target-details" style="display:none;margin-top:10px"></div><div id="targetFF_${esc(t.id)}" class="target-details" style="margin-top:10px"></div><div id="targetSpy_${esc(t.id)}" class="target-details" style="margin-top:10px"></div><div id="targetLoadout_${esc(t.id)}" class="target-details" style="margin-top:10px"></div></div>`}
async function loadFFEstimate(id){
 const box=$('targetFF_'+id);if(!box)return;
 const cfg=readJSON('tcc_external_apis',{}),ffKey=String(cfg.ffKey||'').trim();
 if(!ffKey){box.innerHTML='<div class="notice">Set up a Torn API key registered with FFScouter under APIs → FFScouter. The main key is not used automatically.</div>';return}
 box.innerHTML='<div class="empty">Querying FFScouter…</div>';
 try{
  const url='https://ffscouter.com/api/v1/get-stats?'+new URLSearchParams({key:ffKey,targets:String(id)}).toString();recordApiRequest("ffscouter");
  const r=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
  const d=await r.json();if(!r.ok)throw Error('HTTP '+r.status);
  if(!Array.isArray(d)){if(d.error||d.message)throw Error(d.error||d.message);throw Error('Resposta inesperada do FFScouter.');}
  const x=d.find(v=>String(v.player_id)===String(id));
  if(!x||x.no_data){box.innerHTML='<div class="empty">FFScouter has no public estimate for this player yet.</div>';return}
  const updated=x.last_updated?new Date(typeof x.last_updated==='number'?x.last_updated*1000:x.last_updated).toLocaleString('en-GB'):'—';
  const total=x.bs_estimate_human||x.bs_estimate||'—',ff=x.fair_fight??'—',bss=x.bss_public??'—',source=x.source||'FFScouter';
  box.innerHTML='<div class="item"><div class="row" style="justify-content:space-between"><strong>FFScouter · public estimate</strong><span class="pill">Not a spy report</span></div>'+targetDetailRow('Estimated Battle Stats',total)+targetDetailRow('Estimated Fair Fight',ff)+targetDetailRow('Battle Stat Score (BSS)',bss)+targetDetailRow('Source',source)+targetDetailRow('Last Updated',updated)+'<div class="tiny" style="margin-top:7px">Total estimate only; it does not provide a reliable STR, DEF, SPD and DEX breakdown. It does not replace a spy report.</div></div>';
  const t=local.targets.find(v=>String(v.id)===String(id));if(t){t.stats=String(total);t.source='FFScouter · '+updated;saveTargets()}
 }catch(e){box.innerHTML='<div class="bad">Could not query FFScouter: '+esc(e.message)+'. If this is a network/CORS error, the browser may be blocking the direct connection. <a href="https://ffscouter.com/player-view" target="_blank" rel="noopener noreferrer">Open FFScouter lookup ↗</a></div>'}
}

async function loadTornStatsSpy(id){
 const box=$('targetSpy_'+id);if(!box)return;box.style.display='block';
 const cfg=readJSON('tcc_external_apis',{}),tsKey=String(cfg.tsKey||'').trim();
 if(!tsKey){box.innerHTML='<div class="notice">No TornStats key configured. Trying FFScouter for a total estimate…</div>';await loadFFEstimate(id);return}
 box.innerHTML='<div class="empty">Querying TornStats spy report…</div>';
 try{
  const url='https://www.tornstats.com/api/v2/'+encodeURIComponent(tsKey)+'/spy/user/'+encodeURIComponent(id);
  const r=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});const d=await r.json();
  if(!r.ok||d.status===false||d.error)throw Error(d.message||d.error||'HTTP '+r.status);
  const c=d.compare||{},spy=c.spy||d.spy||{};
  if(!spy.status||!Number.isFinite(Number(spy.total))){box.innerHTML='<div class="empty">TornStats did not find an available spy report. Trying FFScouter for a total estimate…</div>';await loadFFEstimate(id);return}
  const stamp=Number(c.timestamp||spy.timestamp||0),date=stamp?new Date(stamp*1000).toLocaleString('en-GB'):(spy.difference||'Date not provided');
  const type=({'faction-spy':'Faction spy','personal-spy':'Personal spy','faction-share':'Faction share'})[spy.type]||spy.type||'Spy';
  const stats=[['Strength',spy.strength],['Defense',spy.defense],['Speed',spy.speed],['Dexterity',spy.dexterity],['Total',spy.total]];
  box.innerHTML='<div class="item"><div class="row" style="justify-content:space-between"><strong>TornStats · Spy</strong><span class="pill ok">Reported Data</span></div>'+targetDetailRow('Type',type)+stats.map(([n,v])=>targetDetailRow(n,v==null?null:Number(v).toLocaleString('en-GB'))).join('')+targetDetailRow('Fair Fight bonus',spy.fair_fight_bonus)+targetDetailRow('Spy date',date)+'<div class="tiny" style="margin-top:7px">Values come from the TornStats report; they are not estimates. Always check the date before using them for war decisions.</div></div>';
  const t=local.targets.find(v=>String(v.id)===String(id));if(t){t.spy={type,stats:Object.fromEntries(stats),timestamp:stamp||null,source:'TornStats'};saveTargets()}
 }catch(e){box.innerHTML='<div class="bad">TornStats unavailable: '+esc(e.message)+'. Trying FFScouter for a total estimate…</div>';await loadFFEstimate(id)}
}
function showLoadoutInfo(id){const box=$('targetLoadout_'+id);if(!box)return;box.style.display='block';box.innerHTML='<div class="item"><strong>Torn Intel · Enemy Loadouts</strong><p class="tiny">A loadout is only available when observed by a CAT Script user. It includes weapons, armour, mods, bonuses and build type; it may not reflect the player’s current equipment. Enemy Loadouts requires Torn Intel Pro.</p><div class="toolbar"><a class="btnlink primary" href="https://torn-intel.com/" target="_blank" rel="noopener noreferrer">Open Torn Intel ↗</a><a class="btnlink" href="https://www.torn.com/forums.php?f=67&t=16537021" target="_blank" rel="noopener noreferrer">CAT Script / Instructions ↗</a><a class="btnlink" href="https://www.torn.com/profiles.php?XID='+encodeURIComponent(id)+'" target="_blank" rel="noopener noreferrer">Profile do jogador ↗</a></div><div class="tiny">There is no documented public endpoint to retrieve these loadouts directly in Command Center. No vou simular uma resposta nem recolher dados por scraping.</div></div>'}

function detailValue(v){if(v===null||v===undefined||v==='')return '—';if(typeof v==='object')return esc(v.name||v.description||v.title||JSON.stringify(v));return esc(v)}
function targetDetailRow(label,value){return `<div class="row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--line)"><small>${esc(label)}</small><strong style="text-align:right;margin-left:10px">${detailValue(value)}</strong></div>`}
async function loadTargetDetails(id){const box=$('targetDetails_'+id);if(!box)return;if(box.style.display!=='none'&&box.dataset.loaded==='yes'){box.style.display='none';return}box.style.display='block';box.innerHTML='<div class="empty">Loading public player information…</div>';if(!key){box.innerHTML='<div class="bad">Set up your API key to view details.</div>';return}const [pr,fa,prop]=await Promise.all([safe('/user/'+encodeURIComponent(id)+'/profile'),safe('/user/'+encodeURIComponent(id)+'/faction'),safe('/user/'+encodeURIComponent(id)+'/properties',{limit:100,offset:0})]);const p=pr.profile||pr;const f=fa.faction||fa;const propRoot=prop.properties||prop.data?.properties||prop.data||[],propRows=Array.isArray(propRoot)?propRoot:Object.values(propRoot||{}),propertyNames=propRows.map(x=>String(x.name||x.property?.name||x.type?.name||x.property_type?.name||x.type||x.property_type||'')).filter(Boolean),islandCount=propertyNames.filter(n=>/private island|island/i.test(n)).length,propertySummary={count:propRows.length,islands:islandCount,types:[...new Set(propertyNames)],checked:Date.now(),error:prop._error||null};const errors=[pr,fa,prop].filter(x=>x._error).map(x=>x._error);const status=p.status||{},life=p.life||{},last=p.last_action||{};const t=local.targets.find(v=>String(v.id)===String(id));if(t){t.name=p.name||t.name;t.publicProfile={...(t.publicProfile||{}),profile:p,faction:f,properties:propertySummary,checked:Date.now()};t.intel={...(t.intel||{}),level:p.level,rank:p.rank,age:p.age,status,last_action:last,faction:f,life,checked:Date.now()};saveTargets()}const rows=[targetDetailRow('Level',p.level),targetDetailRow('Rank',p.rank),targetDetailRow('Age',p.age!=null?p.age+' days':null),targetDetailRow('Status',status.description||status.state),targetDetailRow('Last action',last.relative||last.status),targetDetailRow('Life',life.current!=null?life.current+' / '+(life.maximum??'?'):null),targetDetailRow('Faction',f.name||p.faction?.name),targetDetailRow('Faction ID',f.id||p.faction?.id)];const propertyRows=propertySummary.error?'<div class="tiny">Properties unavailable: '+esc(propertySummary.error)+'</div>':'<div style="margin-top:10px"><strong>Property Intelligence</strong>'+targetDetailRow('Public property records',propertySummary.count)+targetDetailRow('Private Islands identified',propertySummary.islands)+targetDetailRow('Property types',propertySummary.types.join(', ')||'Not exposed by API')+'<div class="tiny">'+(prop.pagination?.next?'First page only (100 records maximum per request). ':'')+'Ownership/rental status and rental expiry are not exposed for other players by the public API.</div></div>';const statRows=Object.entries(st).filter(([k,v])=>typeof v==='number'||typeof v==='string').slice(0,8).map(([k,v])=>targetDetailRow(k.replaceAll('_',' '),v)).join('');box.innerHTML=`<strong>Public Profile · Torn API</strong>${rows.join('')}${propertyRows}${statRows?'<div style="margin-top:8px"><strong>Personal Stats</strong>'+statRows+'</div>':''}${errors.length?'<div class="tiny bad" style="margin-top:8px">Some data was unavailable: '+esc(errors.join(' · '))+'</div>':''}<div class="tiny" style="margin-top:8px">Saved to this player’s record · ${new Date().toLocaleString('en-GB')}. Data availability depends on API permissions.</div>`;box.dataset.loaded='yes';saveTargets()}
function targetStateMatch(t,filter){if(!filter)return true;const s=String(t.intel?.status?.state||t.intel?.status?.description||'').toLowerCase();if(filter==='hospital')return s.includes('hospital');if(filter==='abroad')return /abroad|travel|plane|flying/.test(s);return !/hospital|abroad|travel|plane|flying/.test(s)}function renderTargets(){local.targets=local.targets.filter(t=>Number(t.mug)>0||Number(t.war)>0);saveTargets();const filter=$('targetStateFilter')?.value||'',sort=$('targetSort')?.value||'priority',sorter=(a,b)=>sort==='level'?(Number(b.intel?.level||0)-Number(a.intel?.level||0)):sort==='activity'?String(a.intel?.last_action?.relative||'').localeCompare(String(b.intel?.last_action?.relative||'')):0;$('mugTargets').innerHTML=(()=>{const rows=[...local.targets].filter(t=>t.mug>0&&targetStateMatch(t,filter)).sort((a,b)=>b.mug-a.mug||sorter(a,b));return rows.length?rows.map(t=>targetCard(t,'mug')).join(''):'<div class="empty">No Mug targets match this filter.</div>'})();$('warTargets').innerHTML=(()=>{const rows=[...local.targets].filter(t=>t.war>0&&targetStateMatch(t,filter)).sort((a,b)=>b.war-a.war||sorter(a,b));return rows.length?rows.map(t=>targetCard(t,'war')).join(''):'<div class="empty">Sem targets War para este filtro.</div>'})()}
async function refreshAllTargetIntel(){if(!key){toast('Set up your API key first.');return}if(!local.targets.length){toast('You have no saved targets yet.');return}const status=$('targetIntelStatus');status.textContent='Refreshing '+local.targets.length+' targets…';let done=0,errors=0,next=0;const workers=Array.from({length:Math.min(3,local.targets.length)},async()=>{while(next<local.targets.length){const t=local.targets[next++],[d,fa]=await Promise.all([safe('/user/'+encodeURIComponent(t.id)+'/profile'),safe('/user/'+encodeURIComponent(t.id)+'/faction')]);if(d._error){errors++;t.intelError=d._error}else{const p=d.profile||d,f=fa.faction||fa;t.name=p.name||t.name;t.intel={level:p.level,rank:p.rank,age:p.age,status:p.status||{},last_action:p.last_action||{},faction:f,life:p.life||null,checked:Date.now()};t.publicProfile={...(t.publicProfile||{}),profile:p,faction:f,checked:Date.now()};delete t.intelError;if(fa._error)t.factionError=fa._error;else delete t.factionError}done++;status.textContent='Targets updated: '+done+'/'+local.targets.length+(errors?' · '+errors+' errors':'');saveTargets();renderTargets()}});await Promise.all(workers);renderTargets();const warTargets=local.targets.filter(t=>Number(t.war)>0);let battleDone=0;const battleWorkers=Array.from({length:Math.min(3,warTargets.length)},async()=>{while(battleDone<warTargets.length){const t=warTargets[battleDone++];await loadTornStatsSpy(String(t.id))}});await Promise.all(battleWorkers);status.textContent='Complete · '+done+' targets · '+errors+' errors · '+warTargets.length+' War battle reports checked · '+new Date().toLocaleTimeString('en-GB');toast('Intelligence refreshed.')}
function editTarget(id){const t=local.targets.find(x=>x.id===id);if(!t)return;$('targetId').value=t.id;$('targetName').value=t.name||'';$('targetMug').value=String(t.mug||0);$('targetWar').value=String(t.war||0);$('targetStats').value=t.stats||'';$('targetSource').value=t.source||'';$('targetNotes').value=t.notes||'';window.scrollTo({top:0,behavior:'smooth'})}
function deleteTarget(id){local.targets=local.targets.filter(t=>t.id!==id);saveTargets();renderTargets();toast('Target removed.')}
async function refreshChainPage(){await Promise.all([loadFaction(true),loadFactionAttacks(),loadCompletedChains()]);toast('Faction and chain data refreshed.')}
function refreshConnectionsPage(){const cfg=readJSON('tcc_external_apis',{});for(const id of ['tsUrl','tsKey','ffKey','customApiName','customApiUrl'])if($(id))$(id).value=cfg[id]||'';if($('ffStatus'))$('ffStatus').textContent=cfg.ffKey?'FFScouter key saved locally. It will only be sent when you request an estimate.':'No FFScouter key configured.';if($('customApiStatus'))$('customApiStatus').textContent=cfg.customApiName?'Saved: '+cfg.customApiName+' · '+(cfg.customApiUrl||''):'No custom service configured.';toast('Connection settings reloaded.')}
async function refreshAlertsPage(){renderNotificationSettings();loadAlarmMonitorSettings();renderWarSchedule();renderRacingAlertStatus();await refreshFactionWarSchedule(false);toast('Alerts settings refreshed.')}
async function refreshTechnicalPage(){loadAlarmMonitorSettings();updateModuleStatus();await refreshTccLogs();if($('keyInfo'))$('keyInfo').textContent=key?'API key configured on this device.':'No API key configured.';toast('Technical status refreshed.')}
function updateModuleStatus(){const entries=[['Profile and Bars',!!cache.profile],['City shops',!!cache.city],['Bazaar',!!cache.bazaar],['Item Market',!!cache.itemmarket],['Inventory',!!cache.inventoryRaw],['Faction and Chain',!!cache.faction&&!!cache.chain],['Travel',!!cache.travel],['Target Finder','manual']];$('moduleStatus').innerHTML=entries.map(([n,v])=>'<div class="item">'+esc(n)+' <span class="pill">'+(v===true?'Data Loaded':v==='manual'?'Manual classification':'Not Loaded')+'</span></div>').join('')}
function exportData(){const b=new Blob([JSON.stringify({version:3,exported:new Date().toISOString(),watchlist:local.watchlist,targets:local.targets},null,2)],{type:'application/json'});const a=document.createElement('a');const u=URL.createObjectURL(b);a.href=u;a.download='torn-command-center-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
function importData(e){const f=e.target.files?.[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const d=JSON.parse(r.result);if(!d||typeof d!=='object')throw Error();local.watchlist=Array.isArray(d.watchlist)?d.watchlist:[];local.targets=Array.isArray(d.targets)?d.targets:[];saveLocal('tcc_watchlist',local.watchlist);saveTargets();renderWatch();renderTargets();toast('Backup imported.')}catch{toast('Invalid or incompatible file.')}finally{$('importFile').value=''}};r.readAsText(f)}

let deferredInstallPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstallPrompt=event;$('installAppBtn').style.display='inline-block'});
window.addEventListener('appinstalled',()=>{$('installAppBtn').style.display='none';deferredInstallPrompt=null;toast('Torn Command Center installed!')});
async function installApp(){
 if(deferredInstallPrompt){deferredInstallPrompt.prompt();const choice=await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;if(choice?.outcome==='accepted')toast('Installation started.');return}
 toast('In Chrome: menu ⋮ → Add to Home screen / Install app.');
}

async function checkForAppUpdate(){const btn=$('appUpdateBtn'),status=$('appUpdateStatus');if(btn){btn.disabled=true;btn.textContent='Checking…'}if(status)status.textContent='Contacting the server to check for a new version…';try{if(!('serviceWorker'in navigator)){if(status)status.textContent='This browser does not support automatic PWA updates.';return}const reg=await navigator.serviceWorker.getRegistration('./');if(!reg){if(status)status.textContent='The service worker is not registered yet. Close and reopen the app, then try again.';return}let controllerChanged=false;const onChange=()=>{controllerChanged=true;if(status)status.textContent='New version installed. Reloading the app…';window.location.reload()};navigator.serviceWorker.addEventListener('controllerchange',onChange,{once:true});await reg.update();await new Promise(resolve=>setTimeout(resolve,1800));if(!controllerChanged){if(reg.waiting){reg.waiting.postMessage({type:'SKIP_WAITING'});if(status)status.textContent='New version found. Applying update…';}else if(reg.installing){if(status)status.textContent='An update was found. Installing…';reg.installing.addEventListener('statechange',()=>{if(reg.installing&&reg.installing.state==='activated'&&navigator.serviceWorker.controller)window.location.reload()})}else if(status)status.textContent='The app is already up to date.';}}catch(e){if(status)status.textContent='Could not check right now: '+(e.message||'connection error')+'. Please try again.'}finally{if(btn){btn.disabled=false;btn.textContent='↻ Check'}}}
function validHttpUrl(value){try{const u=new URL(value);return u.protocol==='https:'||u.protocol==='http:'}catch{return false}}
function saveExternalApis(){
 const ids=['tsUrl','tsKey','ffKey'];
 for(const id of ['tsUrl']){const v=$(id).value.trim();if(v&&!validHttpUrl(v)){toast('Invalid URL in '+id+'. Use http:// or https://');return}}
 ids.forEach(id=>externalApis[id]=$(id).value.trim());
 delete externalApis.yataKey; delete externalApis.weav3rKey; delete externalApis.yataUrl; delete externalApis.weav3rUrl;
 localStorage.setItem('tcc_external_apis',JSON.stringify(externalApis));syncBackgroundConfig();if($('ffStatus'))$('ffStatus').textContent=externalApis.ffKey?'FFScouter key saved locally. It will only be sent when you request an estimate.':'No FFScouter key configured.';toast('Settings saved locally.');
}
function saveCustomApi(){const name=$('customApiName').value.trim(),url=$('customApiUrl').value.trim();if(!name||!url||!validHttpUrl(url)){toast('Enter a name and a valid URL (http/https).');return}externalApis.customApiName=name;externalApis.customApiUrl=url;localStorage.setItem('tcc_external_apis',JSON.stringify(externalApis));$('customApiStatus').textContent='Saved: '+name+' · '+url;toast('Custom service saved.')}
function openSavedApi(id){const v=$(id).value.trim();if(!validHttpUrl(v)){toast('Enter a valid URL first.');return}const a=document.createElement('a');a.href=v;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Open';a.style.position='fixed';a.style.left='-9999px';document.body.appendChild(a);a.click();a.remove()}
// Torn public events: read the public ICS feed and show a simple date-filtered list.
let tornCalendarEvents=[];
function eventDateKey(d){return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')}
function eventDateFromIcs(v){if(!v)return null;const raw=v.split(':').pop().trim();if(/^\d{8}$/.test(raw))return new Date(Date.UTC(+raw.slice(0,4),+raw.slice(4,6)-1,+raw.slice(6,8)));const m=raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);if(!m)return null;return new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0)))}
function icsUnescape(v){return String(v||'').replace(/\\n/gi,' · ').replace(/\\,/g,',').replace(/\\;/g,';').replace(/\\\\/g,'\\')}
function parseTornIcs(src){const lines=src.replace(/\r?\n[ \t]/g,'').split(/\r?\n/),out=[];let e=null;for(const line of lines){if(line==='BEGIN:VEVENT'){e={};continue}if(line==='END:VEVENT'){if(e?.start&&e.summary){let end=e.end||e.start;if(e.allDay&&end>e.start)end=new Date(end.getTime()-86400000);out.push({title:icsUnescape(e.summary),description:icsUnescape(e.description),start:e.start,end,allDay:e.allDay,link:e.url||'https://www.torn.ing/calendar'})}e=null;continue}if(!e)continue;const ix=line.indexOf(':');if(ix<0)continue;const prop=line.slice(0,ix),val=line.slice(ix+1);if(prop.startsWith('DTSTART')){e.start=eventDateFromIcs(val);e.allDay=/VALUE=DATE/.test(prop)||/^\d{8}$/.test(val)}else if(prop.startsWith('DTEND'))e.end=eventDateFromIcs(val);else if(prop==='SUMMARY')e.summary=val;else if(prop==='DESCRIPTION')e.description=val;else if(prop==='URL')e.url=val}return out.sort((a,b)=>a.start-b.start)}
function setEventRange(days){const from=new Date(),to=new Date();to.setDate(to.getDate()+days);$('eventsFrom').value=eventDateKey(from);$('eventsTo').value=eventDateKey(to);renderTornEvents()}
function renderTornEvents(){const box=$('tornEventsList');if(!box)return;const from=$('eventsFrom')?.value||eventDateKey(new Date()),to=$('eventsTo')?.value||eventDateKey(new Date(Date.now()+90*86400000));if(from>to){box.innerHTML='<div class="empty">The start date must be earlier than the end date.</div>';return}const rows=tornCalendarEvents.filter(e=>eventDateKey(e.end)>=from&&eventDateKey(e.start)<=to);if(!rows.length){box.innerHTML='<div class="empty">No events are published in this range. You can extend the dates or check the official calendar.</div>';return}box.innerHTML=rows.map(e=>{const same=eventDateKey(e.start)===eventDateKey(e.end);const dates=same?e.start.toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'}):e.start.toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short'})+' – '+e.end.toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'});const time=e.allDay?'Dia inteiro':e.start.toLocaleTimeString('en-GB',{timeZone:'UTC',hour:'2-digit',minute:'2-digit'})+' TCT';return `<div class="item"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px"><div style="min-width:0;flex:1"><strong>${esc(e.title)}</strong><small>${esc(dates)}${e.allDay?'':' · '+esc(time)}</small>${e.description?`<div class="tiny" style="margin-top:4px">${esc(e.description)}</div>`:''}</div><span class="pill" style="white-space:nowrap">${e.start>Date.now()?'A chegar':e.end<Date.now()?'Terminado':'A decorrer'}</span></div></div>`}).join('')}
function normalizeTornCalendar(payload){const cal=payload?.calendar||payload?.data?.calendar||{};const raw=[...(Array.isArray(cal.events)?cal.events:[]),...(Array.isArray(cal.competitions)?cal.competitions:[]),...(Array.isArray(payload?.events)?payload.events:[]),...(Array.isArray(payload?.competitions)?payload.competitions:[])];const toDate=v=>{const n=Number(v);if(Number.isFinite(n)&&n>0)return new Date(n*1000);const d=new Date(v);return Number.isNaN(d.getTime())?null:d};return raw.map(e=>{const start=toDate(e.start??e.start_time??e.timestamp??e.date),end=toDate(e.end??e.end_time??e.end_date)||start;return {title:String(e.title??e.name??'Event Torn'),description:String(e.description??e.details??''),start,end,allDay:e.fixed_start_time===false,link:'https://www.torn.com/calendar.php'}}).filter(e=>e.start&&e.title).sort((a,b)=>a.start-b.start)}
async function loadTornEvents(force=false){const status=$('eventsStatus'),list=$('tornEventsList');if(!status||!list)return;if(!force&&tornCalendarEvents.length){renderTornEvents();return}if(!key){status.textContent='API key required';list.innerHTML='<div class="empty">Set up a public Torn API key under Technical → API Key to load the calendar.</div>';return}status.textContent='Checking the official Torn calendar…';list.innerHTML='<div class="empty">Loading events and competitions…</div>';try{const url=new URL(API+'/torn/calendar');url.searchParams.set('key',key);url.searchParams.set('timestamp',String(Math.floor(Date.now()/1000)));const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);let response,payload;try{response=await fetch(url.toString(),{method:'GET',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});payload=await response.json()}finally{clearTimeout(timer)}if(payload?.error)throw Error(payload.error.error||payload.error.message||'API error Torn ('+payload.error.code+')');if(!response.ok)throw Error('HTTP '+response.status);const parsed=normalizeTornCalendar(payload);if(!parsed.length)throw Error('The API responded but returned no events or competitions.');tornCalendarEvents=parsed;status.textContent=parsed.length+' events and competitions · Official API';renderTornEvents()}catch(err){const message=err.name==='AbortError'?'Request timed out':err.message||'Unknown error';status.textContent='Calendar unavailable';list.innerHTML='<div class="empty">Could not query the official Torn API: '+esc(message)+'. Check that your API key has public access and try again. <a href="https://www.torn.com/calendar.php" target="_blank" rel="noopener noreferrer">Open official calendar</a>.</div>'}}

let lootRefreshTimer=null,lootAlarmTimer=null,lootRowsCache=[];
const LOOT_LEVELS=[2,3,4,5];
function defaultLootAlarmPrefs(){return {levels:{2:false,3:true,4:true,5:false},leadMinutes:{2:5,3:5,4:5,5:5},npcs:{}}}
let lootAlarmPrefs=Object.assign(defaultLootAlarmPrefs(),readJSON('tcc_loot_alarm_prefs',{}));
lootAlarmPrefs.levels=Object.assign(defaultLootAlarmPrefs().levels,lootAlarmPrefs.levels||{});
lootAlarmPrefs.leadMinutes=Object.assign(defaultLootAlarmPrefs().leadMinutes,lootAlarmPrefs.leadMinutes||{});
lootAlarmPrefs.npcs=lootAlarmPrefs.npcs||{};
function saveLootAlarmPrefs(){localStorage.setItem('tcc_loot_alarm_prefs',JSON.stringify(lootAlarmPrefs));syncBackgroundConfig();renderLootAlarmSettings(lootRowsCache)}
function setLootLevelAlarm(level,on){lootAlarmPrefs.levels[level]=!!on;saveLootAlarmPrefs()}
function setLootLeadTime(level,value){const n=Math.max(1,Math.min(60,Number(value)||5));lootAlarmPrefs.leadMinutes[level]=n;localStorage.setItem('tcc_loot_alarm_prefs',JSON.stringify(lootAlarmPrefs));syncBackgroundConfig()}
function setLootNpcAlarm(id,on){lootAlarmPrefs.npcs[id]=!!on;localStorage.setItem('tcc_loot_alarm_prefs',JSON.stringify(lootAlarmPrefs));syncBackgroundConfig();renderLootAlarmSettings(lootRowsCache)}
function toggleAllLootNpcs(){const rows=lootRowsCache;const allOn=rows.length&&rows.every(([id])=>lootAlarmPrefs.npcs[id]!==false);rows.forEach(([id])=>lootAlarmPrefs.npcs[id]=!allOn);localStorage.setItem('tcc_loot_alarm_prefs',JSON.stringify(lootAlarmPrefs));syncBackgroundConfig();renderLootAlarmSettings(rows)}
function renderLootAlarmSettings(rows=[]){const levels=$('lootLevelAlarmSettings'),npcs=$('lootNpcAlarmSettings');if(levels)levels.innerHTML='<div class="tiny" style="margin-bottom:6px">Configure each level and alert lead time.</div>'+LOOT_LEVELS.map(l=>{const on=!!lootAlarmPrefs.levels[l];return `<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line)"><strong style="font-size:13px;flex:1 1 82px">Loot level ${l}</strong><button type="button" aria-pressed="${on}" onclick="setLootLevelAlarm(${l},${!on})" style="flex:0 0 88px;width:88px;min-height:36px;padding:6px 8px;border:1px solid ${on?'#16a765':'#e05b5b'};border-radius:9px;background:${on?'#16a765':'#542b32'};color:#fff;font-size:12px;font-weight:800">${on?'✓ Connected':'✕ Disconnected'}</button><label style="display:flex;align-items:center;gap:5px;margin:0;flex:0 0 auto;color:var(--muted);font-size:11px">Alert<select style="width:76px;min-width:76px;max-width:76px;flex:0 0 76px;padding:6px;background:#0d1520;color:var(--text);border:1px solid var(--line);border-radius:8px;font-size:12px" onchange="setLootLeadTime(${l},this.value)">${[1,3,5,10,15,30,60].map(m=>`<option value="${m}" ${Number(lootAlarmPrefs.leadMinutes[l])===m?'selected':''}>${m} min</option>`).join('')}</select></label></div>`}).join('');if(npcs){if(!rows.length){npcs.innerHTML='<div class="tiny">Currentiza os loot timers para carregar a lista de NPCs.</div>';return}npcs.innerHTML=rows.map(([id,n])=>`<label class="row" style="justify-content:space-between;padding:7px 0;border-top:1px solid var(--line)"><span>${esc(n.name||'NPC '+id)}</span><input type="checkbox" style="width:20px;height:20px" ${lootAlarmPrefs.npcs[id]!==false?'checked':''} onchange="setLootNpcAlarm('${id}',this.checked)"></label>`).join('')}}
function checkLootAlarms(){const now=Math.floor(Date.now()/1000),fired=readJSON('tcc_loot_alarms_fired',{});let changed=false;for(const [id,n] of lootRowsCache){if(lootAlarmPrefs.npcs[id]===false)continue;for(const level of LOOT_LEVELS){if(!lootAlarmPrefs.levels[level])continue;const ts=Number(n['loot_'+level]);if(!Number.isFinite(ts)||ts<=0)continue;const lead=Math.max(1,Number(lootAlarmPrefs.leadMinutes[level])||5)*60;const alarmKey=id+'_'+level+'_'+ts;if(now>=ts-lead&&now<ts&&!fired[alarmKey]){sendTccNotice('loot_level',(n.name||'NPC '+id)+' — Loot level '+level,'Expected spawn in '+lootAlarmPrefs.leadMinutes[level]+' minutes.');fired[alarmKey]=Date.now();changed=true}}}if(changed){const keys=Object.keys(fired);if(keys.length>500)keys.sort((a,b)=>fired[a]-fired[b]).slice(0,keys.length-500).forEach(k=>delete fired[k]);localStorage.setItem('tcc_loot_alarms_fired',JSON.stringify(fired))}}
function lootCountdown(ts){const sec=Math.max(0,Number(ts)-Math.floor(Date.now()/1000));if(!Number.isFinite(sec))return '—';const d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60),s=sec%60;return (d?d+'d ':'')+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')}
function renderLoot(data){const rows=Object.entries(data||{}).filter(([id,v])=>/^\d+$/.test(id)&&v&&typeof v==='object');lootRowsCache=rows;renderLootAlarmSettings(rows);checkLootAlarms();if(!rows.length){$('lootData').innerHTML='<div class="empty">The source returned no recognised NPCs. Check your TornStats API key.</div>'+renderObject(data);return}$('lootData').innerHTML=rows.map(([id,n])=>{const levels=[2,3,4,5].map(l=>({l,ts:Number(n['loot_'+l])})).filter(x=>Number.isFinite(x.ts)&&x.ts>0);const next=levels.find(x=>x.ts>Date.now()/1000);return `<div class="item"><div class="row" style="justify-content:space-between"><strong>${esc(n.name||'NPC '+id)}</strong><span class="pill">${esc(n.status||'Unknown status')}</span></div><div class="tiny">${n.hosp_out?'Hospital out: '+dateValue(n.hosp_out):'Current status'} · Updated: ${n.updated?dateValue(n.updated):'—'}</div><div class="data-panel" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:8px">${levels.map(x=>`<div class="data-tile"><div class="data-label">Loot level ${x.l}</div><div class="data-value" data-loot-ts="${x.ts}">${x.ts<=Date.now()/1000?'Available':lootCountdown(x.ts)}</div><div class="data-hint">${dateValue(x.ts)}</div></div>`).join('')}</div><div class="tiny ${next?'warn':'ok'}">${next?'Next level: '+next.l+' · '+dateValue(next.ts):'No future level is currently listed'}</div></div>`}).join('');if(lootRefreshTimer)clearInterval(lootRefreshTimer);lootRefreshTimer=setInterval(()=>document.querySelectorAll('[data-loot-ts]').forEach(el=>{const ts=Number(el.dataset.lootTs);el.textContent=ts<=Date.now()/1000?'Available':lootCountdown(ts)}),1000)}
async function loadLoot(){const cfg=readJSON('tcc_external_apis',{});const k=String(cfg.tsKey||'').trim();if(!k){$('lootData').innerHTML='<div class="empty">To view timers in the app, add your TornStats API key under APIs → TornStats. Do not share the key in this chat. You can also use the public timer links above.</div>';return}$('lootData').innerHTML='<div class="empty">Loading TornStats loot timers…</div>';try{const r=await fetch('https://www.tornstats.com/api/v2/'+encodeURIComponent(k)+'/loot',{headers:{Accept:'application/json'},cache:'no-store'});const d=await r.json();if(!r.ok||d.status===false||d.error)throw Error(d.message||d.error||'HTTP error '+r.status);renderLoot(d);$('lootUpdated').textContent='Updated '+new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});}catch(e){$('lootData').innerHTML='<div class="bad">Could not load the TornStats feed: '+esc(e.message)+'. You can use the public timers while we check the connection.</div>';}}
function startLootAlarmChecks(){if(lootAlarmTimer)clearInterval(lootAlarmTimer);checkLootAlarms();lootAlarmTimer=setInterval(checkLootAlarms,15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkLootAlarms()})}

let racingData={tracks:[],cars:[],upgrades:[],races:[],myRaces:[],myRecords:[],enlistedCars:[],stats:null};
function racingRows(o,...p){for(const x of p){let v=o;for(const k of x.split('.'))v=v?.[k];if(Array.isArray(v))return v}return Array.isArray(o)?o:[]}
function racingNum(v){const n=Number(v);return Number.isFinite(n)?n:null}
function racingTime(v){const n=racingNum(v);return n?new Date(n*1000).toLocaleString('en-GB'):'—'}
function racingTrack(id){return racingData.tracks.find(x=>String(x.id)===String(id))}
function racingCar(id){return racingData.cars.find(x=>String(x.car_item_id)===String(id))}
function racingUpgrade(id){return racingData.upgrades.find(x=>String(x.id)===String(id))}
function racingStatusLabel(v){return ({open:'Open',in_progress:'In progress',finished:'Finished'})[String(v||'').toLowerCase()]||String(v||'Unknown')}
function racingRaceCard(r){
 const track=racingTrack(r.track_id),schedule=r.schedule||{},requirements=r.requirements||{},status=String(r.status||'').toLowerCase(),id=String(r.id??'');
 const meta=[r.is_official?'Official':'Custom',racingStatusLabel(status),r.laps?r.laps+' laps':null,track?.title||('Track #'+(r.track_id??'?')),r.participants?.current!=null?(r.participants.current+'/'+r.participants.maximum+' drivers'):null].filter(Boolean);
 const times=[schedule.start?'Start: '+racingTime(schedule.start):null,schedule.end?'End: '+racingTime(schedule.end):null,schedule.join_until&&status==='open'?'Join until: '+racingTime(schedule.join_until):null].filter(Boolean);
 const req=[requirements.car_class?'Car class '+requirements.car_class:null,requirements.driver_class?'Driver class '+requirements.driver_class:null,requirements.car_item_id?'Required car ID '+requirements.car_item_id:null,requirements.requires_stock_car?'Stock car required':null,requirements.requires_password?'Password required':null,requirements.join_fee!=null?'Join fee '+money(requirements.join_fee):null].filter(Boolean);
 return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+esc(r.title||('Race #'+id))+'</strong><span class="pill '+(status==='finished'?'ok':status==='in_progress'?'warn':'')+'">'+esc(racingStatusLabel(status))+'</span></div><small>'+esc(meta.join(' · '))+'</small>'+(times.length?'<small>'+esc(times.join(' · '))+'</small>':'')+(req.length?'<small>Requirements: '+esc(req.join(' · '))+'</small>':'')+'<div class="toolbar"><button onclick="loadRaceDetails(\''+esc(id)+'\')">Results & participants</button><a class="btnlink" href="https://www.torn.com/page.php?sid=racing&raceID='+encodeURIComponent(id)+'" target="_blank" rel="noopener noreferrer">Open in Torn ↗</a></div><div id="raceDetails_'+esc(id)+'" class="tiny"></div></div>';
}
function racingHistoryCard(r){const rs=Array.isArray(r.results)?r.results:[],me=rs.find(x=>String(x.driver_id)===String(cache.profile?.id)),t=racingTrack(r.track_id),pos=me?.position,won=pos===1,bits=[t?.title||('Track #'+(r.track_id??'?')),r.laps?r.laps+' laps':null,racingStatusLabel(r.status),me?.car_item_name,me?.car_class?'Class '+me.car_class:null,me?.race_time!=null?Number(me.race_time).toFixed(3)+'s':null,r.skill_gain!=null?'Skill +'+r.skill_gain:null].filter(Boolean);return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+esc(r.title||('Race #'+r.id))+'</strong><span class="pill '+(won?'ok':'')+'">'+(pos!=null?'#'+pos:r.status==='in_progress'?'In progress':'—')+'</span></div><small>'+esc(bits.join(' · '))+'</small><div class="toolbar"><button onclick="loadRaceDetails(\''+esc(r.id)+'\')">Details</button><a class="btnlink" href="https://www.torn.com/page.php?sid=racing&raceID='+encodeURIComponent(r.id)+'" target="_blank" rel="noopener noreferrer">Open in Torn ↗</a></div><div id="raceDetails_'+esc(r.id)+'" class="tiny"></div></div>'}
function racingCarCard(c){const cat=racingCar(c.car_item_id),parts=(c.parts||[]).map(racingUpgrade).filter(Boolean),keys=['top_speed','acceleration','braking','handling','safety','dirt','tarmac'],stats=keys.map(k=>[k.replace('_',' '),c[k]??cat?.[k]]).filter(x=>x[1]!=null),wr=Number(c.races_entered)>0?Math.round(Number(c.races_won||0)/Number(c.races_entered)*100):0;return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+esc(c.car_name||c.car_item_name||cat?.car_item_name||('Car #'+c.id))+'</strong><span class="pill">'+esc(c.class||cat?.class||'—')+'</span></div><small>'+esc([c.car_item_name||cat?.car_item_name,'ID '+c.id,c.is_removed?'Removed':'Enlisted',money(c.worth||0)].filter(Boolean).join(' · '))+'</small><div class="grid" style="margin-top:8px">'+stats.map(x=>'<div><div class="tiny">'+esc(x[0])+'</div><strong>'+esc(x[1])+'</strong></div>').join('')+'</div><small>'+esc('Points spent: '+Number(c.points_spent||0).toLocaleString('en-US')+' · Races: '+Number(c.races_entered||0)+' · Wins: '+Number(c.races_won||0)+' · Win rate: '+wr+'%')+'</small><small>Upgrades ('+parts.length+'): '+esc(parts.map(x=>x.name).join(', ')||'No upgrade names returned')+'</small></div>'}
function racingUpgradeCard(u){return '<div class="item"><div class="row" style="justify-content:space-between"><strong>'+esc(u.name)+'</strong><span class="pill">Class '+esc(u.class_required)+'</span></div><small>'+esc([u.category,u.subcategory,'Upgrade #'+u.id].filter(Boolean).join(' · '))+'</small><small>'+esc(u.description||'')+'</small><small>Cost: '+Number(u.cost?.points||0).toLocaleString('en-US')+' points · '+money(u.cost?.cash||0)+'</small></div>'}
function setRacingView(v){document.querySelectorAll('.racing-view').forEach(x=>x.style.display='none');const el=$('racing'+v[0].toUpperCase()+v.slice(1));if(el)el.style.display='block';if(v==='races')loadRacingRaces();if(v==='my')loadRacingPersonal();if(v==='cars')loadRacingCars();if(v==='tracks')loadRacingTracks()}
function renderRacingAlertStatus(){const p=$('racingAlertPermission'),s=$('racingAlertStatus');if(p)p.textContent=('Notification'in window)?({granted:'Notifications allowed',denied:'Notifications blocked',default:'Permission needed'}[Notification.permission]||'Unavailable'):'Not supported';if(s)s.textContent=alarmMonitorPrefs.enabled===false?'Automatic monitoring is disabled in Alerts → Monitoring.':'Race finish alerts are '+(notificationPrefs.race_finished===false?'disabled':'enabled')+'. Checks run every 30 minutes while open; background delivery depends on browser support.'}
async function loadRacing(force=false){if(!key){$('racingStatus').textContent='Configure your Torn API Key first.';return}$('racingStatus').textContent='Loading all official Racing data…';const jobs=await Promise.all([safe('/user/personalstats',{cat:'racing'}),safe('/user/enlistedcars'),safe('/racing/cars'),safe('/racing/carupgrades'),safe('/racing/tracks'),safe('/user/races',{limit:100}),safe('/user/racingrecords')]),[p,e,c,u,t,h,r]=jobs;racingData.stats=p.personalstats?.racing||p.personalstats||null;racingData.enlistedCars=racingRows(e,'enlistedcars');racingData.cars=racingRows(c,'cars');racingData.upgrades=racingRows(u,'carupgrades');racingData.tracks=racingRows(t,'tracks');racingData.myRaces=racingRows(h,'races');racingData.myRecords=racingRows(r,'racingrecords');const st=racingData.stats||{},entered=racingNum(st.races?.entered),won=racingNum(st.races?.won),earned=racingNum(st.points),skill=racingNum(st.skill),driverClass=earned===null?null:earned>=475?'Class A':earned>=250?'Class B':earned>=100?'Class C':earned>=25?'Class D':'Class E';$('racingSkill').textContent=skill===null?'—':skill.toLocaleString('en-US');$('racingClass').textContent=driverClass||'—';$('racingClassProgress').textContent=earned===null?'Racing points unavailable':earned.toLocaleString('en-US')+' racing points · '+(driverClass==='Class A'?'Maximum class reached':(({'Class E':25,'Class D':100,'Class C':250,'Class B':475}[driverClass]||475)-earned)+' points to next class');$('racingPoints').textContent=earned===null?'—':earned.toLocaleString('en-US');$('racingCarsCount').textContent=e._error?'—':racingData.enlistedCars.length.toLocaleString('en-US');$('racingEntered').textContent=entered===null?'—':entered.toLocaleString('en-US');$('racingWon').textContent=won===null?'—':won.toLocaleString('en-US');$('racingWinRate').textContent=entered>0&&won!==null?(won/entered*100).toFixed(1)+'%':'—';const errs=jobs.map((x,i)=>x._error?['Personal stats','Enlisted cars','Car catalogue','Upgrade catalogue','Tracks','Race history','Personal records'][i]+': '+x._error:null).filter(Boolean);$('racingStatus').textContent='Updated '+new Date().toLocaleTimeString('en-GB')+(errs.length?' · '+errs.length+' API issue(s)':' · All Racing sources loaded');$('racingRecent').innerHTML=h._error?'<div class="notice">'+esc(h._error)+'</div>':racingData.myRaces.length?racingData.myRaces.slice(0,5).map(racingHistoryCard).join(''):'<div class="empty">No personal races returned.</div>';$('racingGarageSummary').innerHTML=e._error?'<div class="notice">'+esc(e._error)+'</div>':racingData.enlistedCars.length?racingData.enlistedCars.slice(0,3).map(x=>'<div class="item"><strong>'+esc(x.car_name||x.car_item_name||('Car #'+x.id))+'</strong><small>Class '+esc(x.class||'—')+' · '+Number(x.points_spent||0)+' points spent · '+Number(x.races_won||0)+' wins</small></div>').join(''):'<div class="empty">No enlisted cars.</div>';if(errs.length)$('racingStatus').title=errs.join('\n');renderRacingAlertStatus()}
async function loadRacingRaces(){const box=$('racingRacesList');if(!box)return;box.innerHTML='<div class="empty">Loading races…</div>';const d=await safe('/racing/races',{cat:$('racingCategory').value,limit:$('racingLimit').value});racingData.races=racingRows(d,'races');box.innerHTML=d._error?'<div class="notice">'+esc(d._error)+'</div>':racingData.races.length?racingData.races.map(racingRaceCard).join(''):'<div class="empty">No races returned for this category.</div>'}
async function loadRacingPersonal(){const box=$('racingMyList');box.innerHTML='<div class="empty">Loading personal history…</div>';const [d,r]=await Promise.all([safe('/user/races',{limit:100}),safe('/user/racingrecords')]);racingData.myRaces=racingRows(d,'races');racingData.myRecords=racingRows(r,'racingrecords');box.innerHTML=d._error?'<div class="notice">'+esc(d._error)+'</div>':racingData.myRaces.length?racingData.myRaces.map(racingHistoryCard).join(''):'<div class="empty">No history available.</div>';$('racingMyRecords').innerHTML=r._error?'<div class="notice">'+esc(r._error)+'</div>':racingData.myRecords.length?racingData.myRecords.map(x=>'<div class="item"><strong>'+esc(x.track?.name||('Track #'+x.track?.id))+'</strong>'+((x.records||[]).map(y=>'<small>'+esc(y.car_name)+' · '+esc(y.lap_time)+' ms</small>').join(''))+'</div>').join(''):'<div class="empty">No personal records available.</div>';$('racingMySummary').textContent=racingData.myRaces.length+' races returned · '+racingData.myRecords.length+' track record groups.'}
async function loadRacingCars(){const box=$('racingCarsList');box.innerHTML='<div class="empty">Loading garage and upgrades…</div>';const [d,u]=await Promise.all([safe('/user/enlistedcars'),safe('/racing/carupgrades')]);racingData.enlistedCars=racingRows(d,'enlistedcars');racingData.upgrades=racingRows(u,'carupgrades');box.innerHTML=d._error?'<div class="notice">'+esc(d._error)+'</div>':racingData.enlistedCars.length?racingData.enlistedCars.map(racingCarCard).join(''):'<div class="empty">No enlisted cars returned. Minimal access is required.</div>';$('racingCarsSummary').textContent=d._error?'Garage unavailable':racingData.enlistedCars.length+' cars · '+racingData.enlistedCars.reduce((n,x)=>n+Number(x.points_spent||0),0).toLocaleString('en-US')+' upgrade points spent.';$('racingUpgradesList').innerHTML=u._error?'<div class="notice">'+esc(u._error)+'</div>':racingData.upgrades.length?racingData.upgrades.map(racingUpgradeCard).join(''):'<div class="empty">No upgrade catalogue returned.</div>'}
async function loadRacingTracks(){if(!racingData.tracks.length){const d=await safe('/racing/tracks');racingData.tracks=racingRows(d,'tracks')}const box=$('racingTracksList');box.innerHTML=racingData.tracks.length?racingData.tracks.map(x=>'<div class="item"><strong>'+esc(x.title||('Track #'+x.id))+'</strong><small>'+esc(x.description||'')+'</small><small>Track ID: '+esc(x.id)+'</small></div>').join(''):'<div class="empty">No tracks available.</div>';const sel=$('racingTrackSelect');if(sel){const old=sel.value;sel.innerHTML=racingData.tracks.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.title||('Track #'+x.id))+'</option>').join('');if(old)sel.value=old;if(racingData.tracks.length)loadRacingRecords()}}
async function loadRacingRecords(){const id=$('racingTrackSelect')?.value;if(!id)return;const d=await safe('/racing/'+encodeURIComponent(id)+'/records',{cat:$('racingRecordClass').value}),rows=racingRows(d,'records');$('racingRecordsList').innerHTML=d._error?'<div class="notice">'+esc(d._error)+'</div>':rows.length?rows.map((x,i)=>'<div class="item"><strong>#'+(i+1)+' · '+esc(x.driver_name)+'</strong><small>'+esc(x.car_item_name)+' · '+Number(x.lap_time).toFixed(3)+'s · Driver ID '+esc(x.driver_id)+'</small></div>').join(''):'<div class="empty">No records for this track and class.</div>'}
async function loadRaceDetails(id){const box=$('raceDetails_'+id);if(!box)return;box.innerHTML='Loading official race results…';const d=await safe('/racing/'+encodeURIComponent(id)+'/race');if(d._error){box.innerHTML='<span class="bad">'+esc(d._error)+'</span>';return}const r=d.race||{},t=racingTrack(r.track_id),rs=(r.results||[]).slice().sort((a,b)=>(a.position??999)-(b.position??999));box.innerHTML='<div class="data-group"><div class="data-row"><span>Track</span><strong>'+esc(t?.title||('Track #'+r.track_id))+'</strong></div><div class="data-row"><span>Status</span><strong>'+esc(racingStatusLabel(r.status))+'</strong></div><div class="data-row"><span>Schedule</span><strong>'+esc(racingTime(r.schedule?.start))+' → '+esc(racingTime(r.schedule?.end))+'</strong></div><div class="data-row"><span>Participants</span><strong>'+esc(r.participants?.current??rs.length)+'</strong></div></div><strong style="display:block;margin-top:8px">Final results</strong>'+(rs.length?rs.map(x=>'<div class="data-row"><span>'+(x.position!=null?'#'+x.position:'—')+' · '+esc(x.car_item_name)+' · '+esc(x.car_class)+'</span><strong>'+esc(x.race_time!=null?Number(x.race_time).toFixed(3)+'s':(x.has_crashed?'Crashed':'—'))+'</strong></div>').join(''):'<div class="empty">Results are not available yet.</div>')}

function loadExternalApis(){Object.entries(externalApis).forEach(([id,value])=>{if($(id))$(id).value=value||''});if(externalApis.customApiName&&externalApis.customApiUrl)$('customApiStatus').textContent='Saved: '+externalApis.customApiName+' · '+externalApis.customApiUrl;const cfg=readJSON('tcc_external_apis',{});if(cfg.yataKey||cfg.weav3rKey){delete cfg.yataKey;delete cfg.weav3rKey;delete cfg.yataUrl;delete cfg.weav3rUrl;localStorage.setItem('tcc_external_apis',JSON.stringify(cfg));}}
renderNotificationSettings();loadAlarmMonitorSettings();refreshTccLogs();renderWarSchedule();startWarReminderChecks();startLootAlarmChecks();renderLootAlarmSettings([]);initTravelCalc();startResourceTimerTicker();
setEventRange(90);
startTravelCountdown();
loadExternalApis();
if(key){$('apiKey').value=key;connect()}else updateModuleStatus();if($('ffKey'))$('ffKey').value=externalApis.ffKey||'';if($('ffStatus'))$('ffStatus').textContent=externalApis.ffKey?'Key FFScouter guardada localmente.':'No FFScouter key configured.';renderWatch();renderTargets();
if('serviceWorker'in navigator)window.addEventListener('load',async()=>{try{const reg=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});await reg.update();await syncBackgroundConfig();await updateBackgroundStatus()}catch(e){console.warn('PWA update check failed',e)}});
