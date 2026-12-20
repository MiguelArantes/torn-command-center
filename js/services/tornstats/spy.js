'use strict';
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
