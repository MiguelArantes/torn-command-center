'use strict';
function loadExternalApis(){Object.entries(externalApis).forEach(([id,value])=>{if($(id))$(id).value=value||''});if(externalApis.customApiName&&externalApis.customApiUrl)$('customApiStatus').textContent='Saved: '+externalApis.customApiName+' · '+externalApis.customApiUrl;const cfg=readJSON('tcc_external_apis',{});if(cfg.yataKey||cfg.weav3rKey){delete cfg.yataKey;delete cfg.weav3rKey;delete cfg.yataUrl;delete cfg.weav3rUrl;localStorage.setItem('tcc_external_apis',JSON.stringify(cfg));}}
renderNotificationSettings();loadAlarmMonitorSettings();refreshTccLogs();renderWarSchedule();startWarReminderChecks();startLootAlarmChecks();renderLootAlarmSettings([]);initTravelCalc();startResourceTimerTicker();
setEventRange(90);
startTravelCountdown();
loadExternalApis();
if(key){$('apiKey').value=key;connect()}else{tccAccessGranted=false;document.body.classList.remove('auth-pending');updateModuleStatus();}if($('ffKey'))$('ffKey').value=externalApis.ffKey||'';if($('ffStatus'))$('ffStatus').textContent=externalApis.ffKey?'Key FFScouter guardada localmente.':'No FFScouter key configured.';renderWatch();renderTargets();
if('serviceWorker'in navigator)window.addEventListener('load',async()=>{try{const reg=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});await reg.update();await updateBackgroundStatus()}catch(e){console.warn('PWA update check failed',e)}});

