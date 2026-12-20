'use strict';
function startLootAlarmChecks(){if(lootAlarmTimer)clearInterval(lootAlarmTimer);checkLootAlarms();lootAlarmTimer=setInterval(checkLootAlarms,15000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkLootAlarms()})}

