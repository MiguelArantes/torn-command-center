'use strict';
function refreshConnectionsPage(){const cfg=readJSON('tcc_external_apis',{});for(const id of ['tsUrl','tsKey','ffKey','customApiName','customApiUrl'])if($(id))$(id).value=cfg[id]||'';if($('ffStatus'))$('ffStatus').textContent=cfg.ffKey?'FFScouter key saved locally. It will only be sent when you request an estimate.':'No FFScouter key configured.';if($('customApiStatus'))$('customApiStatus').textContent=cfg.customApiName?'Saved: '+cfg.customApiName+' · '+(cfg.customApiUrl||''):'No custom service configured.';toast('Connection settings reloaded.')}
async function refreshAlertsPage(){renderNotificationSettings();loadAlarmMonitorSettings();renderWarSchedule();renderRacingAlertStatus();await refreshFactionWarSchedule(false,true);toast('Alerts settings refreshed.')}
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

async function checkForAppUpdate(){
 const btn=$('appUpdateBtn'),status=$('appUpdateStatus');
 const setStatus=value=>{if(status)status.textContent=value};
 if(btn){btn.disabled=true;btn.textContent='Checking…'}
 setStatus('Checking the published app version…');
 try{
  const versionResponse=await fetch('./version.json?check='+Date.now(),{cache:'no-store',headers:{'Cache-Control':'no-cache'}});
  if(!versionResponse.ok)throw new Error('Could not read the published version (HTTP '+versionResponse.status+').');
  const published=await versionResponse.json();
  const remoteVersion=String(published.version||'').trim();
  const localVersion=document.querySelector('meta[name="tcc-app-version"]')?.content||'';
  if(!remoteVersion||!localVersion)throw new Error('App version information is missing.');
  if(!('serviceWorker'in navigator)){setStatus('This browser does not support automatic PWA updates.');return}
  const reg=await navigator.serviceWorker.getRegistration('./');
  if(!reg){setStatus('The service worker is not registered. Reopen the app while online and check again.');return}
  let reloading=false;
  const reloadOnControl=()=>{if(reloading)return;reloading=true;setStatus('Update installed. Reloading…');window.location.reload()};
  navigator.serviceWorker.addEventListener('controllerchange',reloadOnControl,{once:true});
  await reg.update();
  const hasUpdate=remoteVersion!==localVersion;
  const activateWorker=async worker=>{
   if(!worker)return false;
   if(worker.state==='installed'){worker.postMessage({type:'SKIP_WAITING'});return true}
   await new Promise(resolve=>{
    const timeout=setTimeout(resolve,15000);
    const changed=()=>{if(worker.state==='installed'||worker.state==='activated'||worker.state==='redundant'){clearTimeout(timeout);worker.removeEventListener('statechange',changed);resolve()}};
    worker.addEventListener('statechange',changed);
    changed();
   });
   if(worker.state==='installed'){worker.postMessage({type:'SKIP_WAITING'});return true}
   return false;
  };
  if(reg.waiting){reg.waiting.postMessage({type:'SKIP_WAITING'});setStatus('A new app version was found. Installing…')}
  else if(reg.installing){setStatus('A new app version was found. Installing…');await activateWorker(reg.installing)}
  else if(hasUpdate){
   setStatus('Version '+remoteVersion+' is published, but the browser has not downloaded its update yet. Check again in a moment.');
   navigator.serviceWorker.removeEventListener('controllerchange',reloadOnControl);
   return;
  }
  if(reloading)return;
  await new Promise(resolve=>setTimeout(resolve,1200));
  if(reloading)return;
  if(reg.waiting||reg.installing){
   setStatus('The update is downloading. Keep the app open for a moment.');
   return;
  }
  if(hasUpdate){
   setStatus('Version '+remoteVersion+' is published. The browser has not activated it yet; close and reopen the app while online.');
   navigator.serviceWorker.removeEventListener('controllerchange',reloadOnControl);
   return;
  }
  setStatus('App is up to date ('+localVersion+').');
  navigator.serviceWorker.removeEventListener('controllerchange',reloadOnControl);
 }catch(e){setStatus('Update check failed: '+(e.message||'connection error'))}
 finally{if(btn){btn.disabled=false;btn.textContent='↻ Check'}}
}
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
