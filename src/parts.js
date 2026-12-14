/**
 * Детали трасс 🧩 (docs/GAMEDESIGN-SPACE.md, п. 8.1): трюм на устройстве. Деталь — блок трассы определённого вида.
 * ⛏ снял блок станции — получил эту деталь. Построить трассу из редактора на стройплощадке — нужно столько деталей
 * каждого вида, сколько в ней блоков; недостающие докрафчиваются из материалов (CRAFT). Старт и финиш бесплатные.
 * Без three.js и DOM: читают и клиент, и тесты.
 */
import { BLOCKS } from './race-design.js';

/** Цена крафта одной детали по id вида блока. Вида нет в списке — деталь бесплатная (старт, финиш). */
export const CRAFT = {
  path: { iron: 2 }, half: { iron: 3 }, rocks: { iron: 3 },
  gate: { crystal: 1, iron: 2 }, bar: { crystal: 1, iron: 2 }, fork: { crystal: 2, iron: 2 },
  boost: { energy: 1, iron: 2 }, fan: { energy: 1, iron: 2 }, fanb: { energy: 1, iron: 2 },
};
export const isPart = (id) => !!CRAFT[id];
export const PART_MAX = 999;                         // одного вида в трюме

/** Сколько деталей каждого вида нужно на трассу: { id вида: n }. */
export function partsOf(design) {
  const need = {};
  for (const t of design.blocks.values()) {
    const id = BLOCKS[t]?.id;
    if (isPart(id)) need[id] = (need[id] || 0) + 1;
  }
  return need;
}

/** План постройки: чего не хватает и сколько стоит докрафтить. have — трюм { id: n }. */
export function buildPlan(design, have) {
  const need = partsOf(design), missing = {}, craft = {};
  let total = 0, short = 0;
  for (const [id, n] of Object.entries(need)) {
    total += n;
    const miss = Math.max(0, n - (have[id] || 0));
    if (!miss) continue;
    missing[id] = miss; short += miss;
    for (const [m, v] of Object.entries(CRAFT[id])) craft[m] = (craft[m] || 0) + v * miss;
  }
  return { need, missing, craft, total, short };
}

const KEY = 'tg.parts';
const store = typeof localStorage === 'undefined' ? null : localStorage;
let mem = {};
function load() {
  try { const d = JSON.parse(store?.getItem(KEY) || 'null'); if (d && typeof d === 'object') return d; } catch (e) { /* испорчено */ }
  return mem;
}
function keep(d) { mem = d; try { store?.setItem(KEY, JSON.stringify(d)); } catch (e) { /* без памяти */ } }

export const parts = {
  all() { return { ...load() }; },
  count() { return Object.values(load()).reduce((a, b) => a + b, 0); },
  add(id, n = 1) {
    if (!isPart(id) || !(n > 0)) return;
    const d = load(); d[id] = Math.min(PART_MAX, (d[id] || 0) + n); keep(d);
  },
  /** Вернуть детали за трассу: { id: n }. */
  addAll(list) { const d = load(); for (const [id, n] of Object.entries(list)) if (isPart(id) && n > 0) d[id] = Math.min(PART_MAX, (d[id] || 0) + n); keep(d); },
  /** Списать детали; не хватает — ничего не списывает и возвращает false. */
  spend(list) {
    const d = load();
    if (Object.entries(list).some(([id, n]) => (d[id] || 0) < n)) return false;
    for (const [id, n] of Object.entries(list)) { d[id] -= n; if (!d[id]) delete d[id]; }
    keep(d);
    return true;
  },
};
/** Короткая подпись детали: «🧩 Ворота». */
export const partName = (id) => BLOCKS.find((b) => b.id === id)?.name || id;
