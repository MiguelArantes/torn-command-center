'use strict';
const API='https://api.torn.com/v2';
let key=localStorage.getItem('tcc_api_key')||'';
let cache={stocks:null,userStocks:null,stockForecasts:{},inventory:[],inventoryRaw:null,bazaar:null,itemmarket:null,publicBazaar:{},marketLoading:{},marketErrors:{},itemCatalog:null,chain:null,faction:null,travel:null,travelStocks:null,travelStockRows:[],bars:null,profile:null,money:null};
let keyRejected=false;
const TCC_BANNED_PLAYER_IDS=new Set(['1169571']);
let tccAccessGranted=false;
const readJSON=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k)||'')}catch{return fallback}};
let local={watchlist:readJSON('tcc_watchlist',[]),targets:readJSON('tcc_targets',[])};
let targetSearchCache={};
const NOTIFICATION_GROUPS=[
 {title:'⚔️ Faction & War',items:[['war_announce','War announced'],['war_48h','War — 48 hours before'],['war_6h','Guerra — 6 hours antes'],['war_1h','Guerra — 1 hour antes'],['war_start','War starts'],['war_attack','Incoming attack / war activity']]},
 {title:'⚡ Player status',items:[['energy_full','Energy full'],['nerve_full','Nerve full'],['happy_full','Happy full'],['life_low','Life below maximum'],['booster_soon','Booster cooldown below threshold'],['cooldown_done','Cooldown completed']]},
 {title:'⛓ Chain & Faction',items:[['chain_end','Chain perto do fim'],['chain_bonus','Bonus / chain milestone'],['faction_event','Event da faction']]},
 {title:'💰 Mercado & Bazaar',items:[['market_price','Market price alert'],['market_opportunity','Oportunidade de compra/venda'],['bazaar_sale','Venda no Bazaar'],['bazaar_change','Bazaar listing change'],['cash_increase','Aumento de Cash on Hand']]},
 {title:'✈️ Travel & Players',items:[['travel_arrival_soon','Travel — arrival approaching'],['travel_return','Travel return'],['travel_stock','Overseas stock / opportunity'],['watchlist_online','Watchlist player online'],['watchlist_change','Followed player update']]},
 {title:'🛡 NPC & Loot',items:[['npc_spawn','NPC available'],['loot_ready','Loot available'],['loot_level','New loot level']]},
 {title:'🏁 Racing',items:[['race_finished','Race finished']]},
 {title:'📜 Torn Events',items:[['torn_event','New event in Torn Event Log']]}
];
let notificationPrefs=Object.assign(Object.fromEntries(NOTIFICATION_GROUPS.flatMap(g=>g.items.map(([id])=>[id,true]))),readJSON('tcc_notification_prefs',{}));
