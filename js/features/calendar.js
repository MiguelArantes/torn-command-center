'use strict';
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



// Simple seasonal-event earnings tracker. Values are entered by the player and stay local.
const TCC_EVENT_REWARDS_KEY='tcc_event_rewards_v1';
const TCC_REWARD_EVENTS=[
 {id:'easter',name:'Easter Eggs',detail:'Eggs, rewards and item value',icon:'🥚'},
 {id:'seasonal-npcs',name:'Seasonal NPCs',detail:'NPC drops and loot value',icon:'🎭'},
 {id:'christmas-town',name:'Christmas Town',detail:'Globes, items and rewards',icon:'❄️'},
 {id:'black-friday',name:'Black Friday',detail:'Discounts and trading profit',icon:'🛍️'},
 {id:'trick-or-treat',name:'Trick or Treat',detail:'Candy, items and rewards',icon:'👻'}
];
function readEventRewards(){try{const value=JSON.parse(localStorage.getItem(TCC_EVENT_REWARDS_KEY)||'{}');return value&&typeof value==='object'?value:{}}catch{return {}}}
function formatEventMoney(value){return '$'+Math.round(Number(value)||0).toLocaleString('en-US')}
function renderEventRewards(){
 const list=$('eventRewardsList'),totalEl=$('eventRewardsTotal');if(!list||!totalEl)return;
 const values=readEventRewards();
 const total=TCC_REWARD_EVENTS.reduce((sum,event)=>sum+Math.max(0,Number(values[event.id])||0),0);
 totalEl.textContent=formatEventMoney(total);
 list.innerHTML=TCC_REWARD_EVENTS.map(event=>{
  const value=Math.max(0,Number(values[event.id])||0);
  return '<div class="item"><div class="row" style="justify-content:space-between;align-items:center;gap:12px"><div style="min-width:0;flex:1"><strong>'+event.icon+' '+event.name+'</strong><small>'+event.detail+'</small></div><div style="width:118px;flex:0 0 118px"><label for="eventGain_'+event.id+'" style="margin:0 0 4px">Gains ($)</label><input id="eventGain_'+event.id+'" type="number" min="0" step="1" inputmode="numeric" placeholder="0" value="'+(value||'')+'" onchange="saveEventReward(\''+event.id+'\',this.value)" style="padding:8px;font-size:13px;text-align:right"></div></div></div>';
 }).join('');
}
function saveEventReward(id,value){
 if(!TCC_REWARD_EVENTS.some(event=>event.id===id))return;
 const values=readEventRewards(),amount=Number(value);
 if(value===''||!Number.isFinite(amount)||amount<0)delete values[id];else values[id]=Math.round(amount);
 localStorage.setItem(TCC_EVENT_REWARDS_KEY,JSON.stringify(values));
 renderEventRewards();
}
renderEventRewards();
