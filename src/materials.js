/**
 * Материалы для стройки: 🔩 железо, 💎 кристаллы, ⚡ энергия (docs/GAMEDESIGN-SPACE.md, п. 3).
 * Без three.js и без сервера: облака хлама в космосе у всех в одних местах (из хеша), а что ты уже собрал,
 * хранится на телефоне (localStorage), как ⭐. Облако, из которого брал, наполняется снова через CLOUD_REFILL.
 * Баланс — tools/materials-balance.mjs (вывод в docs/materials-balance.txt).
 */
import { WORLD_R, len, hash32, plotGap, PLOT_KEEP, PORTAL_POS, PORTAL_R } from './world-sim.js';

export const MATS = [
  { id: 'iron', icon: '🔩', name: 'Железо' },
  { id: 'crystal', icon: '💎', name: 'Кристаллы' },
  { id: 'energy', icon: '⚡', name: 'Энергия' },
];
export const CLOUDS = 90;                  // облаков хлама по всему миру (мир с 14.12.2026 больше — облаков тоже)
export const CHUNKS = 24;                  // кусков в облаке
export const CLOUD_R = 150;                // радиус облака: прицельный пролёт берёт ≈ 12 кусков из 24, небрежный ≈ 6
export const MAGNET_R = 80;                // кусок ближе этого к кораблю притягивается и засчитывается
export const CRYSTAL_SHARE = 0.15;         // доля кристаллов среди кусков, остальное — железо
export const CLOUD_REFILL = 30 * 60 * 1000;
/** Награды за гонку по месту (1-е, 2-е, 3-е, остальные) и сколько гонок в день награждается. */
export const RACE_MATS = [{ crystal: 2, iron: 2, energy: 1 }, { crystal: 1, iron: 2 }, { iron: 2 }, { iron: 1 }];
export const RACE_MATS_DAY = 10;
export const PORTAL_ENERGY = 2;            // первый влёт в портал за день

/* ── где облака ──
   Кандидаты на решётке по всему шару; облако держится дальше PLOT_KEEP от участков со станциями и в стороне от порталов.
   Из кандидатов жадно берём разнесённые. */
export const CLOUD_POS = (() => {
  const cand = [], STEP = 1000, n = Math.ceil(WORLD_R / STEP);
  for (let i = -n; i <= n; i++) for (let j = -5; j <= 5; j++) for (let k = -n; k <= n; k++) {
    const p = [i * STEP, j * STEP * 1.1, k * STEP], d = len(p);
    if (d > WORLD_R - 500 || d < 600 || plotGap(p) < PLOT_KEEP + CLOUD_R + 100) continue;
    if (PORTAL_POS.some((q) => len([q[0] - p[0], q[1] - p[1], q[2] - p[2]]) < PORTAL_R + CLOUD_R + 300)) continue;
    cand.push([hash32(`cloud:${i}:${j}:${k}`), p]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const gap of [3000, 2400, 1800, 1200, 0]) {
    for (const [, p] of cand) {
      if (out.length >= CLOUDS) break;
      if (!out.includes(p) && out.every((q) => len([q[0] - p[0], q[1] - p[1], q[2] - p[2]]) >= gap)) out.push(p);
    }
    if (out.length >= CLOUDS) break;
  }
  return out;
})();

/** Куски облака c: [{ pos, type, spin }], всегда одни и те же. */
export function chunksOf(c) {
  const center = CLOUD_POS[c], out = [];
  for (let i = 0; i < CHUNKS; i++) {
    const h = hash32(`chunk:${c}:${i}`), h2 = hash32(`chunk2:${c}:${i}`);
    const u = ((h & 0xffff) / 0x10000) * 2 - 1, a = ((h >>> 16) / 0x10000) * Math.PI * 2;
    const r = CLOUD_R * Math.cbrt(((h2 & 0xffff) + 1) / 0x10001), s = Math.sqrt(1 - u * u);
    out.push({
      pos: [center[0] + r * s * Math.cos(a), center[1] + r * u * 0.6, center[2] + r * s * Math.sin(a)],
      type: ((h2 >>> 16) / 0x10000) < CRYSTAL_SHARE ? 'crystal' : 'iron',
      spin: 0.3 + ((h2 >>> 24) / 0x100) * 1.2,
    });
  }
  return out;
}
export const CHUNK_LIST = CLOUD_POS.map((_, c) => chunksOf(c));

/* ── запас на телефоне ── */
const KEY = 'tg.mats';
const day = () => new Date().toISOString().slice(0, 10);
const empty = () => ({ iron: 0, crystal: 0, energy: 0, got: {}, races: {}, portal: '' });
const load = () => { try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { return empty(); } };
const store = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* без памяти */ } };

/** Что из облака уже взято: { t: когда взят первый кусок, m: битовая маска кусков }. Старое — облако снова полное. */
function cloudState(s, c, now) {
  const g = s.got[c];
  if (!g || now - g.t > CLOUD_REFILL) return { t: 0, m: 0 };
  return g;
}

export const materials = {
  state: load,
  /** Запас: { iron, crystal, energy }. */
  stock() { const s = load(); return { iron: s.iron, crystal: s.crystal, energy: s.energy }; },
  /** Взят ли кусок i облака c. */
  taken(c, i, now = Date.now()) { return (cloudState(load(), c, now).m >>> i) & 1; },
  /** Маски всех облаков разом (для отрисовки): массив чисел. */
  masks(now = Date.now()) { const s = load(); return CLOUD_POS.map((_, c) => cloudState(s, c, now).m); },
  /** Подобрать кусок: +1 материал. Возвращает тип или '' (уже взят). */
  pick(c, i, now = Date.now()) {
    const s = load(), g = cloudState(s, c, now);
    if ((g.m >>> i) & 1) return '';
    const type = CHUNK_LIST[c][i].type;
    s.got[c] = { t: g.t || now, m: (g.m | (1 << i)) >>> 0 };
    s[type]++;
    store(s);
    return type;
  },
  /** Награда за место в гонке, не больше RACE_MATS_DAY гонок в день. Возвращает { iron, … } или null. */
  raceReward(place) {
    const s = load(), d = day();
    s.races = { [d]: (s.races || {})[d] || 0 };
    if (s.races[d] >= RACE_MATS_DAY || !(place > 0)) return null;
    const r = RACE_MATS[Math.min(place, RACE_MATS.length) - 1];
    s.races[d]++;
    for (const [k, v] of Object.entries(r)) s[k] += v;
    store(s);
    return r;
  },
  /** Первый влёт в портал за день: +PORTAL_ENERGY ⚡. Возвращает, сколько дали. */
  portalReward() {
    const s = load(), d = day();
    if (s.portal === d) return 0;
    s.portal = d; s.energy += PORTAL_ENERGY;
    store(s);
    return PORTAL_ENERGY;
  },
  /** Добавить { iron, crystal, energy }: возврат за снятый блок, утащенное, отказ сервера. */
  add(got) {
    const s = load();
    for (const [k, v] of Object.entries(got)) if (k in s && v > 0) s[k] += v;
    store(s);
  },
  /** Хватает ли на { iron, … }. */
  has(cost) { const s = load(); return Object.entries(cost).every(([k, v]) => (s[k] || 0) >= v); },
  /** Потратить { iron, crystal, energy }: false — не хватает. */
  spend(cost) {
    const s = load();
    for (const [k, v] of Object.entries(cost)) if ((s[k] || 0) < v) return false;
    for (const [k, v] of Object.entries(cost)) s[k] -= v;
    store(s);
    return true;
  },
};
/** «🔩 3 · 💎 1» для подписи. */
export const fmtMats = (m) => MATS.filter((x) => m[x.id]).map((x) => `${x.icon} ${m[x.id]}`).join(' · ');
