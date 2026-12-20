'use strict';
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
