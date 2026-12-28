'use strict';
let mugStatsLoaded=false;
let mugStatsLoading=false;
function mugCompact(value){
 const n=Number(value);
 if(!Number.isFinite(n))return '—';
 const abs=Math.abs(n);
 const units=[{limit:1e12,suffix:'T'},{limit:1e9,suffix:'B'},{limit:1e6,suffix:'M'},{limit:1e3,suffix:'K'}];
 const unit=units.find(x=>abs>=x.limit);
 if(!unit)return Math.round(n).toLocaleString('en-US');
 const scaled=n/unit.limit;
 let formatted=scaled.toFixed(scaled>=100?0:scaled>=10?1:2);
 formatted=formatted.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
 return formatted+unit.suffix;
}
function mugMoney(value){
 const compact=mugCompact(value);
 return compact==='—'?compact:'$'+compact;
}
async function loadMugStats(force=false){
 const box=$('mugStats');
 if(!box||mugStatsLoading||(!force&&mugStatsLoaded))return;
 if(!key){box.innerHTML='<div class="empty">Connect your Torn API key to load your Mug statistics.</div>';return}
 mugStatsLoading=true;
 box.innerHTML='<div class="empty">Loading Mug statistics…</div>';
 const userId=cache.profile?.id;
 if(!userId){mugStatsLoading=false;box.innerHTML='<div class="empty bad">Could not identify your Torn player ID. Refresh the dashboard and try again.</div>';return}
 const d=await safe('/user/'+encodeURIComponent(userId)+'/personalstats',{cat:'all'},{force});
 mugStatsLoading=false;
 if(d._error){box.innerHTML='<div class="empty bad">'+esc(d._error)+'</div>';return}
 const root=d.personalstats||d.personal_stats||d.stats||d;
 const attacking=root.attacking||root;
 const networth=attacking.networth||root.networth||{};
 const total=networth.money_mugged??attacking.moneymugged??root.moneymugged??attacking.money_mugged;
 const best=networth.largest_mug??attacking.largestmug??attacking.largest_mug??root.largestmug??root.largest_mug;
 const hasTotal=total!==undefined&&total!==null;
 const hasBest=best!==undefined&&best!==null;
 const mugCount=attacking.mugs??attacking.mugged??attacking.attacks_mugged??root.mugs??root.mugged??root.attacks_mugged;
 const hasCount=mugCount!==undefined&&mugCount!==null&&Number(mugCount)>0;
 const average=hasCount&&hasTotal?Number(total)/Number(mugCount):null;
 const bestText=hasBest?mugMoney(best):'—';
 const totalText=hasTotal?mugMoney(total):'—';
 const countText=hasCount?mugCompact(mugCount):'—';
 const averageText=average!==null&&Number.isFinite(average)?mugMoney(average):'—';
 box.innerHTML='<div class="data-tile"><div class="klabel">Best Mug</div><div class="kpi">'+bestText+'</div></div><div class="data-tile"><div class="klabel">Total Mugged</div><div class="kpi">'+totalText+'</div></div><div class="data-tile"><div class="klabel">Mugs</div><div class="kpi">'+countText+'</div></div><div class="data-tile"><div class="klabel">Average per Mug</div><div class="kpi">'+averageText+'</div></div>';
 mugStatsLoaded=hasTotal||hasBest||hasCount;
}

let bountyStatsLoaded=false;
let bountyStatsLoading=false;
async function loadBountyStats(force=false){
 const box=$('bountyStats');
 if(!box||bountyStatsLoading||(!force&&bountyStatsLoaded))return;
 if(!key)return;
 const userId=cache.profile?.id;
 if(!userId)return;
 bountyStatsLoading=true;
 box.innerHTML='<div class="empty">Loading Bounty statistics…</div>';
 const d=await safe('/user/'+encodeURIComponent(userId)+'/personalstats',{cat:'bounties'},{force});
 bountyStatsLoading=false;
 if(d._error){box.innerHTML='<div class="empty bad">'+esc(d._error)+'</div>';return}
 const root=d.personalstats||d.personal_stats||d.stats||d;
 const b=root.bounties||root;
 const collected=b.collected?.amount??b.bountiescollected??b.bounties_collected;
 const rewarded=b.collected?.value??b.totalbountyreward??b.total_bounty_reward;
 const count=collected==null?null:Number(collected);
 const money=rewarded==null?null:Number(rewarded);
 const average=count>0&&money!=null?money/count:null;
 box.innerHTML='<div class="data-tile"><div class="klabel">Collected</div><div class="kpi">'+(count==null?'—':mugCompact(count))+'</div></div><div class="data-tile"><div class="klabel">Money rewarded</div><div class="kpi">'+(money==null?'—':mugMoney(money))+'</div></div><div class="data-tile"><div class="klabel">Average</div><div class="kpi">'+(average==null||!Number.isFinite(average)?'—':mugMoney(average))+'</div></div>';
 bountyStatsLoaded=count!=null||money!=null;
}

let bountyTargetsLoading=false;
let bountyTargetsLoaded=false;
function bountyRows(data){const root=data?.bounties??data?.data?.bounties??data?.data??data;if(Array.isArray(root))return root;if(root&&typeof root==='object')return Object.values(root).filter(x=>x&&typeof x==='object');return []}
async function loadBountyTargets(force=false){
 const box=$('bountyTargets');if(!box||bountyTargetsLoading||(!force&&bountyTargetsLoaded))return;
 if(!key){box.innerHTML='<div class="empty">Connect your Torn API key to load bounty targets.</div>';return}
 const list=local.targets.filter(t=>Number(t.bounty)>0);
 const count=$('bountyTargetCount');if(count)count.textContent=String(list.length);
 if(!list.length){box.innerHTML='<div class="empty">No Bounty targets to monitor.</div>';bountyTargetsLoaded=true;return}
 bountyTargetsLoading=true;box.innerHTML='<div class="empty">Checking active bounties…</div>';
 let next=0,failed=0;
 const workers=Array.from({length:Math.min(3,list.length)},async()=>{while(next<list.length){const t=list[next++];const d=await safe('/user/'+encodeURIComponent(t.id)+'/bounties',{}, {force});if(d._error){t.bountyError=d._error;delete t.bountyChecked;failed++}else{t.bounties=bountyRows(d);t.bountyChecked=Date.now();delete t.bountyError}saveTargets()}});
 await Promise.all(workers);bountyTargetsLoading=false;bountyTargetsLoaded=true;
 box.innerHTML=list.map(t=>targetCard(t,'bounty')+bountyTargetSummary(t)).join('');
 if(failed)toast(failed+' bounty lookups unavailable.');
}
async function refreshBountyView(){bountyStatsLoaded=false;await Promise.all([loadBountyStats(true),loadBountyTargets(true)])}
let targetSelections={mug:false,war:false,bounty:false};
function toggleTargetType(type){if(!Object.prototype.hasOwnProperty.call(targetSelections,type))return;targetSelections[type]=!targetSelections[type];const id={mug:'targetMugBtn',war:'targetWarBtn',bounty:'targetBountyBtn'}[type];const button=$(id);if(button){button.classList.toggle('primary',targetSelections[type]);button.setAttribute('aria-pressed',String(targetSelections[type]))}}
function setTargetSelections(values={}){targetSelections={mug:Number(values.mug)>0,war:Number(values.war)>0,bounty:Number(values.bounty)>0};for(const type of ['mug','war','bounty']){const id={mug:'targetMugBtn',war:'targetWarBtn',bounty:'targetBountyBtn'}[type];const button=$(id);if(button){button.classList.toggle('primary',targetSelections[type]);button.setAttribute('aria-pressed',String(targetSelections[type]))}}}
async function searchTargets(){const name=$('targetSearchName').value.trim();if(name.length<2){toast('Enter at least 2 characters of the name.');return}if(!key){toast('Set up your API key first.');return}$('targetSearchResults').innerHTML='<div class="empty">Searching…</div>';const d=await safe('/user/search',{name});if(d._error){$('targetSearchResults').innerHTML='<div class="bad">'+esc(d._error)+'</div>';return}const rows=first(d,['users','data.users','results','data'])||[];const list=Array.isArray(rows)?rows:[];targetSearchCache={};list.forEach(u=>{const id=String(u.id??u.player_id??'');if(/^\d+$/.test(id))targetSearchCache[id]=String(u.name||'')});$('targetSearchResults').innerHTML=list.length?list.map(u=>`<div class="item row"><div style="flex:1"><strong>${esc(u.name||'Player')}</strong><small>ID ${esc(u.id??u.player_id??'—')} · Level ${esc(u.level??'—')} · ${esc(u.status?.description||u.status||'Status not provided')}</small></div><button onclick="prepareTarget('${esc(u.id??u.player_id??'')}')">Adicionar</button></div>`).join(''):'<div class="empty">Sem resultados. Confirma o nome ou tenta uma pesquisa mais curta.</div>'+renderObject(d)}
function prepareTarget(id){if(!/^\d+$/.test(String(id))){toast('The result does not have a valid ID.');return}$('targetId').value=String(id);$('targetName').value=targetSearchCache[String(id)]||'';$('targetMug').value='0';$('targetWar').value='0';toast('Player added to the form. Choose priorities and save.')}
function saveTargets(){saveLocal('tcc_targets',local.targets)}
function clearTargetForm(){['targetId','targetName','targetStats','targetSource','targetNotes'].forEach(id=>$(id).value='');setTargetSelections()}
async function addTarget(){const id=$('targetId').value.trim();if(!/^\d+$/.test(id)){toast('Enter a numeric Player ID.');return}const mugPriority=targetSelections.mug?1:0,warPriority=targetSelections.war?1:0,bountyPriority=targetSelections.bounty?1:0;if(mugPriority<=0&&warPriority<=0&&bountyPriority<=0){toast('Choose Mug, War or Bounty.');return}let t=local.targets.find(x=>String(x.id)===id);if(!t&&local.targets.length>=25){toast('Maximum of 25 followed players reached across Mug, War and Bounty.');return}if(!t){t={id,created:new Date().toISOString()};local.targets.push(t)}t.id=id;t.name=$('targetName').value.trim()||t.name||'';t.mug=mugPriority;t.war=warPriority;t.bounty=bountyPriority;t.stats=$('targetStats').value.trim()||t.stats||'';t.source=$('targetSource').value.trim()||t.source||'';t.notes=$('targetNotes').value.trim()||t.notes||'';t.updated=new Date().toISOString();saveTargets();clearTargetForm();renderTargets();const status=$('targetIntelStatus');if(status)status.textContent='Player '+id+' saved · loading public profile…';toast('Target added.');if(key){const d=await safe('/user/'+encodeURIComponent(id)+'/profile');if(!d._error){const p=d.profile||d;t.name=p.name||t.name;t.intel={...(t.intel||{}),level:p.level,rank:p.rank,age:p.age,status:p.status||{},last_action:p.last_action||{},faction:p.faction||null,life:p.life||null,checked:Date.now()};t.publicProfile={...(t.publicProfile||{}),profile:p,checked:Date.now()};delete t.intelError;saveTargets();renderTargets();if(status)status.textContent='Player '+(t.name||id)+' added · profile saved.'}else{t.intelError=d._error;saveTargets();renderTargets();if(status)status.textContent='Player '+id+' saved; public profile unavailable.'}}}
function targetCountryFromStatus(status){const state=String(status?.state||'').toLowerCase(),description=String(status?.description||'').trim();if(state==='traveling'){const match=description.match(/\bto\s+(.+)$/i);return match?match[1].trim():'—'}if(state==='abroad'){const match=description.match(/\b(?:in|at)\s+(.+)$/i);return match?match[1].trim():'—'}return 'Torn'}
function targetCard(t,kind){const score=kind==='mug'?t.mug:t.war,ix=t.intel||{},st=ix.status||{},onlineStatus=ix.last_action?.status||'Unknown',playerStatus=st.state||st.description||'Unknown',country=targetCountryFromStatus(st),last=ix.last_action?.relative||'—',pp=t.publicProfile||{},p=pp.profile||{},spy=t.spy?.stats||{},spyTotal=spy.Total??spy.total??null,ffTotal=t.stats||null,statsTotal=spyTotal??ffTotal,statsSource=spyTotal!=null?'TornStats Spy':ffTotal!=null?(t.source||'FFScouter'):'Not available',faction=ix.faction?.name||pp.faction?.name||p.faction?.name||'Not available';const mugSummary=kind==='mug'?'<div class="item" style="margin:8px 0;background:var(--panel2)"><div class="row" style="justify-content:space-between"><strong>'+esc(t.name||p.name||'Player '+t.id)+'</strong><span class="pill">MUG</span></div>'+targetDetailRow('Total Battle Stats',statsTotal!=null?Number(statsTotal).toLocaleString('en-GB')+' · '+statsSource:'Not available')+targetDetailRow('Player ID',t.id)+'</div>':'';const warSummary=(kind==='war'||kind==='bounty')?'<div class="item" style="margin:8px 0;background:var(--panel2)"><strong>War Intelligence</strong>'+targetDetailRow('Faction',faction)+targetDetailRow('Strength',spy.Strength??spy.strength??'Not available')+targetDetailRow('Defense',spy.Defense??spy.defense??'Not available')+targetDetailRow('Speed',spy.Speed??spy.speed??'Not available')+targetDetailRow('Dexterity',spy.Dexterity??spy.dexterity??'Not available')+targetDetailRow('Total Battle Stats',statsTotal!=null?Number(statsTotal).toLocaleString('en-GB')+' · '+statsSource:'Not available')+'</div>':'';return `<div class="item"><div class="row"><div style="flex:1"><strong><a href="https://www.torn.com/profiles.php?XID=${encodeURIComponent(t.id)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline;text-decoration-color:var(--accent)">${esc(t.name||p.name||'Player '+t.id)} ↗</a></strong><small>ID ${esc(t.id)} · Prioridade ${score?score+'/5':'unranked'} · Level ${esc(ix.level??p.level??'—')}</small></div><span class="pill">${kind==='mug'?'MUG':kind==='bounty'?'BOUNTY':'WAR'}</span></div>${mugSummary}${warSummary}<div class="row" style="justify-content:space-between;gap:8px;margin:5px 0"><small>Online Status: <strong>${esc(onlineStatus)}</strong></small><span class="pill">${esc(playerStatus)}</span></div><small>Country: ${esc(country)} · Last action: ${esc(last)} · Faction: ${esc(faction)}</small>${ix.checked?'<div class="tiny">Updated: '+esc(new Date(ix.checked).toLocaleString('en-GB'))+'</div>':''}${t.notes?`<small>${esc(t.notes)}</small><br>`:''}<div class="toolbar"><button onclick="loadTargetDetails('${esc(t.id)}')">Public Details</button><button onclick="loadFFEstimate('${esc(t.id)}')">FFScouter</button><button onclick="loadTornStatsSpy('${esc(t.id)}')">TornStats Spy</button><button onclick="showLoadoutInfo('${esc(t.id)}')">Equipment / Loadout</button><button onclick="editTarget('${esc(t.id)}')">Edit</button><button onclick="deleteTarget('${esc(t.id)}')">Unfollow</button></div><div id="targetDetails_${esc(t.id)}" class="target-details" style="display:none;margin-top:10px"></div><div id="targetFF_${esc(t.id)}" class="target-details" style="margin-top:10px"></div><div id="targetSpy_${esc(t.id)}" class="target-details" style="margin-top:10px"></div><div id="targetLoadout_${esc(t.id)}" class="target-details" style="margin-top:10px"></div></div>`}
