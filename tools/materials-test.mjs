#!/usr/bin/env node
/** Проверка материалов без браузера: облака не задевают трассы и порталы, сбор, наполнение, награды.  node tools/materials-test.mjs */
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { CLOUDS, CLOUD_POS, CHUNK_LIST, CHUNKS, CLOUD_R, MAGNET_R, CLOUD_REFILL, RACE_MATS_DAY, materials } = await import('../src/materials.js');
const { SLOT_POS, PORTAL_POS, PORTAL_R, WORLD_R, len } = await import('../src/world-sim.js');
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? '✔' : '✘'} ${what}`); if (!ok) fails++; };
const dist = (a, b) => len([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);

check(CLOUD_POS.length === CLOUDS, `облаков ${CLOUD_POS.length} из ${CLOUDS}`);
check(CHUNK_LIST.every((l) => l.length === CHUNKS), `в каждом по ${CHUNKS} кусков`);
const toSlot = Math.min(...CLOUD_POS.flatMap((c) => SLOT_POS.map((s) => dist(c, s))));
check(toSlot - CLOUD_R > 290 + 30, `облако не задевает воронку и трубку за ней: ${toSlot.toFixed(0)} до центра слота`);
const toPortal = Math.min(...CLOUD_POS.flatMap((c) => PORTAL_POS.map((p) => dist(c, p))));
check(toPortal - CLOUD_R > PORTAL_R + 40, `облако не задевает портал: ${toPortal.toFixed(0)}`);
check(CLOUD_POS.every((c) => len(c) + CLOUD_R < WORLD_R), 'облака внутри мира');
check(CHUNK_LIST.every((l, c) => l.every((ch) => dist(ch.pos, CLOUD_POS[c]) <= CLOUD_R + 1e-6)), 'куски внутри своего облака');
const crystals = CHUNK_LIST.flat().filter((x) => x.type === 'crystal').length / (CLOUDS * CHUNKS);
check(crystals > 0.08 && crystals < 0.25, `кристаллов ${Math.round(crystals * 100)}%`);

const t0 = 1_000_000;
const ty = materials.pick(0, 3, t0);
check(ty === CHUNK_LIST[0][3].type && materials.stock()[ty] === 1, 'подобрал кусок — +1 материал');
check(materials.pick(0, 3, t0 + 1000) === '', 'тот же кусок второй раз не берётся');
check(materials.pick(0, 3, t0 + CLOUD_REFILL + 1) !== '', 'через время облако наполняется снова');
for (let i = 0; i < RACE_MATS_DAY; i++) materials.raceReward(1);
const before = materials.stock();
check(materials.raceReward(1) === null && materials.stock().crystal === before.crystal, `больше ${RACE_MATS_DAY} гонок в день материалов не дают`);
check(materials.portalReward() > 0 && materials.portalReward() === 0, 'энергия за портал — раз в день');
check(!materials.spend({ crystal: 99999 }) && materials.spend({ iron: 1 }), 'тратить можно только то, что есть');
console.log(fails ? `\n${fails} проверок не прошло` : '\nвсё в порядке');
process.exit(fails ? 1 : 0);
