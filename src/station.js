/**
 * Трассы в космосе — настоящие станции из блоков (docs/GAMEDESIGN-SPACE.md, п. 7).
 * Каждая трасса из каталога стоит на одном из PLOTS участков в натуральную величину: блок 28 ед., как в редакторе.
 * Вход — раструб у блока старта: пересёк его внутрь — начинается гонка. Остальные блоки твёрдые: в них врезаются.
 * Без three.js: этим же модулем пользуются тесты и баланс.
 */
import { BLOCKS, T, CELL, xyzOf } from './race-design.js';
import { GATE_R, len, gateOf, PLOT_POS, plotsOf } from './world-sim.js';

export { CELL };
export { PLOTS, PLOT_POS, PLOT_KEEP } from './world-sim.js';
export const SHIP_HIT_R = 3;               // корабль для столкновений — шар
/** Удар: быстрее CRASH_V (доля от максимальной скорости) — корабль рассыпается, медленнее — просто отскок. */
export const CRASH_V = 0.4;
export const SPACE_CRASH = { ghost: 1.8, keep: 0.62, bounce: 0.35, drop: 2 };

/** Какая трасса на каком участке — та же расстановка, что в world-sim (plotsOf). */
export const plotsFor = plotsOf;

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const ck = (x, y, z) => `${x},${y},${z}`;

/**
 * Станция трассы design на участке plot: { id, plot, origin, cells: Map 'x,y,z' → тип, start, gate, min, max }.
 * Координаты клетки (x, y, z) из редактора; центр клетки в мире — origin + (x, y, z)·CELL. Станция по центру участка.
 */
export function stationOf(id, design, plot) {
  const cells = new Map();
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], start = null;
  for (const [k, t] of design.blocks) {
    const c = xyzOf(k);
    cells.set(ck(...c), t);
    if (t === T.start) start = c;
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i]); hi[i] = Math.max(hi[i], c[i]); }
  }
  const center = PLOT_POS[plot];
  const origin = [0, 1, 2].map((i) => center[i] - ((lo[i] + hi[i]) / 2) * CELL);
  const at = (c) => [0, 1, 2].map((i) => origin[i] + c[i] * CELL);
  const st = { id, plot, origin, cells, start: start ? ck(...start) : '', gate: null,
    min: at(lo).map((v) => v - CELL / 2), max: at(hi).map((v) => v + CELL / 2), size: cells.size };
  if (start) {
    // куда трасса уходит из старта: соседний блок; вход — с противоположной стороны, если там свободно
    const out = DIRS.find((d) => cells.has(ck(start[0] + d[0], start[1] + d[1], start[2] + d[2]))) || [0, 0, 1];
    let face = out.map((v) => -v);
    if (cells.has(ck(start[0] + face[0], start[1] + face[1], start[2] + face[2]))) {
      face = DIRS.find((d) => !cells.has(ck(start[0] + d[0], start[1] + d[1], start[2] + d[2]))) || face;
    }
    const c = at(start);
    st.gate = gateOf([0, 1, 2].map((i) => c[i] + face[i] * CELL * 0.5), face.map((v) => -v), GATE_R);
  }
  return st;
}

/** Расставить трассы: Map id → станция. designOf(id) — разобранная трасса (decode). */
export function placeStations(ids, mine, designOf, allowed = null) {
  const out = new Map();
  for (const [id, plot] of plotsFor(ids, mine, allowed)) {
    const d = designOf(id);
    if (d && d.blocks.size) out.set(id, stationOf(id, d, plot));
  }
  return out;
}

/** Твёрдая ли клетка: всё, кроме старта и снятых блоков (gone — множество 'x,y,z'). */
export const solid = (st, key, gone) => st.cells.has(key) && key !== st.start && !(gone && gone.has(key));

/**
 * Шар (p, r) против блоков станции. Возвращает самое глубокое пересечение { n — нормаль наружу, depth, key } или null.
 * Проверяются только клетки, которые шар может задеть.
 */
export function hitStation(st, p, r = SHIP_HIT_R, gone = null) {
  if (p[0] < st.min[0] - r || p[1] < st.min[1] - r || p[2] < st.min[2] - r ||
      p[0] > st.max[0] + r || p[1] > st.max[1] + r || p[2] > st.max[2] + r) return null;
  const h = CELL / 2, f = (i) => (p[i] - st.origin[i]) / CELL;
  let best = null;
  for (let x = Math.round(f(0) - r / CELL); x <= Math.round(f(0) + r / CELL); x++)
  for (let y = Math.round(f(1) - r / CELL); y <= Math.round(f(1) + r / CELL); y++)
  for (let z = Math.round(f(2) - r / CELL); z <= Math.round(f(2) + r / CELL); z++) {
    const key = ck(x, y, z);
    if (!solid(st, key, gone)) continue;
    const c = [st.origin[0] + x * CELL, st.origin[1] + y * CELL, st.origin[2] + z * CELL];
    const q = [0, 1, 2].map((i) => Math.max(c[i] - h, Math.min(c[i] + h, p[i])));   // ближайшая точка куба
    const d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], l = len(d);
    let n, depth;
    if (l > 1e-6) { if (l >= r) continue; n = d.map((v) => v / l); depth = r - l; }
    else {                                                                          // центр внутри куба: выталкиваем по ближайшей грани
      const o = [0, 1, 2].map((i) => p[i] - c[i]), a = o.map(Math.abs), i = a.indexOf(Math.max(...a));
      n = [0, 0, 0]; n[i] = Math.sign(o[i]) || 1; depth = h - a[i] + r;
    }
    if (!best || depth > best.depth) best = { n, depth, key };
  }
  return best;
}

/** Столкновение корабля со всеми станциями: { n, depth, key, st } или null. Станции далеко — сразу мимо. */
export function hitAny(stations, p, r = SHIP_HIT_R, goneOf = () => null) {
  for (const st of stations.values()) {
    const h = hitStation(st, p, r, goneOf(st.id));
    if (h) return { ...h, st };
  }
  return null;
}

/** Какой блок трассы какого вида: для отрисовки и подписи. */
export const blockOf = (t) => BLOCKS[t];
