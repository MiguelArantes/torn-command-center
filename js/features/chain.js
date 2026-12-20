'use strict';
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
