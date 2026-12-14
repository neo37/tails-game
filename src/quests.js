/**
 * Задания дня в открытом космосе (docs/GAMEDESIGN-SPACE.md, п. 6). Каждый день — три задания из POOL,
 * у всех игроков одни и те же (выбор из хеша даты). За каждое — ⭐, за все три — сундук с материалами.
 * Прогресс копится событиями: quests.bump('pick', 3). Без three.js и без сервера, всё на телефоне.
 */
import { hash32 } from './world-sim.js';
import { points } from './points.js';
import { materials } from './materials.js';

/** ev — событие; max: true — засчитывается лучшее значение (комбо), а не сумма. */
export const POOL = [
  { id: 'junk30', ev: 'pick', n: 30, icon: '🔩', text: 'Собери 30 кусков хлама', pts: 3 },
  { id: 'junk60', ev: 'pick', n: 60, icon: '🔩', text: 'Собери 60 кусков хлама', pts: 5 },
  { id: 'crystal4', ev: 'crystal', n: 4, icon: '💎', text: 'Найди 4 кристалла в облаках', pts: 4 },
  { id: 'combo10', ev: 'combo', n: 10, max: true, icon: '🔥', text: 'Комбо ×10: хлам без остановки', pts: 4 },
  { id: 'enter2', ev: 'enter', n: 2, icon: '🏁', text: 'Влети в 2 трассы', pts: 3 },
  { id: 'podium', ev: 'podium', n: 1, icon: '🥉', text: 'Финишируй в тройке в гонке из космоса', pts: 4 },
  { id: 'portal2', ev: 'portal', n: 2, icon: '🌀', text: 'Пролети через 2 портала', pts: 3 },
  { id: 'build5', ev: 'build', n: 5, icon: '🧱', text: 'Поставь 5 блоков', pts: 3 },
  { id: 'loot2', ev: 'loot', n: 2, icon: '⛏', text: 'Разбери 2 блока чужих трасс', pts: 3 },
  { id: 'fly15k', ev: 'fly', n: 15000, icon: '🚀', text: 'Пролети 15 000 ед.', pts: 2 },
];
export const PER_DAY = 3;
/** Сундук за все задания дня. */
export const CHEST = { iron: 6, crystal: 1, energy: 1 };

const KEY = 'tg.quests';
const today = () => new Date().toISOString().slice(0, 10);
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
const store = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* без памяти */ } };

/** Задания дня d: PER_DAY разных событий, порядок из хеша. */
export function pickFor(d) {
  const order = POOL.map((q, i) => [hash32(`quest:${d}:${i}`), q]).sort((a, b) => a[0] - b[0]);
  const out = [], evs = new Set();
  for (const [, q] of order) {
    if (out.length >= PER_DAY) break;
    if (evs.has(q.ev)) continue;
    evs.add(q.ev); out.push(q);
  }
  return out;
}

function state(d = today()) {
  const s = load();
  if (s && s.day === d) return s;
  return { day: d, prog: {}, done: [], chest: false };
}

export const quests = {
  /** [{ ...задание, prog, done }] на сегодня. */
  list(d = today()) {
    const s = state(d);
    return pickFor(d).map((q) => ({ ...q, prog: Math.min(q.n, s.prog[q.id] || 0), done: s.done.includes(q.id) }));
  },
  doneCount(d = today()) { return state(d).done.length; },
  chestTaken(d = today()) { return state(d).chest; },
  /**
   * Событие ev на amount. Возвращает { done: [задания, выполненные сейчас], chest: CHEST | null }.
   * Награды начисляются сразу: ⭐ — в points, сундук — в materials.
   */
  bump(ev, amount = 1, d = today()) {
    const res = { done: [], chest: null };
    if (!(amount > 0)) return res;
    const s = state(d);
    let changed = false;
    for (const q of pickFor(d)) {
      if (q.ev !== ev || s.done.includes(q.id)) continue;
      const was = s.prog[q.id] || 0;
      s.prog[q.id] = q.max ? Math.max(was, amount) : was + amount;
      changed = changed || s.prog[q.id] !== was;
      if (s.prog[q.id] >= q.n) { s.done.push(q.id); points.bonus(q.pts); res.done.push(q); }
    }
    if (!s.chest && s.done.length >= PER_DAY) { s.chest = true; materials.add(CHEST); res.chest = CHEST; }
    if (changed || res.done.length) store(s);
    return res;
  },
};

/* ── комбо: куски хлама подряд, без паузы длиннее COMBO_GAP ── */
export const COMBO_GAP = 1.6;
/** Пороги комбо и бонус за каждый (один раз за серию). */
export const COMBO_BONUS = [{ at: 10, got: { iron: 3 } }, { at: 20, got: { iron: 5, crystal: 1 } }];
