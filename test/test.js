'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const L = require('../openhab/conf/automation/js/node_modules/process-monitor');
const CONF = path.join(__dirname, '../openhab/conf');

let n = 0;
const test = (name, fn) => { try { fn(); n++; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n    ', e.message); process.exitCode = 1; } };
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg || ''} очікувалось ${b}±${tol}, отримано ${a}`);
const mon = (seed, o = {}) => L.createMonitor(Object.assign({ seed, randomDrift: false }, o)).warmup();

console.log('Симуляція лінії');
test('той самий seed дає той самий результат', () => {
  const a = new L.ProductionLine({ seed: 5 }), b = new L.ProductionLine({ seed: 5 });
  for (let i = 0; i < 2000; i++) { a.step(); b.step(); }
  assert.deepStrictEqual(a.counters, b.counters);
});
test('закон збереження деталей: запущено = відвантажено + брак + WIP', () => {
  const m = mon(3); m.run(3000);
  const c = m.line.counters;
  assert.strictEqual(c.started, c.shipped + c.scrap + m.line.wip());
});
test('черги не перевищують місткість буфера, WIP обмежений', () => {
  const l = new L.ProductionLine({ seed: 9 });
  for (let i = 0; i < 4000; i++) { l.step(); for (const b of l.buffers) assert(b.length <= L.CONFIG.bufferCap); }
  assert(l.wip() <= 4 * L.CONFIG.bufferCap + 5);
});
test('випуск близький до потужності обмеження (Machining, ~29 шт/год)', () => {
  const m = mon(11); const g0 = m.line.counters.shipped; m.run(4 * 60 * 8);
  const perHour = (m.line.counters.shipped - g0) / 8;
  assert(perHour > 24 && perHour < 34, `випуск ${perHour}`);
});
test('аварія зупиняє станцію на заданий час і відновлює її', () => {
  const l = new L.ProductionLine({ seed: 2 });
  for (let i = 0; i < 300; i++) l.step();
  l.triggerBreakdown(1, 10);
  let down = 0; for (let i = 0; i < 80; i++) { const r = l.step(); if (r.states[1] === 'DOWN') down++; }
  assert(down >= 38 && down <= 40, `DOWN ${down} тіків`);
  assert.notStrictEqual(l.stations[1].state, 'DOWN');
});

console.log('SPC');
test('Western Electric: правила 1–4 на синтетичних даних', () => {
  assert.deepStrictEqual(L.westernElectric([0, 0.5, 3.4]), [1]);
  assert(L.westernElectric([0, 2.3, 0.2, 2.2]).includes(2));
  assert(L.westernElectric([0.2, 1.2, 1.1, 0.3, 1.4, 1.3]).includes(3));
  assert(L.westernElectric([0.1, 0.2, 0.3, 0.1, 0.4, 0.2, 0.5, 0.3]).includes(4));
  assert.deepStrictEqual(L.westernElectric([0.1, -0.4, 0.8, -1.1, 0.2]), []);
  assert.deepStrictEqual(L.westernElectric([-3.2]), [1]);
});
test('базові межі X̄–R: CL ≈ 25.000, σ ≈ 0.020, UCL = CL + A2·R̄', () => {
  const m = mon(1); const lim = m.spc.limits;
  near(lim.cl, 25, 0.01); near(lim.sigma, 0.02, 0.004);
  near(lim.ucl, lim.cl + 0.577 * lim.rcl, 1e-9); near(lim.rucl, 2.114 * lim.rcl, 1e-9);
});
test('Cp/Cpk у контрольованому процесі ≈ 1.33; зсув середнього зменшує Cpk, а Cp — ні', () => {
  const x = new L.XbarR({ n: 5, baseline: 25, cpkWindow: 25, spec: L.CONFIG.spec });
  const r = L.mulberry32(8);
  for (let i = 0; i < 125 * 3; i++) x.add(25 + L.gaussian(r) * 0.02);
  const a = x.capability();
  near(a.cp, 1.33, 0.2); near(a.cpk, 1.33, 0.25);
  x.resetHistory();
  for (let i = 0; i < 125; i++) x.add(25.03 + L.gaussian(r) * 0.02);
  const b = x.capability();
  assert(b.cpk < a.cpk - 0.3, `Cpk ${a.cpk} → ${b.cpk}`);
  near(b.cp, a.cp, 0.3);
});
test('хибні тривоги без дрейфу рідкісні (< 2 на зміну в середньому)', () => {
  let ex = 0;
  for (let s = 1; s <= 12; s++) { const m = mon(s); m.run(4 * 60 * 8); ex += m.spcState.excursions; }
  assert(ex / 12 < 2, `${ex / 12} за зміну`);
});
test('дрейф інструмента виявляється за ≤ 12 підгруп, у 10 з 10 прогонів', () => {
  for (let s = 1; s <= 10; s++) {
    const m = mon(s); m.run(480);
    const e0 = m.spcState.excursions, i0 = m.spc.index;
    m.line.triggerDrift(0.0008);
    let found = null;
    for (let i = 0; i < 240 && found === null; i++) { m.update(); if (m.spcState.excursions > e0) found = m.spc.index - i0; }
    assert(found !== null && found <= 12, `seed ${s}: ${found}`);
  }
});
test('автозаміна інструмента скорочує брак у кілька разів порівняно з вимкненою', () => {
  const run = (auto) => {
    const m = mon(4); m.controls.autoMaintenance = auto; m.run(480);
    const c0 = Object.assign({}, m.line.counters); m.line.triggerDrift(0.0008); m.run(960);
    const sc = m.line.counters.scrap - c0.scrap, sh = m.line.counters.shipped - c0.shipped;
    return sc / (sc + sh);
  };
  const on = run(true), off = run(false);
  assert(on < 0.08 && off > 0.15 && off > 3 * on, `авто ${on}, вимк ${off}`);
});
test('автоматичне відбракування: усе поза допуском відбраковується калібром', () => {
  const m = mon(6); m.line.triggerDrift(0.002); m.controls.autoMaintenance = false;
  const c0 = m.line.counters.spcRejects; m.run(1200);
  assert(m.line.counters.spcRejects - c0 > 20);
  assert.strictEqual(m.line.counters.scrapByOrigin[1], m.line.counters.spcRejects);
});

console.log('Вузьке місце');
test('детектор з гістерезисом: зміна лише після confirm підтверджень і запасу margin', () => {
  const d = new L.BottleneckDetector({ margin: 0.1, confirm: 2 });
  assert.strictEqual(d.update([0.2, 0.9, 0.3]).current, 1);
  assert.strictEqual(d.update([0.2, 0.5, 0.55]).current, 1);       // менше за margin
  assert.strictEqual(d.update([0.2, 0.5, 0.8]).current, 1);        // 1-ше підтвердження
  const r = d.update([0.2, 0.5, 0.8]);
  assert(r.changed && r.current === 2 && r.previous === 1);
});
test('у базовому режимі вузьке місце — Machining (динамічно і за потужністю)', () => {
  const m = mon(2); let ok = 0, tot = 0;
  for (let i = 0; i < 300; i++) { const r = m.update(); tot++; if (r.line.bottleneck === 'Machining' && r.line.bottleneckTheory === 'Machining') ok++; }
  assert(ok / tot > 0.95, `${ok}/${tot}`);
});
test('після сповільнення Assembly вузьке місце зміщується на Assembly і сповіщення надсилається', () => {
  const m = mon(2); for (let i = 0; i < 100; i++) m.update();
  m.applyControls({ slowAssembly: true });
  let alerts = [], last;
  for (let i = 0; i < 360; i++) { last = m.update(); alerts = alerts.concat(last.alerts); }
  assert.strictEqual(last.line.bottleneck, 'Assembly');
  assert.strictEqual(last.line.bottleneckTheory, 'Assembly');
  assert(alerts.some((a) => a.type === 'BOTTLENECK'));
  assert(last.line.throughput < 26, `випуск ${last.line.throughput}`);
});
test('станція-обмеження має найвище використання і найбільшу чергу перед собою', () => {
  const m = mon(5); let r; for (let i = 0; i < 200; i++) r = m.update();
  const u = r.stations.map((s) => s.util), q = r.stations.map((s) => s.queue);
  assert.strictEqual(u.indexOf(Math.max(...u)), 1);
  assert.strictEqual(q.indexOf(Math.max(...q)), 1);
});

console.log('OEE');
test('формули A, P, Q на відомих лічильниках', () => {
  const c = { run: 150, starved: 30, blocked: 0, down: 40, maint: 20, done: 100, scrap: 5, queueSum: 0 };
  const m = L.stationMetrics(c, 240, { cycle: 1.0 }, 0.25);
  near(m.A, 1 - 60 / 240, 1e-12);                       // 0.75
  assert.strictEqual(m.P, 1);
  near(m.Q, 0.95, 1e-12); near(m.oee, 0.75 * 1 * 0.95, 1e-12);
  const m2 = L.stationMetrics({ run: 100, starved: 0, blocked: 0, down: 0, maint: 0, done: 30, scrap: 3, queueSum: 0 }, 240, { cycle: 1.6 }, 0.25);
  near(m2.P, 1.6 * 30 / 60, 1e-12); near(m2.oee, 1 * 0.8 * 0.9, 1e-12);
});
test('OEE лінії = A·P (обмеження) · RTY; усе в межах 0..1', () => {
  const m = mon(7); let r; for (let i = 0; i < 400; i++) { r = m.update(); const l = r.line; near(l.oee, l.A * l.P * l.Q, 1e-9); assert(l.oee >= 0 && l.oee <= 1); }
  const rty = r.stations.reduce((p, s) => p * s.Q, 1); near(r.line.Q, rty, 1e-12);
  assert(r.line.oee > 0.55 && r.line.oee < 0.95, `OEE ${r.line.oee}`);
});
test('аварія Machining знижує Availability, а OEE-тривога спрацьовує і знімається', () => {
  const m = mon(8); for (let i = 0; i < 120; i++) m.update();
  while (m.line.stations[1].state === 'DOWN') m.update();
  const before = m.update().line.A;
  m.line.triggerBreakdown(1, 40);
  let alerts = [], minA = 1;
  for (let i = 0; i < 40; i++) { const r = m.update(); alerts = alerts.concat(r.alerts); minA = Math.min(minA, r.line.A); }
  assert(minA < before - 0.1, `A ${before} → ${minA}`);
  for (let i = 0; i < 200; i++) alerts = alerts.concat(m.update().alerts);
  assert(alerts.some((a) => a.type === 'EQUIP' && a.severity === 'WARN'));
});

console.log('Items та сповіщення');
test('toItemUpdates: усі items відомі, значення — рядки, групи не перетинаються', () => {
  const m = mon(1); const r = m.update();
  const names = new Set(L.itemNames());
  const all = L.toItemUpdates(r);
  for (const k of Object.keys(all)) { assert(names.has(k), `невідомий item ${k}`); assert.strictEqual(typeof all[k], 'string'); }
  assert.strictEqual(Object.keys(all).length, names.size - 0 - ['Line_Alert'].filter((k) => !(k in all)).length);
  const seen = new Map();
  for (const g of ['process', 'quality', 'oee', 'alerts']) for (const k of Object.keys(L.toItemUpdates(r, g))) { assert(!seen.has(k), `${k} у двох групах`); seen.set(k, g); }
  assert.strictEqual(seen.size, Object.keys(all).length);
});
test('SPC-сповіщення містить правило, значення та дію; Line_Alert не затирається INFO', () => {
  const m = mon(3); m.run(240); m.line.triggerDrift(0.0008);
  let alerts = []; for (let i = 0; i < 240; i++) alerts = alerts.concat(m.update().alerts);
  const spc = alerts.find((a) => a.type === 'SPC' && a.severity !== 'INFO');
  assert(spc && /правило/.test(spc.text) && /(заплановано заміну|лише попередження)/.test(spc.text), spc && spc.text);
  assert(alerts.some((a) => a.type === 'MAINT'), 'очікується заміна інструмента');
  const r = m.update(); assert(/\[SPC\]|\[EQUIP\]|\[OEE\]|\[QUALITY\]/.test(r.line.lastAlert));
});
test('без автообслуговування SPC-сигнал критичний, а брак піднімає тривогу p-карти', () => {
  const m = mon(3); m.controls.autoMaintenance = false; m.run(240); m.line.triggerDrift(0.0008);
  let alerts = []; for (let i = 0; i < 400; i++) alerts = alerts.concat(m.update().alerts);
  assert(alerts.some((a) => a.type === 'SPC' && a.severity === 'CRIT'));
  assert(alerts.some((a) => a.type === 'QUALITY' && a.severity === 'CRIT'));
});

console.log('Інтеграція з openHAB (mock JS Scripting API)');
const parseNames = (file, re) => [...fs.readFileSync(file, 'utf8').matchAll(re)].map((x) => x[1]);
const itemsFile = path.join(CONF, 'items/process.items');
const declared = new Set(parseNames(itemsFile, /^(?:Number|String|Switch|Group)\s+(\w+)/gm));
test('items, sitemap і бібліотека узгоджені', () => {
  for (const name of [...L.itemNames(), ...L.CONTROL_ITEMS]) assert(declared.has(name), `item ${name} не оголошено`);
  for (const name of parseNames(path.join(CONF, 'sitemaps/process.sitemap'), /item=(\w+)/g)) assert(declared.has(name), `sitemap: невідомий item ${name}`);
  const groups = parseNames(path.join(CONF, 'sitemaps/process.sitemap'), /Chart item=(\w+)/g);
  assert(groups.length >= 10);
  assert(/gPersist\*/.test(fs.readFileSync(path.join(CONF, 'persistence/rrd4j.persist'), 'utf8')));
  // кожен item, що публікується правилами, має персистентність або це рядок
  const text = fs.readFileSync(itemsFile, 'utf8');
  for (const name of L.itemNames()) {
    const line = text.split('\n').find((l) => new RegExp(`^(Number|String) ${name}\\s`).test(l));
    assert(line, name);
    if (line.startsWith('Number')) assert(/gPersist/.test(line), `${name} без gPersist`);
  }
});
test('transform-скрипти працюють і підключені в items', () => {
  const run = (file, input) => vm.runInNewContext(fs.readFileSync(path.join(CONF, 'transform', file), 'utf8'), { input });
  assert.strictEqual(run('status_label.js', 'RUN'), '▶ працює');
  assert.strictEqual(run('status_label.js', 'OUT_OF_CONTROL'), '✖ поза контролем');
  assert.strictEqual(run('status_label.js', 'XYZ'), 'XYZ');
  assert.strictEqual(run('rating_label.js', 'WORLD'), 'світовий рівень (≥ 85 %)');
  const text = fs.readFileSync(itemsFile, 'utf8');
  assert(/JS\(status_label\.js\)/.test(text) && /JS\(rating_label\.js\)/.test(text));
  assert(/transformation = javascript/.test(fs.readFileSync(path.join(CONF, 'services/addons.cfg'), 'utf8')));
});
test('rules: 4 правила працюють на mock-openHAB, оновлюють усі items і реагують на кнопки', () => {
  const store = new Map([...declared].map((k) => [k, 'NULL']));
  const defs = [];
  const mock = {
    rules: { JSRule: (r) => defs.push(r) },
    triggers: { GenericCronTrigger: (c) => ({ cron: c }) },
    items: {
      getItem: (name) => {
        if (!store.has(name)) throw new Error(`Item ${name} not found`);
        return { get state() { return store.get(name); }, postUpdate: (v) => { assert.strictEqual(typeof v, 'string'); store.set(name, v); } };
      },
    },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'openhab' ? mock : orig.call(this, req, ...rest); };
  const w = console.warn, i = console.info; const logs = [];
  console.warn = (m) => logs.push(m); console.info = (m) => logs.push(m);
  try {
    const p = path.join(CONF, 'automation/js/process_monitor.js');
    delete require.cache[require.resolve(p)];
    require(p);
    assert.deepStrictEqual(defs.map((d) => d.id), ['process-simulation', 'quality-spc', 'oee-bottleneck', 'alerts']);
    assert.deepStrictEqual(defs.map((d) => d.triggers[0].cron), ['0/5 * * * * ?', '1/5 * * * * ?', '2/5 * * * * ?', '3/5 * * * * ?']);
    const run = () => defs.forEach((d) => d.execute());
    for (let k = 0; k < 20; k++) run();
    store.set('Demo_ToolDrift', 'ON');
    run();
    assert.strictEqual(store.get('Demo_ToolDrift'), 'OFF');          // кнопка-імпульс скидається правилом
    for (let k = 0; k < 300; k++) run();
    assert(Number(store.get('SPC_Violations')) >= 1, 'дрейф має бути виявлений');
    assert(Number(store.get('Line_AlertCount')) >= 1);
    store.set('Demo_SlowAssembly', 'ON');
    for (let k = 0; k < 400; k++) run();
    assert.strictEqual(store.get('Line_Bottleneck'), 'Assembly');
    store.set('Auto_Maintenance', 'OFF');
    for (let k = 0; k < 5; k++) run();
    store.set('Shift_Reset', 'ON'); run();
    assert.strictEqual(store.get('Shift_Reset'), 'OFF');
  } finally { Module._load = orig; console.warn = w; console.info = i; }
  const missing = L.itemNames().filter((nm) => store.get(nm) === 'NULL' && nm !== 'Line_Alert');
  assert.deepStrictEqual(missing, [], `не оновлені items: ${missing.slice(0, 6)}`);
  assert(/зміна \d+, \d\d:\d\d/.test(store.get('Line_Time')));
  assert(['RUN', 'STARVED', 'BLOCKED', 'DOWN', 'MAINT'].includes(store.get('St_Machining_Status')));
  assert(['IN_CONTROL', 'OUT_OF_CONTROL'].includes(store.get('SPC_Status')));
  assert(logs.some((m) => /\[process\]/.test(m)), 'сповіщення мають потрапляти в журнал');
  assert(Number(store.get('Line_OEE')) > 0 && Number(store.get('Line_OEE')) <= 100);
});

console.log(`\n${n} тестів пройдено`);
