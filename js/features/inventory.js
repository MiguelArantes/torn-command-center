'use strict';
const INVENTORY_CATEGORIES=['Primary','Secondary','Melee','Temporary','Defensive','Medical','Drugs','Candy','Alcohol','Boosters'];
async function fetchAllInventory(freshTimestamp,options={}){
 // Torn v2 uses its own singular category names. The category displayed
 // in the interface is normalized separately so that 'Drugs'/'Boosters' are not sent.
 const categories=[['Primary','Primary'],['Secondary','Secondary'],['Melee','Melee'],['Temporary','Temporary'],['Defensive','Defensive'],['Medical','Medical'],['Drug','Drugs'],['Candy','Candy'],['Alcohol','Alcohol'],['Energy Drink','Boosters'],['Booster','Boosters']];
 const rows=[],errors=[];
 for(const [apiCat,uiCat] of categories){let offset=0,guard=0;while(guard++<20){const d=await safe('/user/inventory',{cat:apiCat,limit:100,offset,timestamp:freshTimestamp},options);if(d._error){errors.push(apiCat+': '+d._error);break;}const page=flattenRows(getDataRoot(d));page.forEach(x=>{x._category=uiCat;x._apiCategory=apiCat});rows.push(...page);if(page.length<100)break;offset+=100;}}
 const unique=new Map();rows.forEach(x=>{const k=(x.uid!=null?'uid:'+x.uid:'cat:'+x._category+':'+itemId(x)+':'+JSON.stringify(x));if(!unique.has(k))unique.set(k,x)});
 return {rows:[...unique.values()],errors};
}

function inferInventoryCategory(x,id){
 const known=cache.itemCategories?.[id];if(known)return known;
 const n=String(itemName(x,id)).toLowerCase();
 if(n.startsWith('can of ')||n.includes('energy drink'))return 'Boosters';
 if(n.startsWith('bottle of ')||n.includes('beer')||n.includes('wine')||n.includes('tequila'))return 'Alcohol';
 if(/xanax|ecstasy|cannabis|marijuana|heroin|opium|lsd|shrooms|ketamine|speed|pcp|vicodin|cocaine|methamphetamine/.test(n))return 'Drugs';
 if(/first aid|morphine|blood bag|medical|neumune|ipecac/.test(n))return 'Medical';
 if(/candy|chocolate|sweet/.test(n))return 'Candy';
 return x?._category||'Other';
}
async function loadInventory(force=false){
 if(!key){$('inventoryData').innerHTML='<div class="empty">Set up your API key first.</div>';return}
 $('inventoryData').innerHTML='<div class="empty">Loading full inventory…</div>';
 const freshTimestamp=Math.floor(Date.now()/1000);
 const opts=force?{force:true}:{};
 const [inventory,b,catalog]=await Promise.all([fetchAllInventory(freshTimestamp,opts),loadOwnBazaarData(force),force||!cache.itemCatalog?safe('/torn/items',{},opts):Promise.resolve(cache.itemCatalog)]);
 if(!catalog._error){cache.itemCatalog=catalog;cache.itemNames=buildItemNames(catalog)}
 const rows=inventory.rows.map(x=>{const id=itemId(x);return {...x,_category:inferInventoryCategory(x,id)}});
 if(!rows.length&&inventory.errors.length){$('inventoryData').innerHTML='<div class="bad">Could not load inventory: '+esc(inventory.errors.join(' · '))+'</div>';return}
 cache.inventoryRaw={data:rows,errors:inventory.errors,fetchedAt:new Date().toISOString(),cacheBypassTimestamp:freshTimestamp,request:'GET /user/inventory without a category filter (all categories)'};cache.inventory=rows;cache.bazaar=b;
 cache.itemNames=cache.itemNames||{};cache.inventoryErrors=inventory.errors;
 renderInventory();
}
async function loadInventoryMarket(id){
 const keyId=String(id);cache.marketLoading[keyId]=true;delete cache.marketErrors[keyId];renderInventory();
 try{await fetchWeav3rMarket(id,true);}
 catch(e){cache.marketErrors[keyId]=e.message||'Could not query the market.';}
 finally{delete cache.marketLoading[keyId];renderInventory();}
}
function renderInventory(){
 const q=$('invFilter').value.trim().toLowerCase(),cat=$('invCategory')?.value||'',raw=inventoryRows(),onSale=ownBazaarRows();
 const names=cache.itemNames||buildItemNames(cache.itemCatalog||{});cache.itemNames=names;
 const inventoryById={},bazaarById={},rowNames={};
 raw.forEach(x=>{const id=itemId(x);if(!id)return;inventoryById[id]=(inventoryById[id]||0)+itemQty(x);const n=itemName(x,id);if(!/^Item #/.test(n))rowNames[id]=n});
 onSale.forEach(x=>{const id=itemId(x);if(!id)return;bazaarById[id]=(bazaarById[id]||0)+itemQty(x);const n=itemName(x,id);if(!/^Item #/.test(n))rowNames[id]=n});
 const ids=new Set([...Object.keys(inventoryById),...Object.keys(bazaarById)]);
 const rows=[...ids].map(id=>({id:Number(id),name:rowNames[id]||names[id]||'Item #'+id,held:inventoryById[id]||0,sale:bazaarById[id]||0,total:(inventoryById[id]||0)+(bazaarById[id]||0),category:cache.itemCategories?.[id]||inferInventoryCategory([...raw,...onSale].find(x=>itemId(x)===Number(id)),Number(id))})).filter(x=>(!cat||x.category===cat)&&(!q||(x.name+' '+x.id).toLowerCase().includes(q))).sort((a,b)=>a.name.localeCompare(b.name));
 const inventoryUnits=Object.values(inventoryById).reduce((a,b)=>a+b,0),listedUnits=Object.values(bazaarById).reduce((a,b)=>a+b,0),ownedUnits=inventoryUnits+listedUnits;
 const complete=!!cache.bazaar&&!cache.bazaar._error&&!cache.bazaar._fallbackError&&!(cache.inventoryErrors?.length),summary=`<div class="data-panel"><div class="data-tile"><div class="data-icon">🎒</div><div class="data-label">In Inventory</div><div class="data-value">${inventoryUnits.toLocaleString('en-GB')}</div></div><div class="data-tile"><div class="data-icon">🏷️</div><div class="data-label">Listed in Bazaar</div><div class="data-value">${cache.bazaar?(!cache.bazaar._error&&!cache.bazaar._fallbackError?listedUnits.toLocaleString('en-GB'):'—'):'—'}</div></div><div class="data-tile"><div class="data-icon">📦</div><div class="data-label">Stock total teu</div><div class="data-value">${complete?ownedUnits.toLocaleString('en-GB'):'—'}</div><div class="data-hint">${complete?'Inventory + Bazaar':'Dados incompletos — confirma os avisos'}</div></div></div>`;
 const cards=rows.map(x=>{
 const market=cache.publicBazaar?.[String(x.id)],marketRows=(market?.data?.listings||[]).filter(r=>!r.sponsored).map(r=>({price:Number(r.price),qty:Number(r.quantity)||0})).filter(r=>Number.isFinite(r.price)&&r.price>=0);
 const marketFloor=marketRows.length?Math.min(...marketRows.map(r=>r.price)):null,marketUnits=marketRows.reduce((n,r)=>n+r.qty,0);
 const ownPrices=onSale.filter(r=>itemId(r)===x.id).map(itemPrice).filter(p=>p!==null),ownFloor=ownPrices.length?Math.min(...ownPrices):null;
 const diff=ownFloor!==null&&marketFloor!==null?ownFloor-marketFloor:null,loading=!!cache.marketLoading?.[String(x.id)],marketError=cache.marketErrors?.[String(x.id)];
 const marketInfo=market?.data?marketRows.length?`<div class="tiny" style="margin-top:7px">TornW3B · ${marketRows.length} listings · ${marketUnits.toLocaleString('en-GB')} units · lowest ${money(marketFloor)}${ownFloor!==null?' · your lowest price '+money(ownFloor):''}${diff!==null?' · '+(diff>0?'above '+money(diff):diff<0?'below '+money(-diff):'equal to the lowest'):''} · ${new Date(market.fetchedAt).toLocaleTimeString('en-GB')}</div>`:'<div class="tiny" style="margin-top:7px">TornW3B: no public listings available · '+new Date(market.fetchedAt).toLocaleTimeString('en-GB')+'</div>':marketError?`<div class="tiny bad" style="margin-top:7px">${esc(marketError)}</div>`:'';
 return `<div class="inv-row"><div class="inv-main"><div class="inv-name">${esc(x.name)}</div><div class="inv-id">Item ID ${x.id}</div>${marketInfo}<div style="margin-top:6px"><button class="secondary" onclick="loadInventoryMarket(${x.id})" ${loading?'disabled':''}>${loading?'Checking…':market?.data?'Refresh Market':'Search Market'}</button></div></div><div class="inv-counts"><div class="inv-count"><strong>${x.held.toLocaleString('en-GB')}</strong><span class="inv-count-label">Inventory</span></div><div class="inv-count"><strong>${x.sale.toLocaleString('en-GB')}</strong><span class="inv-count-label">Bazaar</span></div><div class="inv-count total"><strong>${x.total.toLocaleString('en-GB')}</strong><span class="inv-count-label">Total</span></div></div></div>`;
 }).join('');
 const status=`<div class="tiny">Inventory checked at ${cache.inventoryRaw?.fetchedAt?new Date(cache.inventoryRaw.fetchedAt).toLocaleTimeString('en-GB'): '—'} (uncached request) · ${raw.length} inventory rows (global paginated query) · ${onSale.length} your listings recognised in Bazaar · ${ids.size} item types · public prices queried on demand (TornW3B)${cache.inventoryErrors?.length?' · Warnings: '+esc(cache.inventoryErrors.join(' | ')):''}${cache.bazaar?(cache.bazaar._error||cache.bazaar._fallbackError)?' · Bazaar: '+esc(cache.bazaar._error||cache.bazaar._fallbackError):'':''}</div>`;
 $('inventoryData').innerHTML=summary+status+(cards?`<div class="inv-list">${cards}</div>`:'<div class="empty">No items found for this filter.</div>')+`<details class="data-debug"><summary>Diagnostics (API responses)</summary><div class="tiny">If the numbers do not match, open this section and send me the contents so I can adapt to the exact format.</div><pre>INVENTORY\n${esc(JSON.stringify(cache.inventoryRaw,null,2))}\n\nBAZAAR\n${esc(JSON.stringify(cache.bazaar,null,2))}</pre></details>`;
}

let factionChainTimer=null,factionAttackRows=[],factionInfoLoadedAt=0,completedChainsLoadedAt=0,chainAlertTimer=null,chainWatchBusy=false;
let chainWatchEnabled=localStorage.getItem('tcc_chain_watch_enabled')==='1';
let chainWatchIntervals=JSON.parse(localStorage.getItem('tcc_chain_watch_intervals')||'{"30":true,"60":false,"120":false}');
[30,60,120].forEach(v=>{chainWatchIntervals[String(v)]=!!chainWatchIntervals[String(v)]});
