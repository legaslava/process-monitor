'use strict';
/*
 * Industrial Process Monitor — правила openHAB (JS Scripting).
 * Усі правила в одному файлі, бо діляться станом симульованої лінії (кожен скрипт у openHAB має власний контекст).
 *
 *   1. process-simulation  (cron 0/5)  кроки лінії (1 запуск = 1 симульована хвилина), WIP, статуси, цикли, вимір розміру
 *   2. quality-spc         (cron 1/5)  X̄–R карти, правила Western Electric, Cp/Cpk, рівень браку, p-карта
 *   3. oee-bottleneck      (cron 2/5)  OEE станцій і лінії, пропускна здатність, черги, вузьке місце
 *   4. alerts              (cron 3/5)  сповіщення: журнал + Line_Alert
 *
 * Алгоритми: node_modules/process-monitor/*.js (покриті тестами в test/).
 */
const { rules, triggers, items } = require('openhab');
const lib = require('process-monitor');

const monitor = lib.createMonitor({ seed: Math.floor(Math.random() * 1e9) }).warmup();
let latest = monitor.compute();
let alertQueue = [];

const state = (name) => { try { return String(items.getItem(name).state); } catch (e) { return 'NULL'; } };
const post = (name, value) => {
  try { items.getItem(name).postUpdate(String(value)); } catch (e) { console.error(`[process] немає item ${name}: ${e}`); }
};
const publish = (group) => {
  const u = lib.toItemUpdates(latest, group);
  for (const name of Object.keys(u)) post(name, u[name]);
};

rules.JSRule({
  id: 'process-simulation',
  name: 'Process: line simulation, WIP, cycle times',
  description: 'Симуляція лінії Cutting → Machining → Assembly → Inspection → Packaging і обробка кнопок керування',
  triggers: [triggers.GenericCronTrigger('0/5 * * * * ?')],
  execute: () => {
    const c = { autoMaintenance: state('Auto_Maintenance') !== 'OFF', slowAssembly: state('Demo_SlowAssembly') === 'ON' };
    for (const [item, key] of [['Demo_ToolDrift', 'drift'], ['Demo_Breakdown', 'breakdown'], ['Shift_Reset', 'shiftReset']]) {
      if (state(item) === 'ON') { c[key] = true; post(item, 'OFF'); }
    }
    monitor.applyControls(c);
    latest = monitor.update();
    alertQueue = alertQueue.concat(latest.alerts);
    publish('process');
  },
});

rules.JSRule({
  id: 'quality-spc',
  name: 'Quality: SPC, defect rate, auto rejection',
  description: 'Статистичний контроль процесу Machining (X̄–R, Western Electric, Cpk) і відстеження браку',
  triggers: [triggers.GenericCronTrigger('1/5 * * * * ?')],
  execute: () => publish('quality'),
});

rules.JSRule({
  id: 'oee-bottleneck',
  name: 'OEE and bottleneck detection',
  description: 'Availability × Performance × Quality, пропускна здатність, використання потужності, вузьке місце',
  triggers: [triggers.GenericCronTrigger('2/5 * * * * ?')],
  execute: () => publish('oee'),
});

rules.JSRule({
  id: 'alerts',
  name: 'Alerts: log and Line_Alert',
  description: 'Журнал подій і останнє серйозне сповіщення',
  triggers: [triggers.GenericCronTrigger('3/5 * * * * ?')],
  execute: () => {
    for (const a of alertQueue) (a.severity === 'INFO' ? console.info : console.warn)(`[process] ${a.text}`);
    alertQueue = [];
    publish('alerts');
  },
});
