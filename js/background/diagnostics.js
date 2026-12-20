'use strict';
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

