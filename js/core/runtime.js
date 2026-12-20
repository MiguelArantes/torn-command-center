'use strict';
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
