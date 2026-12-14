/**
 * Открытый мир: свободный полёт корабля без графики (проверка: tools/world-test.mjs).
 * В гонке корабль на рельсе (s вдоль оси трубы, x и y в сечении) — здесь наоборот: своя точка в мире,
 * своя скорость и свой базис (nose вперёд, up вверх, right вправо). Поворот — рысканье и тангаж;
 * крен только для вида. Скорость догоняет направление носа, поэтому на вираже немного проносит,
 * но потерять себя нельзя: up всё время подтягивается к мировому верху.
 *
 * Трассы стоят в мире по слотам из хеша своего кода (layout): каталог у всех один — и мир у всех один,
 * синхронизировать нечего. Влетел в воронку старта — дальше считает race-sim.js.
 */
export const WORLD_R = 11000;              // радиус шара мира (край замкнут: перелетаешь на другую сторону)
export const SHIP_R = 1.6;
export const GATE_R = 26;                 // воронка старта шире трубы: малышу нужно попасть
export const FLY = {
  vmax: 150, accel: 0.5,
  boost: 1.8, boostT: 3, boostCool: 8,     // форсаж: 3 с скорости ×1,8, перезарядка 8 с (мир больше — лететь дольше)                  // разгон: доля оставшейся до максимума скорости в секунду
  brake: 70, vmin: 14,                    // до соседней трассы ≈ 9 с: медленнее — скучно лететь
  turn: 1.25,                             // рад/с рысканья и тангажа на полном отклонении
  slip: 3.4,                              // как быстро скорость догоняет нос (меньше — сильнее проносит)
  level: 1.2,                             // возврат «верха» к мировому
  bank: 4,                                // как быстро корабль кладётся в вираж (вид)
};

/* ── вектора ── */
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export function norm(a) {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
/** Повернуть v вокруг единичной оси k на угол th (формула Родрига). */
export function rot(v, k, th) {
  const c = Math.cos(th), s = Math.sin(th), x = cross(k, v), d = dot(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}

/* ── участки: где стоят трассы-станции (src/station.js) ──
   Трасс в мире немного (PLOTS), зато каждая — настоящая станция из блоков до ≈1800 ед. в поперечнике.
   Участки на постоянных местах, разнесены жадно из кандидатов в порядке хеша. */
export const PLOTS = 20;
export const PLOT_KEEP = 1400;             // радиус станции с запасом: облака и порталы держатся дальше
export const PLOT_SPAWN = 1700;            // ближайший участок не ближе этого к спавну
export const SPAWN_GAP = PLOT_SPAWN;
export const PLOT_POS = (() => {
  const cand = [], STEP = 900, n = Math.ceil(WORLD_R / STEP);
  for (let i = -n; i <= n; i++) for (let j = -4; j <= 4; j++) for (let k = -n; k <= n; k++) {
    const p = [i * STEP, j * STEP * 1.1, k * STEP], d = len(p);
    if (d > WORLD_R - PLOT_KEEP - 300 || d < PLOT_SPAWN) continue;
    cand.push([hash32(`plot:${i}:${j}:${k}`), p]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  const far = (out, p, gap) => out.every((q) => len([q[0] - p[0], q[1] - p[1], q[2] - p[2]]) >= gap);
  // первый участок — у спавна: первую трассу видно сразу
  const out = [cand.map(([, p]) => p).find((p) => len(p) < PLOT_SPAWN + 700)];
  for (const gap of [7000, 6200, 5500, 4800, 4200, 3600, 3000]) {
    for (const [, p] of cand) { if (out.length >= PLOTS) break; if (far(out, p, gap)) out.push(p); }
    if (out.length >= PLOTS) break;
  }
  return out.sort((a, b) => len(a) - len(b));
})();
/** Расстояние от точки до ближайшего участка. */
export const plotGap = (p) => Math.min(...PLOT_POS.map((q) => len([q[0] - p[0], q[1] - p[1], q[2] - p[2]])));
/* Стройплощадки (docs/GAMEDESIGN-SPACE.md, п. 8.2): каждый второй участок, начиная со второго от спавна, — под трассы,
   построенные игроками; остальные 12 — под трассы каталога. Участки отсортированы по удалению, поэтому площадки
   разбросаны и близко, и далеко. */
export const BUILD_PLOTS = [1, 3, 5, 7, 9, 11, 13, 15];
export const CATALOG_PLOTS = Array.from({ length: PLOTS }, (_, i) => i).filter((i) => !BUILD_PLOTS.includes(i));
/* Старые имена: слоты — это участки. */
export const SLOT_POS = PLOT_POS;
export const SLOTS = PLOTS;
export const WORLD_MAX = PLOTS;

/** Какая трасса на каком участке: Map id → номер участка. Свои — в ближайшие к спавну, остальные — PLOTS свежих. */
export function plotsOf(ids, first = [], allowed = null) {
  const taken = new Set(), out = new Map();
  if (allowed) for (let n = 0; n < SLOTS; n++) if (!allowed.includes(n)) taken.add(n);   // чужие участки — заняты
  const mine = [...new Set(first.map(String))];
  const rest = [...new Set([...ids].map(String))].filter((x) => !mine.includes(x)).slice(0, Math.max(0, WORLD_MAX - mine.length));
  let near = 0;
  for (const id of mine) {                                         // свои — в ближайшие свободные участки
    while (near < SLOTS && taken.has(near)) near++;
    if (near >= SLOTS) break;
    taken.add(near); out.set(id, near++);
  }
  // участков мало и все заняты: место зависит от набора трасс, а не от порядка каталога. Трассы по хешу
  // по очереди берут лучший свободный участок из своего списка предпочтений (тоже из хеша) — новая сдвигает немногих
  for (const id of rest.sort((x, y) => hash32(x) - hash32(y))) {
    const pref = Array.from({ length: SLOTS }, (_, n) => n).sort((x, y) => hash32(`${id}#${x}`) - hash32(`${id}#${y}`));
    const n = pref.find((k) => !taken.has(k));
    if (n === undefined) break;                                    // участков больше нет
    taken.add(n); out.set(id, n);
  }
  return out;
}
/** Без станций (тесты, баланс): воронка в центре участка, направление из хеша. Станции считает src/station.js. */
export function layout(ids, first = []) {
  return new Map([...plotsOf(ids, first)].map(([id, n]) => [id, placeAt(id, n)]));
}

/** Воронка трассы id в слоте n: направление горловины тоже из хеша, поэтому мир выглядит живым. */
function placeAt(id, n) {
  const h = hash32(id);
  const a = (((h >>> 8) & 0xff) / 0x100) * Math.PI * 2;            // куда смотрит горловина
  const tilt = ((((h >>> 20) & 0xff) / 0x100) - 0.5) * 0.5;        // наклон горловины, ±0.25 рад
  const nose = norm([Math.sin(a) * Math.cos(tilt), Math.sin(tilt), Math.cos(a) * Math.cos(tilt)]);
  return gateOf(SLOT_POS[n], nose, GATE_R);
}

export function hash32(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/**
 * Куда встанет каждая трасса. ids — коды или id трасс в порядке каталога (сервер отдаёт свежие первыми):
 * порядок сохраняем, поэтому при переполнении слотов в мир попадают свежие трассы, а не те, чей код раньше
 * по алфавиту. Каталог у всех один — и мир один; место трассы считается из хеша её кода, а не из номера в списке,
 * так что новая трасса не сдвигает остальные. Два хеша в один слот — второй едет в следующий свободный.
 * first — свои трассы: им слоты у спавна, чтобы ребёнок сразу нашёл своё.
 * Трасс больше, чем слотов, — лишние остаются только в списке (races.html); сколько встало, видно по out.size.
 */
/** Воронка: точка, направление внутрь трубы и оси сечения. */
export function gateOf(pos, nose, r = GATE_R) {
  const n = norm(nose);
  let up = [0, 1, 0];
  if (Math.abs(dot(n, up)) > 0.97) up = [0, 0, 1];
  const right = norm(cross(up, n));
  return { pos: [...pos], nose: n, right, up: cross(n, right), r };
}

/* ── пилот ── */
export function newPilot(pos = [0, 0, 0], nose = [0, 0, 1]) {
  const g = gateOf(pos, nose);
  return { p: [...pos], nose: g.nose, right: g.right, up: g.up, vel: [0, 0, 0], v: 0, bank: 0 };
}

/**
 * Один шаг. input: { x, y, brake } в [-1, 1]: x — рысканье (вправо), y — тангаж (нос вверх).
 * Возвращает события: ['enter', id, { x, y, v }] | ['wrap'] (перелетел край мира на другую сторону).
 */
export function stepPilot(q, input, gates, dt) {
  const ev = [];
  const steerX = Math.max(-1, Math.min(1, input.x || 0)), steerY = Math.max(-1, Math.min(1, input.y || 0));
  if (input.brake) q.v = Math.max(FLY.vmin, q.v - FLY.brake * dt);
  else if (input.boost) q.v += (FLY.vmax * FLY.boost - q.v) * Math.min(1, FLY.accel * 4 * dt);   // форсаж: разгон резкий
  else q.v += (FLY.vmax - q.v) * FLY.accel * (q.v > FLY.vmax ? 2 : 1) * dt + (q.v < FLY.vmax * 0.1 ? 8 * dt : 0);

  // рысканье вокруг своего верха, тангаж вокруг своего правого
  if (steerX) { const th = -steerX * FLY.turn * dt; q.nose = rot(q.nose, q.up, th); q.right = rot(q.right, q.up, th); }
  // джойстик вверх — нос вверх, как в гонке (не как штурвал самолёта: детям так понятнее)
  if (steerY) { const th = -steerY * FLY.turn * dt; q.nose = rot(q.nose, q.right, th); q.up = rot(q.up, q.right, th); }
  // базис держим ортонормированным, иначе за минуту полёта он расползётся
  q.nose = norm(q.nose);
  q.right = norm(cross(q.up, q.nose));
  q.up = cross(q.nose, q.right);
  // «верх» подтягивается к мировому: кверху ногами малыш не окажется
  const w = [0, 1, 0], d = dot(q.nose, w);
  if (Math.abs(d) < 0.96) {
    const want = norm([w[0] - q.nose[0] * d, w[1] - q.nose[1] * d, w[2] - q.nose[2] * d]);
    const c = Math.max(-1, Math.min(1, dot(q.up, want)));
    const th = Math.min(Math.acos(c), FLY.level * dt);
    if (th > 1e-4) {
      const s = dot(cross(q.up, want), q.nose) >= 0 ? 1 : -1;
      q.up = norm(rot(q.up, q.nose, th * s));
      q.right = norm(cross(q.up, q.nose));
    }
  }
  q.bank += (-steerX - q.bank) * Math.min(1, FLY.bank * dt);

  // скорость догоняет нос: на вираже немного проносит наружу
  const want = [q.nose[0] * q.v, q.nose[1] * q.v, q.nose[2] * q.v], k = Math.min(1, FLY.slip * dt);
  for (let i = 0; i < 3; i++) q.vel[i] += (want[i] - q.vel[i]) * k;
  const p0 = [...q.p];
  for (let i = 0; i < 3; i++) q.p[i] += q.vel[i] * dt;

  // край мира замкнут: вылетел за шар — появляешься с противоположной стороны (точка −p), скорость та же,
  // и она уже смотрит внутрь. Отрезок p0→p рвём, чтобы влёт в воронку не считался через весь мир.
  const r = len(q.p);
  let wrapped = false;
  if (r > WORLD_R) {
    const k = (WORLD_R - 1) / r;
    for (let i = 0; i < 3; i++) q.p[i] = -q.p[i] * k;
    ev.push(['wrap']);
    wrapped = true;
  }

  const hit = !wrapped && crossed(p0, q.p, q.vel, gates);
  if (hit) ev.push(['enter', hit.id, hit]);
  return ev;
}

/**
 * Пересёк ли отрезок p0→p1 плоскость какой-нибудь воронки, двигаясь внутрь, и попал ли в её круг.
 * Возвращает { id, x, y, v } — готовое начальное состояние для race-sim (x и y в сечении трубы).
 */
export function crossed(p0, p1, vel, gates) {
  for (const [id, g] of gates) {
    const d0 = (p0[0] - g.pos[0]) * g.nose[0] + (p0[1] - g.pos[1]) * g.nose[1] + (p0[2] - g.pos[2]) * g.nose[2];
    const d1 = (p1[0] - g.pos[0]) * g.nose[0] + (p1[1] - g.pos[1]) * g.nose[1] + (p1[2] - g.pos[2]) * g.nose[2];
    if (!(d0 <= 0 && d1 > 0)) continue;
    const t = d0 === d1 ? 0 : -d0 / (d1 - d0);
    const h = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
    const l = [h[0] - g.pos[0], h[1] - g.pos[1], h[2] - g.pos[2]];
    const x = dot(l, g.right), y = dot(l, g.up);
    if (Math.hypot(x, y) > g.r - SHIP_R) continue;
    const v = dot(vel, g.nose);
    if (v <= 0) continue;
    return { id, x, y, v, gate: g };
  }
  return null;
}

/** Ближайшая воронка: { id, gate, dist, ahead } — ahead < 0, если она уже за спиной. */
export function nearest(q, gates) {
  let best = null;
  for (const [id, g] of gates) {
    const d = [g.pos[0] - q.p[0], g.pos[1] - q.p[1], g.pos[2] - q.p[2]], dist = len(d);
    if (!best || dist < best.dist) best = { id, gate: g, dist, ahead: dot(d, q.nose) };
  }
  return best;
}

/* ── телепорты ──
   Порталы — бесплатные: влетел в портал, выбрал на карте любую трассу, и тебя переносит к её старту.
   Стоят вдали от участков со станциями (plotGap), поэтому никогда не встают в чью-то трассу.
   Места — из постоянного зерна, а не из каталога: у всех одни и те же порталы, сколько бы трасс ни добавилось.
   Платный телепорт — с большой карты к выбранной трассе, цена от расстояния (teleportPrice).
   Баланс — tools/teleport-balance.mjs (вывод в docs/teleport-balance.txt). */
export const PORTALS = 24;                 // ≈ 25 с до ближайшего портала в среднем, втрое быстрее полёта к случайной трассе (баланс)
export const PORTAL_R = 45;                // шар срабатывания: в портал попадаешь с любой стороны
export const TP_BACK = 240;                // телепорт ставит корабль на столько единиц перед горловиной, носом в неё
export const TP_STEP = 3600, TP_MIN = 2, TP_MAX = 6;   // 1 ⭐ за каждые 3600 ед. пути (мир с 14.12 больше), от 2 до 6 ⭐
export const PORTAL_POS = (() => {
  const cand = [], STEP = 1000, n = Math.ceil(WORLD_R / STEP);
  for (let i = -n; i <= n; i++) for (let j = -5; j <= 5; j++) for (let k = -n; k <= n; k++) {
    const p = [i * STEP + 500, j * STEP + 300, k * STEP + 500], d = len(p);
    if (d > WORLD_R - 600 || d < 900 || plotGap(p) < PLOT_KEEP + PORTAL_R + 200) continue;
    cand.push([hash32(`portal:${i}:${j}:${k}`), p]);
  }
  // жадно: из кандидатов в порядке хеша берём только те, что далеко от уже выбранных, — порталы расходятся по всему миру
  cand.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const gap of [3600, 3000, 2400, 1800, 0]) {
    for (const [, p] of cand) {
      if (out.length >= PORTALS) break;
      if (out.every((q) => len([q[0] - p[0], q[1] - p[1], q[2] - p[2]]) >= gap) && !out.includes(p)) out.push(p);
    }
    if (out.length >= PORTALS) break;
  }
  return out;
})();
/** Цена платного телепорта на расстояние dist, ⭐. */
export const teleportPrice = (dist) => Math.max(TP_MIN, Math.min(TP_MAX, Math.ceil(dist / TP_STEP)));
/** Портал, в шар которого влетел корабль на отрезке p0→p1, или -1. */
export function portalHit(p0, p1) {
  const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], l2 = dot(d, d) || 1;
  for (let i = 0; i < PORTAL_POS.length; i++) {
    const c = PORTAL_POS[i], w = [c[0] - p0[0], c[1] - p0[1], c[2] - p0[2]];
    const t = Math.max(0, Math.min(1, dot(w, d) / l2));
    const q = [p0[0] + d[0] * t - c[0], p0[1] + d[1] * t - c[1], p0[2] + d[2] * t - c[2]];
    if (len(q) < PORTAL_R) return i;
  }
  return -1;
}
/** Перенести пилота к старту трассы: TP_BACK перед горловиной, нос в неё, половина скорости. */
export function teleport(q, gate) {
  const p = [gate.pos[0] - gate.nose[0] * TP_BACK, gate.pos[1] - gate.nose[1] * TP_BACK, gate.pos[2] - gate.nose[2] * TP_BACK];
  const g = gateOf(p, gate.nose);
  q.p = p; q.nose = g.nose; q.right = g.right; q.up = g.up; q.bank = 0;
  q.v = Math.max(q.v, FLY.vmax * 0.5);
  q.vel = [q.nose[0] * q.v, q.nose[1] * q.v, q.nose[2] * q.v];
  return q;
}
