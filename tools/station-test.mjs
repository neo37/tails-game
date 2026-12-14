#!/usr/bin/env node
/** Станции трасс в космосе без браузера: участки, вход, столкновения.  node tools/station-test.mjs */
const { EXAMPLES, encode, decode, CELL } = await import('../src/race-design.js');
const { PLOT_POS, PLOTS, PLOT_KEEP, PORTAL_POS, PORTAL_R, WORLD_R, FLY, len, dot, crossed, newPilot, stepPilot } = await import('../src/world-sim.js');
const { CLOUD_POS, CLOUD_R } = await import('../src/materials.js');
const { placeStations, stationOf, hitStation, hitAny, SHIP_HIT_R } = await import('../src/station.js');
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? '✔' : '✘'} ${what}`); if (!ok) fails++; };
const dist = (a, b) => len([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);

check(PLOT_POS.length === PLOTS, `участков ${PLOT_POS.length}`);
const gaps = PLOT_POS.map((p) => Math.min(...PLOT_POS.filter((q) => q !== p).map((q) => dist(p, q))));
console.log(`до соседнего участка: от ${Math.min(...gaps).toFixed(0)} до ${Math.max(...gaps).toFixed(0)} ед.`);
check(PLOT_POS.every((p) => len(p) + PLOT_KEEP < WORLD_R), 'станции целиком внутри мира');
check(Math.min(...CLOUD_POS.flatMap((c) => PLOT_POS.map((p) => dist(c, p)))) > PLOT_KEEP + CLOUD_R, 'облака хлама не задевают участки');
check(Math.min(...PORTAL_POS.flatMap((c) => PLOT_POS.map((p) => dist(c, p)))) > PLOT_KEEP + PORTAL_R, 'порталы не задевают участки');

const codes = EXAMPLES.map(encode);
const st = placeStations(codes, [], decode);
check(st.size === Math.min(codes.length, PLOTS), `примеры трасс встали: ${st.size}`);
const half = Math.max(...[...st.values()].map((s) => dist(s.min, s.max) / 2));
check(half < PLOT_KEEP, `самая большая станция (${half.toFixed(0)} ед. от центра до угла) помещается в участок`);

for (const s of st.values()) {
  // влёт: от 200 ед. перед раструбом прямо по оси — пересекаем воронку, ни во что не врезавшись
  const g = s.gate, q = newPilot(g.pos.map((v, i) => v - g.nose[i] * 200), g.nose);
  q.v = FLY.vmax * 0.6; q.vel = q.nose.map((x) => x * q.v);
  const gates = new Map([[s.id, g]]);
  let entered = false, hit = false;
  for (let t = 0; t < 4 && !entered; t += 1 / 60) {
    const ev = stepPilot(q, { x: 0, y: 0 }, gates, 1 / 60);
    if (ev.some(([e]) => e === 'enter')) entered = true;
    else if (hitStation(s, q.p, SHIP_HIT_R)) hit = true;
  }
  check(entered && !hit, `${s.id.slice(0, 14)}…: в раструб старта влетается по прямой`);
}
const s0 = [...st.values()][0];
const k = [...s0.cells.keys()].find((x) => x !== s0.start), c = k.split(',').map(Number);
const center = c.map((v, i) => s0.origin[i] + v * CELL);
const h = hitStation(s0, center);
check(h && h.depth > CELL / 2, 'шар в середине блока — столкновение, выталкивает наружу');
const out = center.map((v, i) => v + (i === 1 ? CELL / 2 + SHIP_HIT_R + 1 : 0));
check(!hitStation(s0, out) || hitStation(s0, out).key !== k, 'над блоком на расстоянии больше радиуса — с ним не сталкиваемся');
check(!hitStation(s0, s0.start.split(',').map((v, i) => s0.origin[i] + Number(v) * CELL)), 'старт не твёрдый: через него влетают');
check(!hitAny(st, [0, 0, 0]), 'у спавна нет станций');
const gone = new Set([k]);
check(!hitStation(s0, center, SHIP_HIT_R, gone) || hitStation(s0, center, SHIP_HIT_R, gone).key !== k, 'снятый блок больше не твёрдый');
if (fails) { console.log(`\n${fails} ошибок`); process.exit(1); }
console.log('\nвсё в порядке');
