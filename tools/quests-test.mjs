#!/usr/bin/env node
/** Задания дня в космосе без браузера: выбор, прогресс, награды, сундук.  node tools/quests-test.mjs */
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { POOL, PER_DAY, CHEST, pickFor, quests } = await import('../src/quests.js');
const { points } = await import('../src/points.js');
const { materials } = await import('../src/materials.js');
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? '✔' : '✘'} ${what}`); if (!ok) fails++; };

const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));
check(days.every((d) => pickFor(d).length === PER_DAY), `каждый день ${PER_DAY} задания`);
check(days.every((d) => new Set(pickFor(d).map((q) => q.ev)).size === PER_DAY), 'в один день все задания про разное');
check(JSON.stringify(pickFor(days[0])) === JSON.stringify(pickFor(days[0])), 'у всех игроков одни и те же');
const seen = new Set(days.flatMap((d) => pickFor(d).map((q) => q.id)));
check(seen.size === POOL.length, `за 60 дней выпадают все ${POOL.length} заданий (выпало ${seen.size})`);
const sameNext = days.slice(1).filter((d, i) => pickFor(d).map((q) => q.id).join() === pickFor(days[i]).map((q) => q.id).join()).length;
check(sameNext < 5, `подряд одинаковых дней мало: ${sameNext}`);

const d = days[3], list = pickFor(d);
const pts0 = points.balance(), mat0 = materials.stock();
for (const q of list.slice(0, -1)) {
  const r = quests.bump(q.ev, q.n - 1, d);
  check(!r.done.length, `${q.id}: почти — ещё не выполнено`);
  const r2 = quests.bump(q.ev, q.max ? q.n : 1, d);
  check(r2.done.length === 1 && r2.done[0].id === q.id && !r2.chest, `${q.id}: выполнено, +${q.pts} ⭐`);
  check(!quests.bump(q.ev, q.n * 2, d).done.length, `${q.id}: второй раз не засчитывается`);
}
const last = list[list.length - 1];
const rl = quests.bump(last.ev, last.n, d);
check(rl.done.length === 1 && rl.chest, 'последнее задание открывает сундук');
check(points.balance() - pts0 === list.reduce((a, q) => a + q.pts, 0), `⭐ начислены: +${points.balance() - pts0}`);
const m = materials.stock();
check(m.iron - mat0.iron === CHEST.iron && m.crystal - mat0.crystal === CHEST.crystal && m.energy - mat0.energy === CHEST.energy, 'сундук: материалы пришли');
check(!quests.bump(last.ev, 1, d).chest, 'сундук — один раз в день');
check(quests.list(days[4]).every((q) => !q.done && q.prog === 0), 'на следующий день всё сначала');
const combo = POOL.find((q) => q.max);
if (combo) {
  const dc = days.find((x) => pickFor(x).some((q) => q.id === combo.id));
  quests.bump(combo.ev, 4, dc); quests.bump(combo.ev, 3, dc);
  check(quests.list(dc).find((q) => q.id === combo.id).prog === 4, 'комбо: засчитывается лучшая серия, а не сумма');
}
const total = POOL.reduce((a, q) => a + q.pts, 0) / POOL.length * PER_DAY;
console.log(`в среднем за все задания дня ≈${total.toFixed(1)} ⭐ + сундук`);
if (fails) { console.log(`\n${fails} ошибок`); process.exit(1); }
console.log('\nвсё в порядке');
