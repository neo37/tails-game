/**
 * Стройка в открытом космосе (docs/GAMEDESIGN-SPACE.md, п. 3–4). Без three.js: этот модуль читают и клиент (world.js),
 * и сервер (server/space.js), поэтому сетка, типы блоков и трофеи у трасс считаются одинаково.
 *
 * Блоки стоят на сетке с шагом CELL в любом месте космоса, хранятся на сервере — у всех пилотов мир один.
 * Свой блок можно снять (материалы возвращаются), чужой — утащить: материалы блока достаются тебе, а владелец узнаёт об этом.
 * У каждой трассы-воронки висят трофейные блоки (LOOT_PER_TRACK): их тоже можно утащить, через LOOT_REGROW они отрастают.
 * Саму трассу трогать нельзя — иначе сломается гонка по ней.
 */
import { WORLD_R, GATE_R, hash32, len } from './world-sim.js';

export const CELL = 24;                          // ребро блока
export const REACH = 90;                         // куда ставим: столько единиц перед носом
export const TAKE_R = 40;                        // забрать можно блок ближе этого к точке прицела
export const BLOCK_TYPES = [
  { id: 'iron', icon: '🔩', name: 'Железо', cost: { iron: 2 }, color: 0x9aa4b4 },
  { id: 'glass', icon: '🧊', name: 'Стекло', cost: { crystal: 1 }, color: 0x8fe9ff },
  { id: 'crystal', icon: '💎', name: 'Кристалл', cost: { crystal: 2, iron: 1 }, color: 0x6ff4ff },
  { id: 'beacon', icon: '🔆', name: 'Маяк', cost: { iron: 3, energy: 1 }, color: 0xffd84d },
];
export const typeIndex = (id) => BLOCK_TYPES.findIndex((t) => t.id === id);
export const MAX_BLOCKS = 6000;                  // во всём космосе
export const MAX_PER_BUILDER = 400;              // у одного строителя
export const CELL_LIM = Math.floor((WORLD_R - 200) / CELL);

/** Точка мира → клетка сетки [i, j, k]. */
export const cellOf = (p) => p.map((x) => Math.round(x / CELL));
export const centerOf = (c) => c.map((i) => i * CELL);
export const keyOfCell = (c) => c.join(',');
export function cellFromKey(k) {
  const c = String(k).split(',').map(Number);
  return c.length === 3 && c.every((x) => Number.isInteger(x) && Math.abs(x) <= CELL_LIM) ? c : null;
}
/** Клетка внутри мира (с запасом от края). */
export const cellOk = (c) => Array.isArray(c) && c.length === 3 && c.every((x) => Number.isInteger(x) && Math.abs(x) <= CELL_LIM) && len(centerOf(c)) < WORLD_R - 200;

/** Короткий знак строителя: по нему клиент узнаёт свои блоки, сам ключ строителя никому не уходит. */
export const ownerTag = (bid) => hash32(`builder:${bid}`).toString(36);

/* ── трофеи у трасс: LOOT_PER_TRACK блоков кольцом вокруг воронки, в её плоскости ── */
export const LOOT_PER_TRACK = 8;
export const LOOT_REGROW = 24 * 60 * 60 * 1000;
export const LOOT_RING = GATE_R + 34;
/** Трофей i трассы code: тип и место относительно воронки (в осях right/up, единицы мира). */
export function lootOf(code, i) {
  const h = hash32(`loot:${code}:${i}`);
  const a = (i / LOOT_PER_TRACK) * Math.PI * 2 + ((h & 0xff) / 0x100) * 0.3;
  const t = ['iron', 'iron', 'glass', 'crystal', 'iron', 'beacon', 'glass', 'iron'][i % 8];
  return { type: t, x: Math.cos(a) * LOOT_RING, y: Math.sin(a) * LOOT_RING, back: 12 + ((h >>> 8) & 0x1f) };
}
/** Мировая точка трофея для воронки g (pos, nose, right, up). */
export function lootPos(g, code, i) {
  const l = lootOf(code, i);
  return [0, 1, 2].map((k) => g.pos[k] + g.right[k] * l.x + g.up[k] * l.y + g.nose[k] * l.back);
}
/** Ключ трофея на сервере: короткий хеш кода трассы и номер. */
export const lootKey = (code, i) => `${hash32(String(code)).toString(36)}#${i}`;

/* ── разбор станций (docs/GAMEDESIGN-SPACE.md, п. 7.4): блоки трасс-станций можно снимать ⛏ ──
   Ключ блока — 'x,y,z' в координатах редактора трассы. Гонка по трассе от этого не меняется: дырки только в космосе. */
export const STRIP_REGROW = 6 * 60 * 60 * 1000;  // снятый блок отрастает через 6 ч
export const STRIP_SHARE = 0.4;                  // одновременно снято не больше 40 % блоков станции
export const STRIP_DAY = 60;                     // блоков трасс в день на одного игрока
/** Что даёт блок трассы по его виду (id из race-design BLOCKS). Старт и финиш не снимаются. */
export const STRIP_GIVES = {
  path: { iron: 1 }, half: { iron: 2 }, rocks: { iron: 2 },
  gate: { crystal: 1 }, bar: { crystal: 1, iron: 1 }, fork: { crystal: 1, iron: 1 },
  boost: { energy: 1 }, fan: { energy: 1 }, fanb: { energy: 1 },
};
/** Ключ клетки станции: 'x,y,z' — три целых в поле редактора. */
export const stripCell = (k) => { const c = String(k).split(',').map(Number); return c.length === 3 && c.every((x) => Number.isInteger(x) && x >= 0 && x < 64) ? c : null; };
/** Починка: половина цены снятых блоков (округляя вверх). gives — список STRIP_GIVES снятых блоков. */
export function repairCost(gives) {
  const sum = {};
  for (const g of gives) for (const [k, v] of Object.entries(g)) sum[k] = (sum[k] || 0) + v;
  for (const k of Object.keys(sum)) sum[k] = Math.ceil(sum[k] / 2);
  return sum;
}
/** Короткий ключ трассы для сервера (коды трасс целиком не храним): хеш кода. */
export const trackKey = (code) => hash32(`track:${code}`).toString(36);

/* ── стройплощадки (п. 8.2): трасса из редактора целиком на свободном участке ── */
export const BUILD_DAYS = 7 * 24 * 60 * 60 * 1000;   // срок стройки
export const BUILD_EXTEND = 24 * 60 * 60 * 1000;     // каждая чужая гонка по ней продлевает на сутки (не дальше срока)
