'use strict';
// Генерує items, sitemap, persistence, services і transform-скрипти з опису лінії в бібліотеці.
// Запуск: node scripts/generate.js
const fs = require('fs');
const path = require('path');
const L = require('../openhab/conf/automation/js/node_modules/process-monitor');

const conf = path.join(__dirname, '../openhab/conf');
const ST = L.STATIONS;
const w = (f, text) => fs.writeFileSync(path.join(conf, f), text);

// ------------------------------------------------------------ items
const chartGroups = {
  gChart_OEE_Line: 'OEE лінії: A, P, Q, OEE',
  gChart_OEE_Stations: 'OEE станцій',
  gChart_Queue: 'Черги перед станціями',
  gChart_Util: 'Використання потужності станцій',
  gChart_Score: 'Оцінка вузького місця',
  gChart_Throughput: 'Випуск і пропускна здатність',
  gChart_WIP: 'Незавершене виробництво (WIP)',
  gChart_SPC: 'X̄-карта (Machining)',
  gChart_SPC_R: 'R-карта (Machining)',
  gChart_Defects: 'Рівень браку і межа p-карти',
  gChart_Cpk: 'Cpk процесу Machining',
};
const grp = (...g) => (g.length ? `(${g.join(', ')})` : '');
let it = `// Згенеровано scripts/generate.js. Не редагуйте вручну.
Group gPersist "Items для rrd4j"
`;
for (const [g, label] of Object.entries(chartGroups)) it += `Group ${g} "${label}"\n`;
it += `
// ---- Керування демонстрацією
Switch Demo_ToolDrift     "Демо: дрейф інструмента Machining"  <switch>
Switch Demo_Breakdown     "Демо: аварія Machining"             <switch>
Switch Demo_SlowAssembly  "Демо: сповільнити Assembly"         <switch>
Switch Auto_Maintenance   "Автозаміна інструмента при SPC-сигналі" <switch> (gPersist)
Switch Shift_Reset        "Нова зміна (скинути лічильники)"    <switch>

// ---- Лінія в цілому
String Line_Time          "Симульований час [%s]"              <time>
Number Line_WIP           "WIP, деталей у лінії [%d]"          <flow> (gPersist, gChart_WIP)
Number Line_Throughput    "Випуск придатних [%.1f шт/год]"     <line> (gPersist, gChart_Throughput)
Number Line_Capacity      "Пропускна здатність лінії [%.1f шт/год]" <line> (gPersist, gChart_Throughput)
Number Line_LeadTime      "Час проходження деталі [%.1f хв]"   <time> (gPersist)
Number Line_Good          "Придатних за зміну [%d]"            <line> (gPersist)
Number Line_Scrap         "Брак за зміну [%d]"                 <line> (gPersist)
Number Line_Escapes       "Пропущений контролем брак, симулятор [%d]" <line> (gPersist)
Number Line_DefectRate    "Рівень браку, остання 100 [%.1f %%]" <line> (gPersist, gChart_Defects)
Number Line_DefectLimit   "Верхня межа p-карти [%.1f %%]"      <line> (gPersist, gChart_Defects)
Number Line_A             "Availability лінії [%.1f %%]"       <chart> (gPersist, gChart_OEE_Line)
Number Line_P             "Performance лінії [%.1f %%]"        <chart> (gPersist, gChart_OEE_Line)
Number Line_Q             "Quality лінії (RTY) [%.1f %%]"      <chart> (gPersist, gChart_OEE_Line)
Number Line_OEE           "OEE лінії, вікно 60 хв [%.1f %%]"   <chart> (gPersist, gChart_OEE_Line)
Number Line_OEEShift      "OEE лінії за зміну [%.1f %%]"       <chart> (gPersist)
String Line_OEERating     "Оцінка OEE [JS(rating_label.js):%s]" <chart>
String Line_Bottleneck    "Вузьке місце (динамічне) [%s]"      <flow>
String Line_BottleneckTheory "Вузьке місце (за потужністю) [%s]" <flow>
Number Line_Confidence    "Впевненість визначення [%d %%]"     <flow> (gPersist)
String Line_Alert         "Остання тривога [%s]"               <alarm>
Number Line_AlertCount    "Тривог за сесію [%d]"               <alarm> (gPersist)

// ---- SPC (Machining, критичний розмір, мм)
Number SPC_Value      "Останній вимір [%.3f мм]"        <line> (gPersist)
Number SPC_Xbar       "X̄ підгрупи (n=5) [%.3f мм]"      <line> (gPersist, gChart_SPC)
Number SPC_CL         "Центральна лінія CL [%.3f мм]"   <line> (gPersist, gChart_SPC)
Number SPC_UCL        "UCL [%.3f мм]"                   <line> (gPersist, gChart_SPC)
Number SPC_LCL        "LCL [%.3f мм]"                   <line> (gPersist, gChart_SPC)
Number SPC_Range      "Розмах R підгрупи [%.3f мм]"     <line> (gPersist, gChart_SPC_R)
Number SPC_RCL        "R̄ [%.3f мм]"                     <line> (gPersist, gChart_SPC_R)
Number SPC_RUCL       "UCL розмаху [%.3f мм]"           <line> (gPersist, gChart_SPC_R)
Number SPC_Sigma      "σ процесу (R̄/d2) [%.4f мм]"      <line> (gPersist)
Number SPC_Cp         "Cp [%.2f]"                       <chart> (gPersist)
Number SPC_Cpk        "Cpk [%.2f]"                      <chart> (gPersist, gChart_Cpk)
String SPC_Status     "Стан процесу [JS(status_label.js):%s]" <alarm>
String SPC_Rule       "Порушене правило [%s]"           <alarm>
Number SPC_Violations "Виходів з-під контролю [%d]"     <alarm> (gPersist)
Number SPC_Rejected   "Автовідбраковано калібром за зміну [%d]" <line> (gPersist)

`;
const stF = {
  Status: ['String', 'Статус [JS(status_label.js):%s]', 'switch', []],
  CycleTime: ['Number', 'Час циклу, середній [%.2f хв]', 'time', ['gPersist']],
  Queue: ['Number', 'Черга перед станцією [%d]', 'flow', ['gPersist', 'gChart_Queue']],
  Throughput: ['Number', 'Виготовлено [%.1f шт/год]', 'line', ['gPersist']],
  Utilization: ['Number', 'Використання потужності [%.1f %%]', 'chart', ['gPersist', 'gChart_Util']],
  Starved: ['Number', 'Очікує деталі (starved) [%.1f %%]', 'chart', ['gPersist']],
  Blocked: ['Number', 'Заблокована (blocked) [%.1f %%]', 'chart', ['gPersist']],
  Score: ['Number', 'Оцінка вузького місця [%.2f]', 'flow', ['gPersist', 'gChart_Score']],
  A: ['Number', 'Availability [%.1f %%]', 'chart', ['gPersist']],
  P: ['Number', 'Performance [%.1f %%]', 'chart', ['gPersist']],
  Q: ['Number', 'Quality [%.1f %%]', 'chart', ['gPersist']],
  OEE: ['Number', 'OEE станції [%.1f %%]', 'chart', ['gPersist', 'gChart_OEE_Stations']],
};
for (const s of ST) {
  it += `// ---- Станція: ${s.label} (паспортний цикл ${s.cycle} хв)\n`;
  for (const f of L.STATION_FIELDS) {
    const [type, label, icon, groups] = stF[f];
    it += `${type} St_${s.name}_${f} "${s.label}: ${label}" <${icon}> ${grp(...groups)}\n`;
  }
  it += '\n';
}
w('items/process.items', it);

// ------------------------------------------------------------ sitemap
const stColor = (nm) => `valuecolor=[${nm}=="RUN"="green",${nm}=="STARVED"="gray",${nm}=="BLOCKED"="orange",${nm}=="DOWN"="red",${nm}=="MAINT"="blue"]`;
const chart = (g, p = 'h') => `Chart item=${g} period=${p} refresh=30000 legend=true`;
let sm = `sitemap process label="Industrial Process Monitor" {
    Frame label="Керування і сценарії" {
        Text item=Line_Time
        Switch item=Demo_ToolDrift mappings=[ON="Запустити дрейф"]
        Switch item=Demo_Breakdown mappings=[ON="Аварія Machining"]
        Switch item=Demo_SlowAssembly
        Switch item=Auto_Maintenance
        Switch item=Shift_Reset mappings=[ON="Нова зміна"]
    }
    Frame label="Тривоги" {
        Text item=Line_Alert icon="alarm"
        Text item=Line_AlertCount
    }
    Frame label="Лінія: ключові показники" {
        Text item=Line_OEE valuecolor=[>=85="green",>=65="orange",<65="red"]
        Text item=Line_OEERating
        Text item=Line_Throughput
        Text item=Line_WIP
        Text item=Line_Bottleneck icon="flow"
        Text item=SPC_Status ${stColor('SPC_Status').replace(/"RUN"/, '"IN_CONTROL"').replace(/"DOWN"/, '"OUT_OF_CONTROL"')}
    }
    Frame label="Станції лінії (натисніть для деталей)" {
`;
for (const s of ST) sm += `        Text item=St_${s.name}_Status ${stColor(`St_${s.name}_Status`)} {
            Frame label="Потік і цикл" {
                Text item=St_${s.name}_CycleTime
                Text item=St_${s.name}_Queue
                Text item=St_${s.name}_Throughput
                Text item=St_${s.name}_Utilization
            }
            Frame label="Простої" {
                Text item=St_${s.name}_Starved
                Text item=St_${s.name}_Blocked
                Text item=St_${s.name}_Score
            }
            Frame label="OEE станції" {
                Text item=St_${s.name}_A
                Text item=St_${s.name}_P
                Text item=St_${s.name}_Q
                Text item=St_${s.name}_OEE valuecolor=[>=85="green",>=65="orange",<65="red"]
            }
        }
`;
sm += `    }
    Frame label="Дашборди" {
        Text label="OEE" icon="chart" {
            Frame label="Складові OEE лінії" {
                Text item=Line_A
                Text item=Line_P
                Text item=Line_Q
                Text item=Line_OEE valuecolor=[>=85="green",>=65="orange",<65="red"]
                Text item=Line_OEEShift
                Text item=Line_OEERating
            }
            Frame label="Графіки" {
                ${chart('gChart_OEE_Line')}
                ${chart('gChart_OEE_Line', '4h')}
                ${chart('gChart_OEE_Stations')}
            }
        }
        Text label="Вузьке місце і пропускна здатність" icon="flow" {
            Frame label="Визначення" {
                Text item=Line_Bottleneck
                Text item=Line_BottleneckTheory
                Text item=Line_Confidence
                Text item=Line_Throughput
                Text item=Line_Capacity
                Text item=Line_WIP
                Text item=Line_LeadTime
            }
            Frame label="Графіки" {
                ${chart('gChart_Queue')}
                ${chart('gChart_Util')}
                ${chart('gChart_Score')}
                ${chart('gChart_Throughput')}
                ${chart('gChart_WIP')}
            }
        }
        Text label="Якість і SPC" icon="line" {
            Frame label="Machining: X̄–R карта" {
                Text item=SPC_Status ${stColor('SPC_Status').replace(/"RUN"/, '"IN_CONTROL"').replace(/"DOWN"/, '"OUT_OF_CONTROL"')}
                Text item=SPC_Rule
                Text item=SPC_Violations
                Text item=SPC_Value
                Text item=SPC_Xbar
                Text item=SPC_Range
                Text item=SPC_CL
                Text item=SPC_UCL
                Text item=SPC_LCL
            }
            Frame label="Придатність процесу" {
                Text item=SPC_Sigma
                Text item=SPC_Cp
                Text item=SPC_Cpk valuecolor=[>=1.33="green",>=1.0="orange",<1.0="red"]
            }
            Frame label="Брак" {
                Text item=Line_DefectRate
                Text item=Line_DefectLimit
                Text item=SPC_Rejected
                Text item=Line_Scrap
                Text item=Line_Escapes
            }
            Frame label="Графіки" {
                ${chart('gChart_SPC')}
                ${chart('gChart_SPC_R')}
                ${chart('gChart_Defects')}
                ${chart('gChart_Cpk')}
            }
        }
    }
}
`;
w('sitemaps/process.sitemap', sm);

// ------------------------------------------------------------ persistence, services, transform
w('persistence/rrd4j.persist', `Strategies {
    everyMinute : "0 * * * * ?"
}
Items {
    gPersist* : strategy = everyChange, everyMinute, restoreOnStartup
}
`);
w('services/addons.cfg', `package = minimal
ui = basic
persistence = rrd4j
transformation = javascript
automation = jsscripting
`);
w('services/runtime.cfg', 'org.openhab.persistence:default=rrd4j\n');
w('transform/status_label.js', `// Transform service: код стану -> підпис
(function (i) {
  var m = {
    RUN: '▶ працює', STARVED: '⏸ очікує деталі', BLOCKED: '⏹ заблокована', DOWN: '⚠ аварія', MAINT: '🔧 обслуговування',
    IN_CONTROL: '✔ під контролем', OUT_OF_CONTROL: '✖ поза контролем'
  };
  return m[String(i).trim()] || String(i);
})(input)
`);
w('transform/rating_label.js', `// Transform service: клас OEE -> підпис (World class >= 85 %, добре >= 70 %, задовільно >= 55 %)
(function (i) {
  var m = { WORLD: 'світовий рівень (≥ 85 %)', GOOD: 'добре (70–85 %)', FAIR: 'задовільно (55–70 %)', LOW: 'низький (< 55 %)' };
  return m[String(i).trim()] || String(i);
})(input)
`);
const count = (re) => (it.match(re) || []).length;
console.log(`items: ${count(/^(Number|String|Switch) /gm)}, sitemap: ${sm.split('\n').length} рядків`);
