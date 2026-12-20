'use strict';
async function loadTravel(){if(!key){$('travelData').textContent='Set up your API key first.';return}const d=await safe('/user/travel',{}, {force:true});if(d._error){$('travelData').innerHTML='<span class="bad">'+esc(d._error)+'</span>';return}setTravelSnapshot(d);$('travelData').innerHTML=renderTravel(d)}
const TRAVEL_COUNTRIES={mex:'Mexico',cay:'Cayman Islands',can:'Canada',haw:'Hawaii',uni:'United Kingdom',arg:'Argentina',swi:'Switzerland',jap:'Japan',chi:'China',uae:'United Arab Emirates',sou:'South Africa'};
