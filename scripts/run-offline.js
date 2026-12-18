'use strict';
// Офлайн-прогін тієї самої бібліотеки: 8-годинна зміна зі сценаріями + статистика надійності.
// Пише docs/results/results.json і RESULTS.md. Запуск: node scripts/run-offline.js
const fs = require('fs');
const path = require('path');
const L = require('../openhab/conf/automation/js/node_modules/process-monitor');
const out = path.join(__dirname, '../docs/results');
const f = (x, d = 1) => Number(x).toFixed(d);
const pc = (x, d = 1) => f(x * 100, d);
const ST = L.STATIONS;
const STEP = L.CONFIG.ticksPerStep * L.CONFIG.dt; // 1 оновлення (5 с) = 2 симульовані хвилини

// ---------------- сценарій зміни (seed 2024): 0:00 старт; 2:00 дрейф; 4:30 Assembly ×1.7; 6:30 Assembly норма; 7:00 аварія Machining 30 хв
const seed = 2024;
const m = L.createMonitor({ seed, randomDrift: false }).warmup();
const series = [], events = [], alerts = [];
const marks = { drift: 120, slow: 270, normal: 390, breakdown: 420 };
let before = null;
for (let k = 0; k < 480 / STEP; k++) {
  const min = k * STEP;
  if (min === marks.drift) m.applyControls({ drift: true });
  if (min === marks.slow) m.applyControls({ slowAssembly: true });
  if (min === marks.normal) m.applyControls({ slowAssembly: false });
  if (min === marks.breakdown) m.line.triggerBreakdown(1, 30);
  const r = m.update();
  for (const a of r.alerts) alerts.push({ min, ...a });
  if (min === 100) before = r;
  series.push({
    min, oee: r.line.oee, A: r.line.A, P: r.line.P, Q: r.line.Q, throughput: r.line.throughput, capacity: r.line.capacity, wip: r.line.wip,
    bottleneck: r.line.constraint, defectRate: r.line.defectRate, defectLimit: r.line.defectLimit, cpk: r.spc.cpk, cpkN: m.spc.roll.length,
    xbar: r.spc.xbar, range: r.spc.range, cl: r.spc.cl, ucl: r.spc.ucl, lcl: r.spc.lcl, rcl: r.spc.rcl, rucl: r.spc.rucl, value: r.spc.value,
    queue: r.stations.map((s) => s.queue), util: r.stations.map((s) => s.util), score: r.stations.map((s) => s.score),
    oeeSt: r.stations.map((s) => s.oee), status: r.stations.map((s) => s.status), spcStatus: r.spc.status,
  });
}
const last = m.compute();

// ---------------- надійність (30 seed-ів)
const reliab = { noDrift: [], drift: [] };
for (let s = 1; s <= 30; s++) {
  const a = L.createMonitor({ seed: s, randomDrift: false }).warmup();
  let bnOk = 0, bnTot = 0, oee = 0, oeeN = 0, qa = 0;
  for (let i = 0; i < 240; i++) { const r = a.update(); if (i > 30) { bnTot++; if (r.line.bottleneck === 'Machining' && r.line.bottleneckTheory === 'Machining') bnOk++; oee += r.line.oee; oeeN++; } for (const al of r.alerts) if (al.type === 'QUALITY' && al.severity === 'CRIT') qa++; }
  reliab.noDrift.push({ spcExcursions: a.spcState.excursions, maint: a.spcState.maintenances, bnShare: bnOk / bnTot, oee: oee / oeeN, goodPerHour: a.shift.good / 8, pAlarms: qa, scrap: a.shift.scrap / (a.shift.scrap + a.shift.good) });
}
for (const auto of [true, false]) {
  const arr = [];
  for (let s = 1; s <= 30; s++) {
    const a = L.createMonitor({ seed: s, randomDrift: false }).warmup(); a.controls.autoMaintenance = auto; a.run(480);
    const e0 = a.spcState.excursions, i0 = a.spc.index, c0 = Object.assign({}, a.line.counters);
    a.line.triggerDrift(0.0008);
    let found = null, pAlarm = null;
    for (let i = 0; i < 120; i++) {
      const r = a.update();
      if (found === null && a.spcState.excursions > e0) found = a.spc.index - i0;
      if (pAlarm === null && r.alerts.some((x) => x.type === 'QUALITY' && x.severity === 'CRIT')) pAlarm = i;
    }
    const sc = a.line.counters.scrap - c0.scrap, sh = a.line.counters.shipped - c0.shipped;
    arr.push({ found, pAlarm, scrapShare: sc / (sc + sh), spcRejects: a.line.counters.spcRejects - c0.spcRejects, good: sh });
  }
  reliab[auto ? 'driftAuto' : 'driftManual'] = arr;
}
reliab.shift = [];
for (let s = 1; s <= 30; s++) {
  const a = L.createMonitor({ seed: s, randomDrift: false }).warmup(); a.run(480);
  a.applyControls({ slowAssembly: true }); let t1 = null, last;
  for (let i = 0; i < 120; i++) { last = a.update(); if (t1 === null && last.line.bottleneck === 'Assembly') t1 = (i + 1) * STEP; }
  a.applyControls({ slowAssembly: false }); let t2 = null;
  for (let i = 0; i < 120; i++) { last = a.update(); if (t2 === null && last.line.bottleneck === 'Machining') t2 = (i + 1) * STEP; }
  reliab.shift.push({ to: t1, back: t2 });
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const med = (a) => { const b = a.filter((x) => x !== null).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };

const R = {
  meta: { seed, marks, stations: ST.map((s) => s.name) },
  series, alerts,
  snapshot: { before, last },
  reliab,
};
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(R));

// ---------------- RESULTS.md
const st = (r) => r.stations;
let md = `# Результати прогону (seed=${seed}, 8-годинна зміна, 480 оновлень)\n\nЗгенеровано \`node scripts/run-offline.js\`. Сценарій: 02:00 — дрейф інструмента Machining, 04:30 — Assembly повільніша ×${L.CONFIG.slowFactor}, 06:30 — швидкість відновлено, 07:00 — аварія Machining 30 хв. Час зміни рахується від 0:00.\n\n`;
md += `## Стан до сценаріїв (хвилина 100, вікно 60 хв)\n\n| Станція | Статус | Черга | Цикл, хв | Використання, % | Starved, % | Blocked, % | Оцінка вузького місця | A, % | P, % | Q, % | OEE, % |\n|---|:-:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|\n`;
for (const s of st(before)) md += `| ${s.name} | ${s.status} | ${s.queue} | ${f(s.cycle, 2)} | ${pc(s.util)} | ${pc(s.starved)} | ${pc(s.blocked)} | ${f(s.score, 2)} | ${pc(s.A)} | ${pc(s.P)} | ${pc(s.Q)} | ${pc(s.oee)} |\n`;
const bl = before.line;
md += `\nЛінія: OEE **${pc(bl.oee)} %** = A ${pc(bl.A)} % × P ${pc(bl.P)} % × Q (RTY) ${pc(bl.Q)} %; випуск ${f(bl.throughput)} шт/год при потужності ${f(bl.capacity)} шт/год; WIP ${bl.wip}; вузьке місце: **${bl.bottleneck}** (за потужністю: ${bl.bottleneckTheory}, впевненість ${pc(bl.confidence, 0)} %).\n\n`;
md += `## Події (сповіщення) за зміну\n\n| Хв | Тип | Рівень | Повідомлення |\n|--:|---|---|---|\n`;
for (const a of alerts.filter((x) => x.severity !== 'INFO' || x.type === 'MAINT')) md += `| ${a.min} | ${a.type} | ${a.severity} | ${a.text.replace(/^[^:]*: /, '').replace(/^\[\w+\] /, '')} |\n`;
md += `\n## SPC (Machining)\n\nМежі фази I: CL=${f(m.spc.limits.cl, 4)} мм, UCL=${f(m.spc.limits.ucl, 4)}, LCL=${f(m.spc.limits.lcl, 4)}, R̄=${f(m.spc.limits.rcl, 4)}, UCL(R)=${f(m.spc.limits.rucl, 4)}, σ=${f(m.spc.limits.sigma, 4)} мм. Допуск ${L.CONFIG.spec.lsl}…${L.CONFIG.spec.usl} мм. Cp/Cpk на початку: ${f(series[30].cpk, 2)} (Cpk), в кінці зміни: ${f(last.spc.cpk, 2)}. Виходів з-під контролю: ${last.spc.violations}; автовідбраковано калібром: ${last.spc.rejected}.\n\n`;
const pk = (a) => `${a.length ? Math.min(...a.filter(Number.isFinite)) : NaN}`;
md += `## Вузьке місце і пропускна здатність у часі\n\n| Хвилина | Вузьке місце | Випуск, шт/год | Потужність, шт/год | OEE, % | WIP |\n|--:|---|--:|--:|--:|--:|\n`;
for (const mn of [60, 118, 200, 268, 330, 388, 440, 478]) { const s = series[mn / STEP | 0]; md += `| ${mn} | ${ST[s.bottleneck].name} | ${f(s.throughput)} | ${f(s.capacity)} | ${pc(s.oee)} | ${s.wip} |\n`; }
const shiftOEE = last.line.oeeShift;
md += `\nПідсумок зміни: придатних ${last.line.good}, брак ${last.line.scrap} (з них калібром ${last.spc.rejected}), пропущено контролем (дані симулятора) ${last.line.escapes}; OEE за зміну ${pc(shiftOEE)} %.\n\n`;
md += `## Надійність алгоритмів (30 seed-ів)\n\n`;
const nd = reliab.noDrift;
md += `Без сценаріїв (30 змін по 8 год): вузьке місце визначено як Machining у ${pc(avg(nd.map((x) => x.bnShare)))} % оцінок; середній OEE ${pc(avg(nd.map((x) => x.oee)))} %; випуск ${f(avg(nd.map((x) => x.goodPerHour)))} шт/год; брак ${pc(avg(nd.map((x) => x.scrap)))} %; хибних виходів SPC з-під контролю ${f(avg(nd.map((x) => x.spcExcursions)), 2)} за зміну; тривог p-карти ${f(avg(nd.map((x) => x.pAlarms)), 2)} за зміну.\n\n`;
md += `| Сценарій дрейфу (0.0008 мм/деталь, 4 год) | Виявлено SPC | Медіана підгруп до сигналу | Макс. | Частка браку | Відбраковано калібром | Придатних за 4 год |\n|---|--:|--:|--:|--:|--:|--:|\n`;
for (const [k, label] of [['driftAuto', 'автозаміна ON'], ['driftManual', 'автозаміна OFF']]) {
  const a = reliab[k];
  md += `| ${label} | ${a.filter((x) => x.found !== null).length}/30 | ${med(a.map((x) => x.found))} | ${Math.max(...a.map((x) => x.found))} | ${pc(avg(a.map((x) => x.scrapShare)))} % | ${f(avg(a.map((x) => x.spcRejects)), 0)} | ${f(avg(a.map((x) => x.good)), 0)} |\n`;
}
const sh = reliab.shift;
md += `\nЗміщення вузького місця (Assembly ×${L.CONFIG.slowFactor}): виявлено ${sh.filter((x) => x.to !== null).length}/30, медіана ${med(sh.map((x) => x.to))} хв симульованого часу (макс. ${Math.max(...sh.map((x) => x.to === null ? 999 : x.to))}); повернення до Machining після відновлення: ${sh.filter((x) => x.back !== null).length}/30, медіана ${med(sh.map((x) => x.back))} хв.\n`;
fs.writeFileSync(path.join(out, 'RESULTS.md'), md);
console.log(md);
