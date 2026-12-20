'use strict';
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

