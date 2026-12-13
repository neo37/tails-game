#!/usr/bin/env node
/**
 * Баланс телепортов открытого космоса: сколько лететь без них, сколько до ближайшего портала, сколько стоит платный.
 * Валюта та же, что у улучшений корабля (src/points.js, src/upgrades.js). Вывод — в docs/teleport-balance.txt.
 *   node tools/teleport-balance.mjs
 */
import { FLY, WORLD_R, SLOT_POS, PORTAL_POS, PORTALS, TP_STEP, TP_MIN, TP_MAX, teleportPrice, len, layout } from '../src/world-sim.js';
import { RACE_PTS, RACE_DAY, MINUTES_PER_DAY, MATH_DAY, AD_PTS, ADS_PER_DAY } from '../src/points.js';
import { PRICES } from '../src/upgrades.js';

const rnd = (() => { let a = 12345; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
const dist = (a, b) => len([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
const inBall = () => { for (;;) { const p = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1]; if (len(p) <= 1) return p.map((x) => x * (WORLD_R - 400)); } };
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(q * (s.length - 1))]; };
const fmt = (s) => `${Math.round(s)} с`;
const N = 20000, V = FLY.vmax;

// мир как у живого каталога: 120 чужих трасс, расстояние от случайной точки до случайной трассы
const gates = [...layout(Array.from({ length: 120 }, (_, i) => `track-${i}`)).values()].map((g) => g.pos);
const toTrack = [], toPortal = [], prices = [];
for (let i = 0; i < N; i++) {
  const p = inBall(), g = gates[Math.floor(rnd() * gates.length)];
  const d = dist(p, g);
  toTrack.push(d / V); prices.push(teleportPrice(d));
  toPortal.push(Math.min(...PORTAL_POS.map((q) => dist(p, q))) / V);
}
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

const raceSec = 75;                                  // заезд с отсчётом и финишем
const avgPlace = (RACE_PTS[0] + RACE_PTS[1] + RACE_PTS[2] + 1) / 4;
const perMin = avgPlace / (raceSec / 60);
const tree = Object.values(PRICES).flat().reduce((a, b) => a + b, 0);
const dayCasual = RACE_DAY + 20, dayActive = RACE_DAY + MINUTES_PER_DAY + 40;
const lines = [
  `Баланс телепортов (node tools/teleport-balance.mjs), ${new Date().toISOString().slice(0, 10)}`,
  '',
  `Мир: шар радиусом ${WORLD_R}, крейсерская скорость ${V} ед./с, ${SLOT_POS.length} слотов, ${gates.length} трасс, ${PORTAL_POS.length} порталов (нужно ${PORTALS}).`,
  '',
  'Полёт без телепорта к случайной трассе:',
  `  в среднем ${fmt(avg(toTrack))}, медиана ${fmt(pct(toTrack, 0.5))}, 90% — до ${fmt(pct(toTrack, 0.9))}`,
  'До ближайшего бесплатного портала:',
  `  в среднем ${fmt(avg(toPortal))}, медиана ${fmt(pct(toPortal, 0.5))}, 90% — до ${fmt(pct(toPortal, 0.9))}`,
  '',
  `Цена платного телепорта: 1 ⭐ за каждые ${TP_STEP} ед., от ${TP_MIN} до ${TP_MAX} ⭐.`,
  `  в среднем ${avg(prices).toFixed(1)} ⭐; доли: ` + [2, 3, 4, 5, 6].map((c) => `${c}⭐ ${Math.round((prices.filter((x) => x === c).length / N) * 100)}%`).join(', '),
  '',
  'Сколько это в игре:',
  `  гонка ≈ ${raceSec} с, в среднем ${avgPlace.toFixed(2)} ⭐ за место → ≈ ${perMin.toFixed(1)} ⭐ в минуту гонок`,
  `  телепорт экономит ≈ ${fmt(avg(toTrack))} полёта = ${(avg(toTrack) / 60 * perMin).toFixed(1)} ⭐ «заработка за то же время»; цена ${avg(prices).toFixed(1)} ⭐ ≈ ×${(avg(prices) / (avg(toTrack) / 60 * perMin)).toFixed(1)} — платишь за нетерпение, а не за выгоду`,
  `  портал вместо платного: крюк ≈ ${fmt(avg(toPortal))} вместо ≈ ${avg(prices).toFixed(1)} ⭐ — терпеливому бесплатно, торопливому за ⭐`,
  `  день: гонки до ${RACE_DAY} ⭐, обычный игрок ≈ ${dayCasual} ⭐, активный ≈ ${dayActive} ⭐ (+ ролики до ${AD_PTS * ADS_PER_DAY}, примеры до ${MATH_DAY})`,
  `  10 платных телепортов в день ≈ ${Math.round(avg(prices) * 10)} ⭐ — это ≈ ${Math.round((avg(prices) * 10) / dayCasual * 100)}% дохода обычного игрока: кто телепортируется всё время, копит на улучшения заметно дольше;`,
  `  всё дерево улучшений ${tree} ⭐ — это ≈ ${Math.round(tree / avg(prices))} платных телепортов`,
];
console.log(lines.join('\n'));
import('node:fs').then((fs) => fs.writeFileSync(new URL('../docs/teleport-balance.txt', import.meta.url), lines.join('\n') + '\n'));
