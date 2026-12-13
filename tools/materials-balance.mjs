#!/usr/bin/env node
/**
 * Баланс материалов: сколько 🔩💎⚡ приносит полёт по облакам хлама и гонки, сравнение с ценами блоков.
 *   node tools/materials-balance.mjs   → docs/materials-balance.txt
 */
import { FLY, len } from '../src/world-sim.js';
import { CLOUD_POS, CHUNK_LIST, CHUNKS, CLOUD_R, MAGNET_R, CRYSTAL_SHARE, RACE_MATS, RACE_MATS_DAY, PORTAL_ENERGY, CLOUD_REFILL } from '../src/materials.js';
/* Целевые цены «космических» блоков (этап А, docs/GAMEDESIGN-SPACE.md). Кода блоков ещё нет: новые типы блоков
   меняют код трассы, и их должен принять сервер, а он сейчас без доступа. Цены — чтобы проверить доход заранее. */
const COSMIC = [
  { icon: '🚩', name: 'Флаг', cost: { iron: 5 } },
  { icon: '🌈', name: 'Неоновая дорога', cost: { iron: 8 } },
  { icon: '💠', name: 'Кристальные ворота', cost: { crystal: 4, iron: 8 } },
  { icon: '🗼', name: 'Маяк', cost: { iron: 15, energy: 1 } },
  { icon: '✨', name: 'Звёздная арка', cost: { crystal: 6, energy: 2 } },
];

const rnd = (() => { let a = 777; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
const V = FLY.vmax, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// один пролёт сквозь облако: прямая со случайным прицельным смещением, сколько кусков ближе MAGNET_R
function pass(c, aimR) {
  const u = rnd() * 2 - 1, a = rnd() * 6.283, s = Math.sqrt(1 - u * u), dir = [s * Math.cos(a), u, s * Math.sin(a)];
  const off = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], o = sub(off, dir.map((x) => x * dot(off, dir))), ol = len(o) || 1;
  const b = aimR * Math.sqrt(rnd()), p0 = CLOUD_POS[c].map((x, i) => x + (o[i] / ol) * b);
  let n = { iron: 0, crystal: 0 };
  for (const ch of CHUNK_LIST[c]) {
    const w = sub(ch.pos, p0), d = len(sub(w, dir.map((x) => x * dot(w, dir))));
    if (d < MAGNET_R) n[ch.type]++;
  }
  return n;
}
const avgPass = (aimR) => { let i = 0, c = 0, N = 4000; for (let k = 0; k < N; k++) { const r = pass(k % CLOUD_POS.length, aimR); i += r.iron; c += r.crystal; } return { iron: i / N, crystal: c / N }; };
const careful = avgPass(CLOUD_R * 0.3), sloppy = avgPass(CLOUD_R);

// маршрут «к ближайшему облаку» от спавна: сколько лететь между облаками
let at = [0, 0, 0], left = CLOUD_POS.map((_, i) => i), gaps = [];
while (left.length) {
  left.sort((a, b) => len(sub(CLOUD_POS[a], at)) - len(sub(CLOUD_POS[b], at)));
  const c = left.shift(); gaps.push(len(sub(CLOUD_POS[c], at)) / V); at = CLOUD_POS[c];
}
const gap = gaps.slice(1).reduce((a, b) => a + b, 0) / (gaps.length - 1);
const perMin = (p) => ({ iron: (p.iron / (gap + 4)) * 60, crystal: (p.crystal / (gap + 4)) * 60 });
const pm = perMin(careful), pmS = perMin(sloppy);
const racesDay = RACE_MATS_DAY, avgRace = RACE_MATS.reduce((acc, r) => { for (const k in r) acc[k] = (acc[k] || 0) + r[k] / RACE_MATS.length; return acc; }, {});
const flyMin = 10;
const day = {
  iron: pm.iron * flyMin + avgRace.iron * racesDay,
  crystal: pm.crystal * flyMin + (avgRace.crystal || 0) * racesDay,
  energy: PORTAL_ENERGY + (avgRace.energy || 0) * racesDay,
};
const f1 = (x) => x.toFixed(1);
const lines = [
  `Баланс материалов (node tools/materials-balance.mjs), ${new Date().toISOString().slice(0, 10)}`,
  '',
  `Облаков ${CLOUD_POS.length} по ${CHUNKS} кусков (радиус ${CLOUD_R}, магнит ${MAGNET_R}), кристаллов ≈${Math.round(CRYSTAL_SHARE * 100)}%. Облако наполняется через ${CLOUD_REFILL / 60000} мин.`,
  `Полёт между соседними облаками ≈ ${f1(gap)} с (маршрут «к ближайшему»), +4 с на заход.`,
  '',
  'За один пролёт сквозь облако:',
  `  прицельно (в середину): 🔩 ${f1(careful.iron)} 💎 ${f1(careful.crystal)}`,
  `  как попало:            🔩 ${f1(sloppy.iron)} 💎 ${f1(sloppy.crystal)}`,
  `В минуту полёта по облакам: прицельно 🔩 ${f1(pm.iron)} 💎 ${f1(pm.crystal)}, как попало 🔩 ${f1(pmS.iron)} 💎 ${f1(pmS.crystal)}`,
  '',
  `Гонки (до ${racesDay} в день), в среднем за гонку: ` + Object.entries(avgRace).map(([k, v]) => `${k} ${f1(v)}`).join(', '),
  `Портал: +${PORTAL_ENERGY} ⚡ за первый влёт в день.`,
  '',
  `День (${flyMin} мин полёта по облакам + ${racesDay} гонок): 🔩 ${Math.round(day.iron)} 💎 ${Math.round(day.crystal)} ⚡ ${Math.round(day.energy)}`,
  '',
  'Целевые цены космических блоков — сколько штук в день на дневной доход, если копить только на один:',
  ...COSMIC.map((b) => {
    const k = Math.min(...Object.entries(b.cost).map(([m, v]) => day[m] / v));
    return `  ${b.icon} ${b.name.padEnd(20)} ${Object.entries(b.cost).map(([m, v]) => `${{ iron: '🔩', crystal: '💎', energy: '⚡' }[m]}${v}`).join(' ')}  →  ${f1(k)} в день`;
  }),
];
console.log(lines.join('\n'));
import('node:fs').then((fs) => fs.writeFileSync(new URL('../docs/materials-balance.txt', import.meta.url), lines.join('\n') + '\n'));
