/**
 * Открытый космос: летаешь своим кораблём среди трасс, которые построили игроки.
 * Физика полёта и расстановка — world-sim.js; трассы берём из того же каталога, что и races.html,
 * место каждой считается из хеша её кода, поэтому мир у всех одинаковый и синхронизировать нечего.
 * Влетел в кольцо старта — открывается гонка по этой трассе (race.html?code=…&from=world).
 */
import * as THREE from 'three';
import { Joystick } from './runner.js';
import { me as myProfile, apiBase, Net } from './net.js';
import { makeShip, addFlames } from './ships.js';
import { parseKit } from './shop.js';
import { decode, trackName, DIFFS, EXAMPLES, encode, myRaces, analyze } from './race-design.js';
import { TUBE_R } from './race-sim.js';
import { FLY, WORLD_R, GATE_R, layout, newPilot, stepPilot, nearest, len, dot, norm, cross, PORTAL_POS, PORTAL_R, portalHit, teleport, teleportPrice, CATALOG_PLOTS, BUILD_PLOTS, PLOT_POS } from './world-sim.js';
import { points } from './points.js';
import { materials, CLOUD_POS, CHUNK_LIST, CHUNKS, MAGNET_R, CLOUD_R, MATS } from './materials.js';
import { audio } from './audio.js';
import { quests, COMBO_GAP, COMBO_BONUS, CHEST } from './quests.js';
import { placeStations, stationOf, hitAny, CRASH_V, SPACE_CRASH, SHIP_HIT_R, CELL as TCELL } from './station.js';
import { parts, partsOf, buildPlan, partName, CRAFT } from './parts.js';
import { CANVAS } from './block-art.js';
import { BLOCKS } from './race-design.js';
import { fracture, DENSITY } from './debris.js';
import { SpaceDebris } from './space-debris.js';
import { CELL, REACH, TAKE_R, BLOCK_TYPES, MAX_BLOCKS, LOOT_PER_TRACK, cellOf, centerOf, keyOfCell, cellFromKey, lootPos, lootOf, lootKey, STRIP_REGROW, STRIP_GIVES, repairCost, trackKey } from './build.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const profile = myProfile();
try { localStorage.setItem('tails.choice', 'world'); } catch (e) { /* без памяти */ }

function toast(text, ms = 2200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

/* ── каталог трасс ──
   Сервер отдаёт свежие первыми — этот порядок и уходит в layout: при переполнении слотов
   в мире оказываются новые трассы, а не те, чей код раньше по алфавиту. Нет сети — летаем по примерам. */
async function catalog() {
  const out = [];
  const seen = new Set();
  const add = (code) => {
    const s = String(code || '');
    if (!s || seen.has(s)) return;
    const design = decode(s);
    if (!design) return;
    seen.add(s);
    out.push({ code: s, design, name: trackName(design), diff: design.d });
  };
  try {
    const ac = new AbortController();                 // AbortSignal.timeout есть не во всех WebView
    const bell = setTimeout(() => ac.abort(), 6000);
    const r = await fetch(`${apiBase()}api/tracks`, { signal: ac.signal });
    const j = await r.json();
    clearTimeout(bell);
    for (const t of j.tracks || []) add(t.code);
  } catch (e) {
    toast('Космос без сети: летаем по трассам-примерам');
  }
  if (!out.length) for (const d of EXAMPLES) add(encode(d));
  return out;
}

const mineCodes = myRaces.list().map((x) => x.code).filter((c) => decode(c));
const tracks = await catalog();
for (const t of tracks) if (mineCodes.includes(t.code)) t.mine = true;

const byCode0 = new Map(tracks.map((t) => [t.code, t]));
/* трассы каталога — станции из блоков на своих 12 участках (src/station.js); вход в гонку — раструб у старта.
   Свои неопубликованные трассы сами в космос не попадают: их строят на стройплощадках (п. 8.2) — тогда у всех
   пилотов станции стоят одинаково. Стройки приходят с сервера и добавляются на ходу (addStation). */
const stations = placeStations(tracks.map((t) => t.code), [], (c) => (byCode0.get(c) || {}).design || decode(c), CATALOG_PLOTS);
const gates = new Map([...stations].filter(([, st]) => st.gate).map(([id, st]) => [id, st.gate]));
const byCode = byCode0;
$('found').textContent = String(gates.size);
$('load-bar').style.width = '40%';

/* ── сцена ── */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04051a);
const camera = new THREE.PerspectiveCamera(62, 1, 0.4, 24000);
scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x30204a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(0.4, 1, 0.7);
scene.add(sun);

const rnd = (() => { let a = 20261127; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();

/* небо летит вместе с камерой: звёзды и туманности бесконечно далеко */
const sky = new THREE.Group();
scene.add(sky);
const blobTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d'), gr = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, '#ffffffcc'); gr.addColorStop(0.45, '#ffffff33'); gr.addColorStop(1, '#ffffff00');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
{
  const n = 2600, p = new Float32Array(n * 3), c = new Float32Array(n * 3), col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.283, r = Math.sqrt(1 - u * u);
    p.set([r * Math.cos(a) * 1500, u * 1500, r * Math.sin(a) * 1500], i * 3);
    col.setHSL(0.55 + rnd() * 0.15, 0.6, 0.72 + rnd() * 0.28);
    c.set([col.r, col.g, col.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  sky.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  for (const [color, x, y, z, s] of [[0x7a3dff, 700, 240, -1000, 1300], [0xff3d9a, -900, -160, -800, 1100], [0x25c4ff, 300, -700, -1000, 1000], [0x5c6cff, -500, 600, 800, 1200], [0xff7a3d, 900, -300, 700, 900]]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: blobTex, color, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.set(x, y, z); sp.scale.setScalar(s);
    sky.add(sp);
  }
}

/* край мира замкнут (перелетаешь на другую сторону); сетка-сфера проступает у края, чтобы переход не был внезапным */
const edgeNet = new THREE.Mesh(
  new THREE.SphereGeometry(WORLD_R, 36, 24),
  new THREE.MeshBasicMaterial({ color: 0x3a6cff, wireframe: true, transparent: true, opacity: 0, depthWrite: false }),
);
edgeNet.visible = false;
scene.add(edgeNet);

/* ── воронки старта ── */
const DIFF_COLOR = { easy: 0x5cff7a, mid: 0xffd84d, hard: 0xff5c7a };
const ringGeo = new THREE.TorusGeometry(GATE_R, 1.6, 8, 40);
const mats = {}, glows = {};
for (const [d, c] of Object.entries(DIFF_COLOR)) {
  mats[d] = {
    ring: new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.8, roughness: 0.4 }),
    tube: new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.25, roughness: 0.6, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  };
  glows[d] = new THREE.SpriteMaterial({ map: blobTex, color: c, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
}
const mineRing = new THREE.MeshStandardMaterial({ color: 0x9cf6ff, emissive: 0x9cf6ff, emissiveIntensity: 1.1, roughness: 0.3 });
const gateNodes = [];
const _m4 = new THREE.Matrix4();
for (const [code, g] of gates) addGateNode(code, g);
function addGateNode(code, g) {
  const t = byCode.get(code);
  const d = (t && DIFF_COLOR[t.diff]) ? t.diff : 'easy';
  const node = new THREE.Group();
  node.position.set(...g.pos);
  _m4.makeBasis(new THREE.Vector3(...g.right), new THREE.Vector3(...g.up), new THREE.Vector3(...g.nose));
  node.quaternion.setFromRotationMatrix(_m4);
  node.add(new THREE.Mesh(ringGeo, t && t.mine ? mineRing : mats[d].ring));
  const glow = new THREE.Sprite(glows[d]);
  glow.scale.setScalar(150);
  node.add(glow);
  scene.add(node);
  gateNodes.push({ code, node, gate: g, ring: node.children[0] });
}
/* ── станции: блоки трасс в натуральную величину, по InstancedMesh на вид блока для всех станций сразу ── */
const stationMesh = [];
{
  const geo = new THREE.BoxGeometry(TCELL, TCELL, TCELL);
  const count = BLOCKS.map(() => 0);
  for (const st of stations.values()) for (const t of st.cells.values()) count[t]++;
  BLOCKS.forEach((b, t) => {
    const tex = new THREE.CanvasTexture(CANVAS[t]);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
    // запас на стройки: 8 площадок по ≈ 150 блоков вида в худшем случае; не хватит — пересоздадим (growStationMesh)
    const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ map: tex, emissive: 0x223355, emissiveIntensity: 0.35 }), count[t] + 400);
    m.count = 0; m.frustumCulled = false;
    scene.add(m);
    stationMesh[t] = m;
  });
}
const _so = new THREE.Object3D();
/* разбор станций (п. 7.4): код трассы → Map 'x,y,z' → когда блок отрастёт (часы этого телефона) */
const stripGone = new Map();
const byTrackKey = new Map([...stations.keys()].map((c) => [trackKey(c), c]));   // сервер шлёт ключ трассы, а не код
const goneOf = (id) => stripGone.get(id) || null;
const stripWarnAt = new Map();                          // код своей трассы → когда последний раз предупреждали
/* починка своей станции: подлетел ближе REPAIR_R — кнопка «🔧 Починить» за половину цены снятого */
const REPAIR_R = 900;
let repairCode = '', repairPrice = null;
function repairUi() {
  repairCode = ''; repairPrice = null;
  if (spaceState === 'in') for (const [code, m] of stripGone) {
    const st = stations.get(code), t = byCode0.get(code);
    if (!st || !t || !t.mine || !m.size) continue;
    const c = st.min.map((v, i) => (v + st.max[i]) / 2);
    if (len([c[0] - pilot.p[0], c[1] - pilot.p[1], c[2] - pilot.p[2]]) > REPAIR_R + len([st.max[0] - c[0], st.max[1] - c[1], st.max[2] - c[2]])) continue;
    repairCode = code;
    repairPrice = repairCost([...m.keys()].map((k) => STRIP_GIVES[BLOCKS[st.cells.get(k)]?.id] || {}));
    break;
  }
  const btn = $('btn-repair');
  btn.hidden = !repairCode;
  if (repairCode) btn.textContent = `🔧 Починить «${byCode0.get(repairCode).name}» · ${fmtCost(repairPrice)}`;
}
function regrowStrips() {
  const now = Date.now();
  let changed = false;
  for (const [code, m] of stripGone) {
    for (const [k, until] of m) if (now >= until) { m.delete(k); changed = true; }
    if (!m.size) stripGone.delete(code);
  }
  if (changed) redrawStations();
}
function growStationMesh() {
  const count = BLOCKS.map(() => 0);
  for (const st of stations.values()) for (const t of st.cells.values()) count[t]++;
  stationMesh.forEach((m, t) => {
    if (count[t] <= m.instanceMatrix.count) return;
    const n = new THREE.InstancedMesh(m.geometry, m.material, count[t] + 400);
    n.count = 0; n.frustumCulled = false;
    scene.remove(m); scene.add(n); stationMesh[t] = n;
  });
}
function redrawStations() {
  growStationMesh();
  stationMesh.forEach((m) => { m.count = 0; });
  for (const st of stations.values()) for (const [k, t] of st.cells) {
    if (stripGone.get(st.id)?.has(k)) continue;
    const c = k.split(',').map(Number);
    _so.position.set(st.origin[0] + c[0] * TCELL, st.origin[1] + c[1] * TCELL, st.origin[2] + c[2] * TCELL);
    _so.updateMatrix();
    stationMesh[t].setMatrixAt(stationMesh[t].count++, _so.matrix);
  }
  stationMesh.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
}
redrawStations();
/* ── порталы: бесплатный телепорт к любой трассе. Два кольца крест-накрест — видно с любой стороны ── */
const portalMat = new THREE.MeshStandardMaterial({ color: 0xb36bff, emissive: 0xb36bff, emissiveIntensity: 1.2, roughness: 0.3 });
const portalCore = new THREE.MeshBasicMaterial({ color: 0xd9b8ff, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
const portalGlow = new THREE.SpriteMaterial({ map: blobTex, color: 0xb36bff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
const portalRingGeo = new THREE.TorusGeometry(PORTAL_R, 2.4, 8, 48);
const portalNodes = PORTAL_POS.map((p) => {
  const node = new THREE.Group();
  node.position.set(...p);
  const a = new THREE.Mesh(portalRingGeo, portalMat), b = new THREE.Mesh(portalRingGeo, portalMat);
  b.rotation.y = Math.PI / 2;
  node.add(a, b, new THREE.Mesh(new THREE.SphereGeometry(PORTAL_R * 0.8, 20, 14), portalCore));
  const glow = new THREE.Sprite(portalGlow);
  glow.scale.setScalar(260);
  node.add(glow);
  scene.add(node);
  return node;
});
/* ── облака хлама: куски железа и кристаллов (src/materials.js). Один InstancedMesh на тип, взятые — с нулевым масштабом ── */
const chunkGeo = { iron: new THREE.DodecahedronGeometry(7, 0), crystal: new THREE.OctahedronGeometry(8, 0) };
const chunkMat = {
  iron: new THREE.MeshStandardMaterial({ color: 0x9aa4b4, metalness: 0.7, roughness: 0.45, emissive: 0x1c2230 }),
  crystal: new THREE.MeshStandardMaterial({ color: 0x6ff4ff, emissive: 0x2fb8ff, emissiveIntensity: 0.9, roughness: 0.2 }),
};
const chunkSlot = [];                                   // [облако][кусок] → [тип, индекс в его InstancedMesh]
const chunkMesh = {};
{
  const count = { iron: 0, crystal: 0 };
  for (const list of CHUNK_LIST) for (const ch of list) count[ch.type]++;
  for (const k of Object.keys(count)) {
    chunkMesh[k] = new THREE.InstancedMesh(chunkGeo[k], chunkMat[k], count[k]);
    chunkMesh[k].frustumCulled = false;
    scene.add(chunkMesh[k]);
  }
  const used = { iron: 0, crystal: 0 }, masks = materials.masks(), o = new THREE.Object3D();
  CHUNK_LIST.forEach((list, c) => {
    chunkSlot[c] = list.map((ch, i) => {
      const n = used[ch.type]++;
      o.position.set(...ch.pos);
      o.rotation.set(ch.spin * 3, ch.spin * 5, ch.spin * 7);
      o.scale.setScalar((masks[c] >>> i) & 1 ? 0 : 1);
      o.updateMatrix();
      chunkMesh[ch.type].setMatrixAt(n, o.matrix);
      return [ch.type, n];
    });
  });
  // туманная подсветка облака: видно издалека, куда лететь за хламом
  const cloudGlow = new THREE.SpriteMaterial({ map: blobTex, color: 0x8fa6c8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const p of CLOUD_POS) { const sp = new THREE.Sprite(cloudGlow); sp.position.set(...p); sp.scale.setScalar(CLOUD_R * 3.2); scene.add(sp); }
}
const _hide = new THREE.Matrix4().makeScale(0, 0, 0);
function hideChunk(c, i) {
  const [type, n] = chunkSlot[c][i];
  chunkMesh[type].setMatrixAt(n, _hide);
  chunkMesh[type].instanceMatrix.needsUpdate = true;
}
/* облако снова полное — возвращаем куски (раз в несколько секунд, по маскам из памяти) */
let refillAt = 0;
function refillClouds() {
  const masks = materials.masks(), o = new THREE.Object3D();
  CHUNK_LIST.forEach((list, c) => list.forEach((ch, i) => {
    if ((masks[c] >>> i) & 1) return;
    const [type, n] = chunkSlot[c][i];
    chunkMesh[type].getMatrixAt(n, _m4);
    if (_m4.elements[0] !== 0) return;
    o.position.set(...ch.pos); o.rotation.set(ch.spin * 3, ch.spin * 5, ch.spin * 7); o.scale.setScalar(1); o.updateMatrix();
    chunkMesh[type].setMatrixAt(n, o.matrix);
    chunkMesh[type].instanceMatrix.needsUpdate = true;
  }));
}
/* сбор: куски ближе MAGNET_R к кораблю; проверяем только облака рядом */
const matBox = $('mats');
function showMats(pulse) {
  const m = materials.stock();
  matBox.innerHTML = MATS.map((x) => `<span>${x.icon}<b>${m[x.id]}</b></span>`).join('');
  if (pulse) { matBox.classList.remove('pulse'); void matBox.offsetWidth; matBox.classList.add('pulse'); }
}
/* ── задания дня и комбо (src/quests.js) ── */
const questBox = $('quests');
function showQuests() {
  const list = quests.list(), n = list.filter((q) => q.done).length;
  $('quest-n').textContent = `${n}/${list.length}`;
  $('quest-chip').classList.toggle('all', n === list.length);
  $('q-list').innerHTML = list.map((q) => `<div class="q${q.done ? ' done' : ''}"><i>${q.done ? '✅' : q.icon}</i>` +
    `<div><span>${q.text}</span><em><s style="width:${Math.round((q.prog / q.n) * 100)}%"></s></em></div>` +
    `<small>${q.done ? `+${q.pts}⭐` : q.n >= 1000 ? `${Math.floor(q.prog / 1000)}/${q.n / 1000}k` : `${q.prog}/${q.n}`}</small></div>`).join('');
  $('q-chest').textContent = quests.chestTaken() ? '🎁 сундук открыт' : `🎁 за все: ${fmtMats(CHEST)}`;
}
const fmtMats = (m) => Object.entries(m).map(([k, v]) => `${MATS.find((x) => x.id === k).icon}${v}`).join(' ');
let questLater = [];
function quest(ev, amount = 1) {
  const r = quests.bump(ev, amount);
  if (!r.done.length && !r.chest) { if (!questBox.hidden) showQuests(); return; }
  showQuests();
  const chip = $('quest-chip');
  chip.classList.remove('pulse'); void chip.offsetWidth; chip.classList.add('pulse');
  // поздравления — по очереди, чтобы не перебивали друг друга и сообщения о материалах
  for (const q of r.done) questLater.push(`✅ Задание выполнено: ${q.text}! +${q.pts} ⭐`);
  if (r.chest) { questLater.push(`🎁 Все задания дня! Сундук: ${fmtMats(r.chest)}`); showMats(true); }
  audio.sfx('win');
  if (!quest.t) quest.t = setInterval(() => { const m = questLater.shift(); if (m) toast(m, 2800); else { clearInterval(quest.t); quest.t = 0; } }, 1500);
}
function toggleQuests(on = questBox.hidden) { questBox.hidden = !on; if (on) showQuests(); }
$('quest-chip').addEventListener('click', (e) => { e.stopPropagation(); toggleQuests(); });
questBox.addEventListener('click', () => toggleQuests(false));
addEventListener('keydown', (e) => { if (e.code === 'KeyQ' && !mapOpen) toggleQuests(); });
let combo = 0, comboT = 0, comboPaid = 0;
const comboBox = $('combo');
function comboStep(dt, got) {
  comboT += dt;
  if (got) {
    combo = comboT <= COMBO_GAP ? combo + got : got;
    if (combo === got) comboPaid = 0;
    comboT = 0;
    if (combo >= 3) {
      comboBox.hidden = false;
      $('combo-n').textContent = `×${combo}`;
      comboBox.classList.remove('pop'); void comboBox.offsetWidth; comboBox.classList.add('pop');
    }
    for (let i = comboPaid; i < COMBO_BONUS.length; i++) {
      if (combo < COMBO_BONUS[i].at) break;
      comboPaid = i + 1;
      materials.add(COMBO_BONUS[i].got); showMats(true); audio.sfx('combo', i + 3);
      toast(`🔥 Комбо ×${COMBO_BONUS[i].at}! Бонус ${fmtMats(COMBO_BONUS[i].got)}`, 2200);
    }
    quest('combo', combo);
  } else if (comboT > COMBO_GAP && !comboBox.hidden) comboBox.hidden = true;
}
let pickSound = 0;
function collect(dt) {
  pickSound = Math.max(0, pickSound - dt);
  const reach = CLOUD_R + MAGNET_R + 10;
  let got = 0, crystals = 0;
  for (let c = 0; c < CLOUD_POS.length; c++) {
    const q = CLOUD_POS[c];
    if (Math.abs(q[0] - pilot.p[0]) > reach || Math.abs(q[1] - pilot.p[1]) > reach || Math.abs(q[2] - pilot.p[2]) > reach) continue;
    CHUNK_LIST[c].forEach((ch, i) => {
      const d = len([ch.pos[0] - pilot.p[0], ch.pos[1] - pilot.p[1], ch.pos[2] - pilot.p[2]]);
      const ty = d < MAGNET_R && materials.pick(c, i);
      if (ty) { hideChunk(c, i); got++; if (ty === 'crystal') crystals++; }
    });
  }
  comboStep(dt, got);
  if (crystals) quest('crystal', crystals);
  if (got) {
    quest('pick', got);
    showMats(true);
    if (pickSound <= 0) { audio.sfx('pop'); pickSound = 0.08; }
  }
}
$('load-bar').style.width = '75%';

/* ── свой корабль ── */
const ship = makeShip(profile.ship, profile.color, 0xffffff, profile.kit);
const flames = addFlames(ship, profile.color, profile.kit);
ship.scale.setScalar(1.6);
scene.add(ship);

const pilot = newPilot([0, 0, 0], [0, 0, 1]);

/* ── возврат из гонки: выплёвывает из трубы трассы, с кем гонялся — вылетают рядом (race.js → sessionStorage) ── */
const EXIT = 70;                                       // за горловиной теперь станция: вылетаем из раструба наружу
let back = null;
try { back = JSON.parse(sessionStorage.getItem('tg.world.back') || 'null'); sessionStorage.removeItem('tg.world.back'); } catch (e) { back = null; }
let backGate = null, backRaced = null;
try { backGate = JSON.parse(sessionStorage.getItem('tg.world.gate') || 'null'); } catch (e) { backGate = null; }
if (back && (Date.now() - back.at > 10 * 60 * 1000 || !(gates.has(back.code) || backGate?.code === back.code))) back = null;
if (back) {
  const g = gates.get(back.code) || backGate.g;       // стройки приходят с сервера позже — раструб запомнили при влёте
  backRaced = back.code;
  const q = newPilot([g.pos[0] - g.nose[0] * EXIT, g.pos[1] - g.nose[1] * EXIT, g.pos[2] - g.nose[2] * EXIT], g.nose.map((x) => -x));
  Object.assign(pilot, q, { v: FLY.vmax * 0.7 });
  pilot.vel = pilot.nose.map((x) => x * pilot.v);
}

/* попутчики — соперники из последней гонки, летают по космосу сами (живут, пока открыта вкладка) */
let crewList = [];
try { crewList = JSON.parse(sessionStorage.getItem('tg.world.crew') || '[]'); } catch (e) { crewList = []; }
if (back && Array.isArray(back.crew) && back.crew.length) crewList = back.crew.slice(0, 6);
try { sessionStorage.setItem('tg.world.crew', JSON.stringify(crewList)); } catch (e) { /* без памяти */ }
function nameTag(text, color) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  c.width = 256; c.height = 64;
  ctx.font = '800 30px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = '#030617'; ctx.strokeText(text, 128, 32);
  ctx.fillStyle = color || '#fff'; ctx.fillText(text, 128, 32);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  sp.scale.set(36, 9, 1);
  sp.position.y = 9;
  return sp;
}
/* названия станций — над каждой, видно издалека */
const stationTags = new Map();                          // код → спрайт
function addStationTag(st) {
  const t = byCode0.get(st.id);
  const label = t ? `${t.built ? '🏗 ' : t.mine ? '🛠 ' : ''}${t.name}` : 'Трасса';
  const tag = nameTag(label.slice(0, 26), t && (t.mine || t.built) ? '#9cf6ff' : '#ffd84d');
  tag.scale.multiplyScalar(7);
  tag.position.set((st.min[0] + st.max[0]) / 2, st.max[1] + 90, (st.min[2] + st.max[2]) / 2);
  scene.add(tag);
  stationTags.set(st.id, tag);
}
for (const st of stations.values()) addStationTag(st);
const crew = crewList.map((m, i) => {
  const body = makeShip(m.ship, m.color, m.color, parseKit(m.kit || ''));
  const fl = addFlames(body, m.color, parseKit(m.kit || ''));
  body.scale.setScalar(1.6);
  const tag = nameTag(String(m.name || '').slice(0, 18), m.color);
  tag.scale.multiplyScalar(1 / 1.6);
  body.add(tag);
  scene.add(body);
  // вылетают чуть впереди и вразлёт — камера сзади, так сразу видно, с кем гонялся
  const side = (i % 2 ? 1 : -1) * (18 + 12 * Math.floor(i / 2)), sr = cross(pilot.nose, pilot.up);
  const at = [0, 1, 2].map((k) => pilot.p[k] + pilot.nose[k] * (40 + 14 * i) + sr[k] * side + pilot.up[k] * (i % 3 - 1) * 6);
  const q = newPilot(at, pilot.nose);
  q.v = pilot.v; q.vel = q.nose.map((x) => x * q.v);
  return { m, body, fl, q, goal: null, think: 0, seed: i * 7919 + 13, escort: back ? 12 + i * 4 : 0, side, lift: (i % 3 - 1) * 6, lead: 40 + 14 * i };
});
const crewRnd = (c) => { c.seed = (c.seed * 16807) % 2147483647; return c.seed / 2147483647; };
const NO_GATES = new Map();
/** Попутчик сам себе выбирает цель: трассу, облако хлама или портал — и рулит к ней, как джойстиком. */
function stepCrew(c, dt) {
  c.think -= dt;
  let brake = false;
  if (c.escort > 0) {
    // сначала летят строем рядом с игроком: точка впереди-сбоку от его носа
    c.escort -= dt;
    const sr = cross(pilot.nose, pilot.up);
    c.goal = [0, 1, 2].map((k) => pilot.p[k] + pilot.nose[k] * (c.lead + 60) + sr[k] * c.side + pilot.up[k] * c.lift);
    const rel = [0, 1, 2].map((k) => c.q.p[k] - pilot.p[k]);
    brake = dot(rel, pilot.nose) > c.lead + 30 && c.q.v > pilot.v * 0.8;      // убежал вперёд — придержать
    if (c.escort <= 0) c.think = 0;
  } else if (!c.goal || c.think <= 0 || len([c.goal[0] - c.q.p[0], c.goal[1] - c.q.p[1], c.goal[2] - c.q.p[2]]) < 260) {
    const pool = crewRnd(c) < 0.5 ? CLOUD_POS : crewRnd(c) < 0.7 ? [...gates.values()].map((g) => g.pos.map((v, k) => v - g.nose[k] * 200)) : PORTAL_POS;
    const pick = pool[Math.floor(crewRnd(c) * pool.length)];
    c.goal = pick ? [pick[0] + 120, pick[1] + 60, pick[2]] : [0, 0, 0];      // мимо центра: в воронку и портал не влетают
    c.think = 25 + crewRnd(c) * 20;
  }
  const d = norm([c.goal[0] - c.q.p[0], c.goal[1] - c.q.p[1], c.goal[2] - c.q.p[2]]);
  const sr = cross(c.q.nose, c.q.up);
  const ahead = dot(d, c.q.nose);
  const inp = { x: Math.max(-1, Math.min(1, dot(d, sr) * 2.5 + (ahead < 0 ? 1 : 0))), y: Math.max(-1, Math.min(1, dot(d, c.q.up) * 2.5)), brake };
  stepPilot(c.q, inp, NO_GATES, dt);
  const h = hitAny(stations, c.q.p, SHIP_HIT_R, goneOf);   // в станции попутчики не влетают: отскок и новая цель
  if (h) {
    for (let k = 0; k < 3; k++) c.q.p[k] += h.n[k] * (h.depth + 0.05);
    const vn = dot(c.q.vel, h.n);
    if (vn < 0) for (let k = 0; k < 3; k++) c.q.vel[k] -= h.n[k] * vn * 1.4;
    c.think = 0; c.escort = 0;
  }
  const bank = c.q.bank * 0.7, cb = Math.cos(bank), sb = Math.sin(bank);
  const right = [0, 1, 2].map((k) => c.q.right[k] * cb + c.q.up[k] * sb), up = cross(c.q.nose, right);
  c.body.position.set(...c.q.p);
  _m4.makeBasis(_a.set(...right), _b.set(...up), _c.set(...c.q.nose));
  c.body.quaternion.setFromRotationMatrix(_m4);
  c.fl.set(0.6 + (c.q.v / FLY.vmax) * 2.2);
}

/* ── общий космос: до 4 пилотов в одном мире (server/space.js). Сервер старый или недоступен — летаем одни ── */
const peers = new Map();                               // id → { m, body, fl, p, n, u, v, at, shown }
const pilotsEl = $('pilots');
let net = null, spaceState = 'solo', spaceMax = 4, posAt = 0;
function showPilots() {
  pilotsEl.hidden = spaceState !== 'in';
  pilotsEl.textContent = `👥 ${peers.size + 1}/${spaceMax}`;
}
function addPeer(m) {
  if (peers.has(m.id)) return;
  const kit = parseKit(m.kit || '');
  const body = makeShip(m.ship, m.color, m.color, kit);
  const fl = addFlames(body, m.color, kit);
  body.scale.setScalar(1.6);
  const tag = nameTag(`${m.emoji || ''} ${String(m.name || 'Пилот').slice(0, 16)}`, m.color);
  tag.scale.multiplyScalar(1 / 1.6);
  body.add(tag);
  body.visible = false;                                // покажем, когда придёт первая позиция
  scene.add(body);
  peers.set(m.id, { m, body, fl, p: null, n: [0, 0, 1], u: [0, 1, 0], v: 0, at: 0, shown: null });
  showPilots();
}
function dropPeer(id) {
  const q = peers.get(id);
  if (!q) return;
  scene.remove(q.body);
  peers.delete(id);
  showPilots();
}
async function joinSpace() {
  if (qs.has('solo')) return;
  try {
    net = new Net();
    const ok = await Promise.race([
      net.connect({ name: profile.name || 'Игрок', color: profile.color, emoji: profile.emoji, hero: profile.hero, tint: profile.tint, look: profile.look, ship: profile.ship, kit: profile.kit }),
      new Promise((r) => setTimeout(() => r(null), 5000)),
    ]);
    if (!ok) throw new Error('нет связи');
  } catch (e) {
    if (net) net.close();
    net = null;
    toast('Общий космос сейчас недоступен — летишь один', 2600);
    return;
  }
  net.on('space-ok', (m) => {
    spaceState = 'in'; spaceMax = m.max || 4;
    for (const id of [...peers.keys()]) dropPeer(id);
    for (const p of m.peers || []) addPeer(p);
    showPilots();
    myTag = m.mine || '';
    world.clear();
    for (const [k, t, o] of m.blocks || []) if (cellFromKey(k) && BLOCK_TYPES[t]) world.set(k, { t, o });
    lootGone.clear();
    for (const k of m.loot || []) lootGone.add(k);
    stripGone.clear();
    const now = Date.now();
    for (const [key, list] of m.strips || []) { const code = byTrackKey.get(key); if (code) stripGone.set(code, new Map(list.map(([k, ago]) => [k, now + STRIP_REGROW - ago]))); }
    redrawStations();
    for (const n of [...builtAt.keys()]) if (!(m.built || []).some((b) => b.plot === n)) clearBuilt(n);
    for (const b of m.built || []) if (BUILD_PLOTS.includes(b.plot)) setBuilt(b);
    for (const r of m.refund || []) {
      const back = refundParts(r.code, r.gone);
      parts.addAll(back);
      setTimeout(() => toast(`⏳ Срок твоей трассы кончился — детали вернулись в трюм: ${partsText(back)}`, 4200), 2500);
    }
    if (backRaced && builtAt.size) {                     // вернулся из гонки по чужой стройке — продлеваем её
      const b = [...builtAt.values()].find((x) => x.code === backRaced);
      if (b && b.o !== myTag) net.send({ t: 'space-raced', code: backRaced });
      backRaced = null;
    }
    redrawBlocks(); redrawLoot();
    if (peers.size) setTimeout(() => toast(`👥 В космосе с тобой: ${[...peers.values()].map((q) => q.m.name).join(', ')}`, 3000), 1800);
  });
  net.on('space-full', (m) => {
    spaceState = 'full';
    toast(`🚧 ${m.msg || 'Космос заполнен — загляни чуть позже'}`, 4200);
    net.close(); net = null;
    showPilots();
  });
  net.on('space-peer', (m) => { if (m.p && m.p.id !== net?.id) { addPeer(m.p); if (!m.p.bot) toast(`👋 В космос влетел ${m.p.name}`, 2000); } });
  net.on('space-gone', (m) => dropPeer(m.id));
  net.on('space-block', (m) => {
    if (!cellFromKey(m.k) || !BLOCK_TYPES[m.ty]) return;
    world.set(m.k, { t: m.ty, o: m.o });
    redrawBlocks();
    if (m.o === myTag) { audio.sfx('build'); quest('build'); }
  });
  net.on('space-unblock', (m) => {
    world.delete(m.k);
    redrawBlocks();
    const bt = BLOCK_TYPES[m.ty];
    if (!bt) return;
    if (m.byTag === myTag) {
      materials.add(bt.cost); showMats(true);
      toast(m.o === myTag ? `⛏ Снял блок: ${fmtCost(bt.cost)} вернулись` : `🦝 Утащил чужой блок! +${fmtCost(bt.cost)}`, 2000);
      audio.sfx('pop');
    } else if (m.o === myTag) toast(`😱 ${m.byName} утащил твой блок «${bt.name}»!`, 3000);
  });
  net.on('space-looted', (m) => {
    lootGone.add(m.key);
    redrawLoot();
    if (m.byTag === myTag) {
      const got = lootReward(m.key);
      if (got) { materials.add(got); showMats(true); toast(`🏴‍☠️ Утащил трофей у трассы! +${fmtCost(got)}`, 2400); audio.sfx('pop'); quest('loot'); }
    }
  });
  net.on('space-stripped', (m) => {
    const code = byTrackKey.get(m.key);
    if (!code) return;                                 // эта трасса у нас не на участке
    const now = Date.now(), list = stripGone.get(code) || new Map();
    list.set(m.k, now + STRIP_REGROW); stripGone.set(code, list);
    redrawStations();
    const b = BLOCKS[m.ty], t = byCode0.get(code);
    if (m.byTag === myTag && b) {
      parts.add(b.id); audio.sfx('pop'); quest('loot');
      toast(`⛏ +🧩 ${b.name} в трюм (их у тебя ${parts.all()[b.id] || 0}) — из деталей строят свою трассу 🏗`, 2200);
    } else if (t && t.mine && now - (stripWarnAt.get(code) || 0) > 20000) {
      stripWarnAt.set(code, now);
      toast(`😱 ${m.byName} разбирает твою трассу «${t.name}»! Подлети и почини 🔧`, 3200);
    }
  });
  net.on('space-built', (m) => {
    const was = builtAt.get(m.plot);
    setBuilt(m);
    if (m.o === myTag && !was) {
      pending = null; audio.sfx('win');
      toast('🏁 Твоя трасса стоит в космосе! Её видят все и могут в неё влететь. Срок — 7 дней, каждая чужая гонка продлевает', 4200);
    } else if (!was) toast(`🏗 ${m.name} построил трассу в космосе`, 2400);
  });
  net.on('space-unbuilt', (m) => {
    clearBuilt(m.plot);
    if (m.o !== myTag) return;
    const back = refundParts(m.code, m.gone);
    parts.addAll(back);
    if (m.why === 'expired') toast(`⏳ Срок твоей трассы кончился — детали вернулись в трюм: ${partsText(back)}`, 4200);
    else if (m.why === 'own') toast(`🗑 Снесено, детали в трюме: ${partsText(back) || 'ничего не осталось'}`, 3000);
  });
  net.on('space-repaired', (m) => {
    const code = byTrackKey.get(m.key);
    if (!code) return;
    stripGone.delete(code); redrawStations();
    const t = byCode0.get(code);
    if (m.byTag !== myTag && t && t.mine) toast(`🔧 ${m.byName} починил твою трассу «${t.name}»`, 2600);
  });
  net.on('space-no', (m) => {
    if (m.k === 'found' && pending) {
      parts.addAll(pending.use); materials.add(pending.craft); showMats(true);
      pending = null;
      toast(`🚧 ${m.why || 'Не получилось построить'}. Детали и материалы вернулись`, 3000);
      return;
    }
    if (m.k === 'put' && BLOCK_TYPES[m.ty]) { materials.add(BLOCK_TYPES[m.ty].cost); showMats(false); }
    toast(`🚫 ${m.why || 'Не получилось'}`, 1800);
  });
  net.on('space-pos', (m) => {
    const q = peers.get(m.id);
    if (!q) return;
    q.p = m.p; q.n = m.n; q.u = m.u; q.v = m.v; q.at = performance.now();
  });
  net.on('welcome', () => net && net.send({ t: 'space-in', bid: builderId() }));     // после переподключения — снова в космос
  net.on('down', () => { spaceState = 'solo'; for (const id of [...peers.keys()]) dropPeer(id); showPilots(); });
  net.send({ t: 'space-in', bid: builderId() });
}
/** Чужие корабли: от последней позиции летим вперёд по носу (между пакетами ~125 мс) и плавно догоняем. */
function stepPeers(dt) {
  const now = performance.now();
  for (const q of peers.values()) {
    if (!q.p) continue;
    if (now - q.at > 6000) { q.body.visible = false; continue; }
    const ahead = Math.min(0.5, (now - q.at) / 1000);
    const want = [0, 1, 2].map((k) => q.p[k] + q.n[k] * q.v * ahead);
    if (!q.shown) q.shown = [...want];
    const k = Math.min(1, dt * 10);
    for (let i = 0; i < 3; i++) q.shown[i] += (want[i] - q.shown[i]) * k;
    if (len([want[0] - q.shown[0], want[1] - q.shown[1], want[2] - q.shown[2]]) > 600) q.shown = [...want];   // перелетел край мира
    q.body.visible = true;
    q.body.position.set(...q.shown);
    const right = cross(q.u, q.n);
    _m4.makeBasis(_a.set(...right), _b.set(...q.u), _c.set(...q.n));
    q.body.quaternion.setFromRotationMatrix(_m4);
    q.fl.set(0.6 + (q.v / FLY.vmax) * 2.2);
  }
  if (net && spaceState === 'in' && now - posAt > 125) {
    posAt = now;
    net.send({ t: 'space-pos', p: pilot.p.map((x) => Math.round(x * 10) / 10), n: pilot.nose.map((x) => +x.toFixed(4)), u: pilot.up.map((x) => +x.toFixed(4)), v: Math.round(pilot.v * 10) / 10 });
  }
}
addEventListener('pagehide', () => { if (net) { net.send({ t: 'space-out' }); net.close(); } });

/* ── стройка в космосе (src/build.js, server/space.js): блоки на сетке перед носом, свои снимаешь, чужие утаскиваешь ── */
function builderId() {
  try {
    let b = localStorage.getItem('tg.builder');
    if (!b) { b = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`); localStorage.setItem('tg.builder', b); }
    return b;
  } catch (e) { return ''; }
}
const MAT_ICON = Object.fromEntries(MATS.map((x) => [x.id, x.icon]));
const fmtCost = (c) => Object.entries(c).map(([k, v]) => `${MAT_ICON[k]}${v}`).join(' ');
let myTag = '';

/* ── стройплощадки (docs/GAMEDESIGN-SPACE.md, п. 8.2): трасса из редактора целиком, если хватает деталей 🧩 ── */
const SITE_R = 900;                                     // ближе этого к центру площадки — кнопка «🏗»
const builtAt = new Map();                              // участок → { plot, code, o, name, until }
const siteNodes = new Map();                            // участок → голограмма свободной площадки
{
  const box = new THREE.EdgesGeometry(new THREE.BoxGeometry(900, 500, 900));
  const mat = new THREE.LineBasicMaterial({ color: 0x5fe3ff, transparent: true, opacity: 0.55 });
  for (const n of BUILD_PLOTS) {
    const g = new THREE.Group();
    g.position.set(...PLOT_POS[n]);
    g.add(new THREE.LineSegments(box, mat));
    const tag = nameTag('🏗 Стройплощадка', '#9cf6ff');
    tag.scale.multiplyScalar(7); tag.position.y = 330;
    g.add(tag);
    scene.add(g);
    siteNodes.set(n, g);
  }
}
function addStation(code, plot, info) {
  if (stations.has(code)) return false;                 // такая трасса уже висит (из каталога)
  const design = decode(code);
  if (!design) return false;
  const st = stationOf(code, design, plot);
  stations.set(code, st);
  byCode0.set(code, { code, design, name: trackName(design), diff: design.d, ...info });
  byTrackKey.set(trackKey(code), code);
  if (st.gate) { gates.set(code, st.gate); addGateNode(code, st.gate); }
  addStationTag(st);
  redrawStations();
  $('found').textContent = String(gates.size);
  return true;
}
function removeStation(code) {
  const i = gateNodes.findIndex((g) => g.code === code);
  if (i >= 0) { scene.remove(gateNodes[i].node); gateNodes.splice(i, 1); }
  const tag = stationTags.get(code);
  if (tag) { scene.remove(tag); stationTags.delete(code); }
  stations.delete(code); gates.delete(code); byCode0.delete(code); stripGone.delete(code);
  if (target === code) target = null;
  redrawStations();
  $('found').textContent = String(gates.size);
}
function setBuilt(b) {
  const was = builtAt.get(b.plot);
  if (was && was.code !== b.code) removeStation(was.code);
  builtAt.set(b.plot, b);
  if (!was || was.code !== b.code) addStation(b.code, b.plot, { built: true, mine: b.o === myTag, by: b.name, plot: b.plot });
  siteNodes.get(b.plot).visible = false;
}
function clearBuilt(plot) {
  const b = builtAt.get(plot);
  if (!b) return;
  builtAt.delete(plot);
  removeStation(b.code);
  siteNodes.get(plot).visible = true;
}
/** Сколько деталей вернуть за снесённую стройку: все, кроме снятых и ещё не отросших блоков. */
function refundParts(code, gone) {
  const d = decode(code);
  if (!d) return {};
  const back = partsOf(d), st = stations.get(code);
  for (const k of gone || []) {
    const [x, y, z] = k.split(',').map(Number), t = d.blocks.get(x + z * 64 + y * 64 * 64), id = BLOCKS[t]?.id;
    if (back[id]) back[id]--;
  }
  return back;
}
const partsText = (list) => Object.entries(list).filter(([, n]) => n > 0).map(([id, n]) => `${partName(id)} ×${n}`).join(', ');
let site = null;                                        // ближайшая площадка рядом: { plot, own } | null
function siteUi() {
  site = null;
  if (spaceState === 'in') for (const n of BUILD_PLOTS) {
    const c = PLOT_POS[n];
    if (len([c[0] - pilot.p[0], c[1] - pilot.p[1], c[2] - pilot.p[2]]) > SITE_R + (builtAt.has(n) ? 500 : 0)) continue;
    const b = builtAt.get(n);
    if (b && b.o !== myTag) continue;                   // чужая стройка — только разбирать
    site = { plot: n, own: !!b };
    break;
  }
  const btn = $('btn-site');
  btn.hidden = !site;
  if (site) btn.textContent = site.own ? '🗑 Снести мою трассу' : '🏗 Построить трассу';
}
function openSite() {
  if (!site) return;
  if (site.own) {
    const b = builtAt.get(site.plot);
    if (b && confirm('Снести твою трассу? Детали вернутся в трюм (кроме уже унесённых).')) net?.send({ t: 'space-unbuild', plot: site.plot });
    return;
  }
  const have = parts.all(), list = $('site-list');
  $('site-have').textContent = parts.count() ? `В трюме: ${partsText(have)}` : 'Трюм пуст: ⛏ разбирай блоки чужих трасс — каждый станет деталью. Или докрафти всё из материалов.';
  list.textContent = '';
  const mine = myRaces.list().map((x) => ({ x, d: decode(x.code) })).filter((r) => r.d);
  if (!mine.length) {
    const p = document.createElement('p');
    p.innerHTML = 'У тебя пока нет своих трасс. Нарисуй её в <a href="race-editor.html">🛠 Конструкторе трасс</a> — потом построишь здесь.';
    list.append(p);
  }
  for (const { x, d } of mine) {
    const plan = buildPlan(d, have), a = analyze(d), row = document.createElement('div');
    row.className = 'site-row';
    const enough = materials.has ? materials.has(plan.craft) : Object.entries(plan.craft).every(([k, v]) => (materials.get()[k] || 0) >= v);
    const info = !a.ok ? `⚠ ${a.errors[0] || 'трасса не готова'}`
      : plan.short ? `🧩 ${plan.total - plan.short} из ${plan.total} · докрафтить: ${fmtCost(plan.craft)}`
        : `🧩 все ${plan.total} деталей есть`;
    row.innerHTML = `<div><b></b><small></small></div><button type="button"></button>`;
    row.querySelector('b').textContent = trackName(d);
    row.querySelector('small').textContent = info;
    const go = row.querySelector('button');
    go.textContent = plan.short ? `Докрафтить и построить` : 'Построить';
    go.disabled = !a.ok || (plan.short > 0 && !enough);
    if (a.ok && plan.short && !enough) go.textContent = 'Не хватает';
    go.addEventListener('click', () => found(x.code, d, plan));
    list.append(row);
  }
  $('site').hidden = false;
}
let pending = null;                                     // отправленная стройка: что списали — вернуть при отказе
function found(code, d, plan) {
  if (!site || site.own || !net) return;
  const use = {};
  for (const [id, n] of Object.entries(plan.need)) use[id] = n - (plan.missing[id] || 0);
  if (!materials.spend(plan.craft)) { toast(`Не хватает материалов: нужно ${fmtCost(plan.craft)}`, 2600); return; }
  if (!parts.spend(use)) { materials.add(plan.craft); toast('Детали кончились — открой площадку снова', 2200); return; }
  showMats(true);
  pending = { plot: site.plot, use, craft: plan.craft };
  net.send({ t: 'space-found', plot: site.plot, code });
  $('site').hidden = true;
  toast('🏗 Строим…', 1500);
}
$('btn-site').addEventListener('click', (e) => { e.stopPropagation(); openSite(); });
$('site-close').addEventListener('click', () => { $('site').hidden = true; });
const world = new Map();                               // 'i,j,k' → { t, o }
const lootGone = new Set();                            // lootKey утащенных трофеев
const blockGeo = new THREE.BoxGeometry(CELL * 0.96, CELL * 0.96, CELL * 0.96);
const blockMat = BLOCK_TYPES.map((b) => b.id === 'glass'
  ? new THREE.MeshStandardMaterial({ color: b.color, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.1, emissive: 0x1a4a5a })
  : new THREE.MeshStandardMaterial({ color: b.color, roughness: b.id === 'iron' ? 0.5 : 0.25, metalness: b.id === 'iron' ? 0.7 : 0.1,
    emissive: b.id === 'iron' ? 0x3a4458 : b.color, emissiveIntensity: b.id === 'beacon' ? 1.1 : b.id === 'crystal' ? 0.7 : b.id === 'iron' ? 1 : 0.4 }));
const blockMesh = BLOCK_TYPES.map((_, t) => {
  const m = new THREE.InstancedMesh(blockGeo, blockMat[t], MAX_BLOCKS);
  m.count = 0; m.frustumCulled = false;
  scene.add(m);
  return m;
});
const _bo = new THREE.Object3D();
function redrawBlocks() {
  const n = BLOCK_TYPES.map(() => 0);
  for (const [k, b] of world) {
    const c = cellFromKey(k);
    _bo.position.set(...centerOf(c)); _bo.rotation.set(0, 0, 0); _bo.scale.setScalar(1); _bo.updateMatrix();
    blockMesh[b.t].setMatrixAt(n[b.t]++, _bo.matrix);
  }
  blockMesh.forEach((m, t) => { m.count = n[t]; m.instanceMatrix.needsUpdate = true; });
}
/* трофеи у трасс: маленькие блоки кольцом вокруг воронки */
const lootGeo = new THREE.BoxGeometry(12, 12, 12);
const lootMesh = BLOCK_TYPES.map((_, t) => {
  const m = new THREE.InstancedMesh(lootGeo, blockMat[t], gateNodes.length * LOOT_PER_TRACK + 1);
  m.count = 0; m.frustumCulled = false;
  scene.add(m);
  return m;
});
const lootList = [];                                    // { code, i, key, pos, t }
const LOOT_ON = false;                                  // трофеи у старта заменил разбор станций (п. 7.4)
if (LOOT_ON) for (const gn of gateNodes) for (let i = 0; i < LOOT_PER_TRACK; i++) {
  const l = lootOf(gn.code, i);
  lootList.push({ code: gn.code, i, key: lootKey(gn.code, i), pos: lootPos(gn.gate, gn.code, i), t: BLOCK_TYPES.findIndex((b) => b.id === l.type) });
}
function redrawLoot() {
  const n = BLOCK_TYPES.map(() => 0);
  for (const l of lootList) {
    if (lootGone.has(l.key)) continue;
    _bo.position.set(...l.pos); _bo.rotation.set(0.4, 0.7, 0); _bo.scale.setScalar(1); _bo.updateMatrix();
    lootMesh[l.t].setMatrixAt(n[l.t]++, _bo.matrix);
  }
  lootMesh.forEach((m, t) => { m.count = n[t]; m.instanceMatrix.needsUpdate = true; });
}
redrawLoot();
/** Трофей приносит половину цены своего блока (не меньше 1). */
function lootReward(key) {
  const l = lootList.find((x) => x.key === key);
  if (!l) return null;
  const out = {};
  for (const [k, v] of Object.entries(BLOCK_TYPES[l.t].cost)) out[k] = Math.max(1, Math.round(v / 2));
  return out;
}

/* режим стройки */
let building = false, buildType = 0;
const ghost = new THREE.Mesh(new THREE.BoxGeometry(CELL, CELL, CELL), new THREE.MeshBasicMaterial({ color: 0x8ff09a, wireframe: true, transparent: true, opacity: 0.8 }));
const takeBox = new THREE.Mesh(new THREE.BoxGeometry(CELL * 1.1, CELL * 1.1, CELL * 1.1), new THREE.MeshBasicMaterial({ color: 0xff5c3c, wireframe: true }));
ghost.visible = takeBox.visible = false;
scene.add(ghost, takeBox);
let aimCell = null, aimTake = null;                    // куда ставим; что заберём: { kind: 'block'|'loot', k|l }
function aimPoint() { return [0, 1, 2].map((k) => pilot.p[k] + pilot.nose[k] * REACH); }
function updateAim() {
  if (!building) { ghost.visible = takeBox.visible = false; return; }
  const a = aimPoint();
  aimCell = cellOf(a);
  ghost.position.set(...centerOf(aimCell));
  ghost.visible = !world.has(keyOfCell(aimCell));
  // ближайший к прицелу блок или трофей
  aimTake = null;
  let best = TAKE_R;
  const near = (p) => len([p[0] - a[0], p[1] - a[1], p[2] - a[2]]);
  for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) for (let dk = -2; dk <= 2; dk++) {
    const c = [aimCell[0] + di, aimCell[1] + dj, aimCell[2] + dk], k = keyOfCell(c);
    if (!world.has(k)) continue;
    const d = near(centerOf(c));
    if (d < best) { best = d; aimTake = { kind: 'block', k, pos: centerOf(c) }; }
  }
  for (const l of lootList) {
    if (lootGone.has(l.key)) continue;
    const d = near(l.pos);
    if (d < best) { best = d; aimTake = { kind: 'loot', l, pos: l.pos }; }
  }
  // блоки станций: ближайший к прицелу, кроме старта и финиша
  for (const st of stations.values()) {
    if (a[0] < st.min[0] - TAKE_R || a[1] < st.min[1] - TAKE_R || a[2] < st.min[2] - TAKE_R || a[0] > st.max[0] + TAKE_R || a[1] > st.max[1] + TAKE_R || a[2] > st.max[2] + TAKE_R) continue;
    const f = [0, 1, 2].map((i) => Math.round((a[i] - st.origin[i]) / TCELL)), gone = stripGone.get(st.id);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      const c = [f[0] + di, f[1] + dj, f[2] + dk], k = c.join(','), t = st.cells.get(k);
      if (t === undefined || (gone && gone.has(k)) || !STRIP_GIVES[BLOCKS[t].id]) continue;
      const pos = c.map((v, i) => st.origin[i] + v * TCELL), d = near(pos) - TCELL / 2;
      if (d < best) { best = d; aimTake = { kind: 'strip', st, k, t, pos }; }
    }
  }
  takeBox.visible = !!aimTake;
  if (aimTake) { takeBox.position.set(...aimTake.pos); takeBox.scale.setScalar(aimTake.kind === 'strip' ? TCELL / CELL : 1); }
  $('bb-take').disabled = !aimTake;
}
function buildBar() {
  $('bb-types').innerHTML = BLOCK_TYPES.map((b, t) => `<button type="button" data-t="${t}" class="${t === buildType ? 'on' : ''}${materials.has(b.cost) ? '' : ' poor'}"><b>${b.icon}</b>${b.name}<small>${fmtCost(b.cost)}</small></button>`).join('');
}
function setBuilding(on) {
  if (on && spaceState !== 'in') { toast('Строить можно в общем космосе — сейчас нет связи с сервером', 2600); return; }
  building = on;
  document.body.classList.toggle('building', on);
  $('build-bar').hidden = !on;
  if (on) { buildBar(); toast('🧱 Стройка: рули носом — ставь блоки перед собой. Чужие блоки и трофеи у трасс можно утащить!', 3600); }
  updateAim();
}
function putBlock() {
  if (!building || !aimCell || !net) return;
  const k = keyOfCell(aimCell), b = BLOCK_TYPES[buildType];
  if (world.has(k)) { toast('Тут уже стоит блок', 1200); return; }
  if (hitAny(stations, centerOf(aimCell), CELL / 2, goneOf)) { toast('Тут станция трассы — ставь рядом', 1400); return; }
  if (!materials.spend(b.cost)) { toast(`Не хватает: нужно ${fmtCost(b.cost)}. Собирай хлам в облаках и побеждай в гонках`, 2600); return; }
  showMats(false); buildBar();
  net.send({ t: 'space-put', c: aimCell, ty: buildType });
}
function takeBlock() {
  if (!building || !aimTake || !net) return;
  if (aimTake.kind === 'strip') {
    const t = byCode0.get(aimTake.st.id);
    if (t && t.mine) { toast('Это твоя трасса — свою не разбирают', 1800); return; }
    net.send({ t: 'space-strip', code: aimTake.st.id, k: aimTake.k });
  } else if (aimTake.kind === 'block') net.send({ t: 'space-take', k: aimTake.k });
  else net.send({ t: 'space-loot', code: aimTake.l.code, i: aimTake.l.i });
}
$('btn-build').addEventListener('click', () => setBuilding(!building));
$('bb-close').addEventListener('click', () => setBuilding(false));
$('bb-put').addEventListener('click', putBlock);
$('bb-take').addEventListener('click', takeBlock);
$('bb-types').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) { buildType = Number(b.dataset.t); buildBar(); } });
addEventListener('keydown', (e) => {
  if (mapOpen) return;
  if (e.code === 'KeyB') setBuilding(!building);
  else if (building && (e.code === 'Enter' || e.code === 'KeyF')) putBlock();
  else if (building && e.code === 'KeyX') takeBlock();
  else if (building && /^Digit[1-4]$/.test(e.code)) { buildType = Number(e.code.slice(5)) - 1; buildBar(); }
});

/* ── ввод ── */
const keys = new Set();
addEventListener('keydown', (e) => { keys.add(e.code); if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault(); });
addEventListener('keyup', (e) => keys.delete(e.code));
const joy = new Joystick($('joy'));
let brakeTouch = false;
const bz = $('brake-zone');
bz.addEventListener('pointerdown', (e) => { brakeTouch = true; bz.classList.add('on'); bz.setPointerCapture(e.pointerId); e.preventDefault(); });
for (const ev of ['pointerup', 'pointercancel']) bz.addEventListener(ev, () => { brakeTouch = false; bz.classList.remove('on'); });

const input = { x: 0, y: 0, brake: false, boost: false };
/* форсаж (п. 7.3): FLY.boostT секунд скорости ×FLY.boost, потом перезарядка FLY.boostCool */
let boostT = 0, boostCool = 0;
const boostBtn = $('btn-boost');
function boost() {
  if (boostCool > 0 || building) return;
  boostT = FLY.boostT; boostCool = FLY.boostT + FLY.boostCool;
  audio.sfx('combo', 4);
}
function stepBoost(dt) {
  boostT = Math.max(0, boostT - dt); boostCool = Math.max(0, boostCool - dt);
  boostBtn.classList.toggle('on', boostT > 0);
  boostBtn.firstElementChild.style.height = boostT > 0 ? '0%' : `${Math.round((boostCool / FLY.boostCool) * 100)}%`;
}
boostBtn.addEventListener('click', (e) => { e.stopPropagation(); boost(); });
$('btn-repair').addEventListener('click', (e) => {
  e.stopPropagation();
  if (!repairCode || !net) return;
  if (!materials.spend(repairPrice)) { toast(`Не хватает на починку: нужно ${fmtCost(repairPrice)}. Или подожди — блоки отрастут сами`, 3000); return; }
  showMats(true);
  net.send({ t: 'space-repair', code: repairCode });
  toast('🔧 Станция как новая!', 1800);
  audio.sfx('build');
  repairCode = ''; $('btn-repair').hidden = true;
});
addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !mapOpen) boost(); });
function readInput() {
  let x = 0, y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y += 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y -= 1;
  if (joy.active) { x = joy.x; y = joy.y; }
  input.x = x; input.y = y;
  input.brake = brakeTouch || keys.has('Space') || keys.has('ShiftLeft') || building;   // в стройке корабль ползёт — удобно целиться
  input.boost = boostT > 0 && !input.brake;
  return input;
}

/* ── столкновения, как в гонке (docs/GAMEDESIGN-SPACE.md, п. 7.2) ──
   Станции твёрдые: быстрый удар — корабль рассыпается (осколки из fracture, как в гонке), 1,8 с он призрак,
   скорость ×0,62 и выпадает 2 🔩; медленный — просто отскок. Корабли толкаются упругим ударом. */
const debris = new SpaceDebris(scene);
const shipFrags = fracture(ship, { pieces: 24, density: DENSITY.ship, skip: (m) => m.material.blending === THREE.AdditiveBlending });
let ghostT = 0, bumpCool = 0;
const drops = [];                                      // выпавшее при аварии: { mesh, p, until, n }
const dropGeo = new THREE.DodecahedronGeometry(6, 0);
const dropMat = new THREE.MeshStandardMaterial({ color: 0xffb34d, metalness: 0.6, roughness: 0.4, emissive: 0x5a3200 });
function dropIron(at, n) {
  const have = Math.min(n, materials.stock().iron);
  if (have <= 0 || !materials.spend({ iron: have })) return 0;
  for (let i = 0; i < have; i++) {
    const mesh = new THREE.Mesh(dropGeo, dropMat);
    const p = at.map((v) => v + (Math.random() - 0.5) * 24);
    mesh.position.set(...p);
    scene.add(mesh);
    drops.push({ mesh, p, until: performance.now() + 60000, delay: 1.5 });
  }
  showMats(true);
  return have;
}
function stepDrops(dt) {
  const now = performance.now();
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.delay -= dt;
    d.mesh.rotation.x += dt * 1.3; d.mesh.rotation.y += dt * 0.9;
    const near = len([d.p[0] - pilot.p[0], d.p[1] - pilot.p[1], d.p[2] - pilot.p[2]]) < MAGNET_R;
    if (now > d.until || (near && d.delay <= 0)) {
      if (now <= d.until) { materials.add({ iron: 1 }); showMats(true); audio.sfx('pop'); }
      scene.remove(d.mesh); drops.splice(i, 1);
    }
  }
}
function crash(hitP, n, J) {
  ghostT = SPACE_CRASH.ghost;
  debris.burst(ship, shipFrags, { V: pilot.vel.map((x) => x * 0.4), hit: hitP, J, radial: 0.9 });
  pilot.v *= SPACE_CRASH.keep;
  const lost = dropIron(pilot.p.map((v, i) => v + n[i] * 20), SPACE_CRASH.drop);
  audio.sfx('hit');
  toast(lost ? `💥 Авария! Выпало ${lost} 🔩 — подбери` : '💥 Авария!', 1600);
}
/* отскок от грани: скорость отражается по нормали, нос отворачивает от стены */
function bounce(n, depth) {
  for (let i = 0; i < 3; i++) pilot.p[i] += n[i] * (depth + 0.05);
  const vn = dot(pilot.vel, n);
  if (vn < 0) for (let i = 0; i < 3; i++) pilot.vel[i] -= n[i] * vn * (1 + SPACE_CRASH.bounce);
  const nn = dot(pilot.nose, n);
  if (nn < 0) {
    pilot.nose = norm(pilot.nose.map((v, i) => v - n[i] * nn * 1.6));
    pilot.right = norm(cross(pilot.up, pilot.nose)); pilot.up = cross(pilot.nose, pilot.right);
  }
  return -vn;
}
/* блоки, которые поставили игроки, тоже твёрдые: шар против кубов CELL в соседних клетках */
function hitBlocks(p, r) {
  const c0 = cellOf(p), h = CELL * 0.48;
  let best = null;
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
    const c = [c0[0] + di, c0[1] + dj, c0[2] + dk];
    if (!world.has(keyOfCell(c))) continue;
    const ctr = centerOf(c), q = [0, 1, 2].map((i) => Math.max(ctr[i] - h, Math.min(ctr[i] + h, p[i])));
    const d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], l = len(d);
    let n, depth;
    if (l > 1e-6) { if (l >= r) continue; n = d.map((v) => v / l); depth = r - l; }
    else { const o = [0, 1, 2].map((i) => p[i] - ctr[i]), a = o.map(Math.abs), i = a.indexOf(Math.max(...a)); n = [0, 0, 0]; n[i] = Math.sign(o[i]) || 1; depth = h - a[i] + r; }
    if (!best || depth > best.depth) best = { n, depth };
  }
  return best;
}
function collide(dt) {
  ghostT = Math.max(0, ghostT - dt); bumpCool = Math.max(0, bumpCool - dt);
  const h = hitAny(stations, pilot.p, SHIP_HIT_R, goneOf) || hitBlocks(pilot.p, SHIP_HIT_R);
  if (h) {
    const hitP = pilot.p.map((v, i) => v - h.n[i] * SHIP_HIT_R);
    const vn = bounce(h.n, h.depth);
    if (vn > FLY.vmax * CRASH_V && ghostT <= 0) crash(hitP, h.n, h.n.map((x) => x * vn * 8));
    else if (vn > 8 && bumpCool <= 0) { audio.sfx('pop'); bumpCool = 0.3; }
  }
  // корабль о корабль: попутчики (их двигаем тоже) и живые пилоты (двигаем только себя)
  const others = [...crew.map((c) => ({ p: c.q.p, vel: c.q.vel, c })), ...[...peers.values()].filter((q) => q.shown && q.body.visible).map((q) => ({ p: q.shown, vel: q.n.map((x) => x * q.v) }))];
  for (const o of others) {
    const d = [pilot.p[0] - o.p[0], pilot.p[1] - o.p[1], pilot.p[2] - o.p[2]], l = len(d);
    if (l > SHIP_HIT_R * 2.6 || l < 1e-3) continue;
    const n = d.map((x) => x / l), rv = dot([0, 1, 2].map((i) => pilot.vel[i] - o.vel[i]), n);
    bounce(n, SHIP_HIT_R * 2.6 - l);
    if (o.c) for (let i = 0; i < 3; i++) { o.c.q.p[i] -= n[i] * 2; o.c.q.vel[i] += n[i] * rv * 0.6; }
    if (-rv > FLY.vmax * CRASH_V && ghostT <= 0) crash(pilot.p.map((v, i) => v - n[i] * SHIP_HIT_R), n, n.map((x) => -rv * x * 6));
    else if (bumpCool <= 0) { audio.sfx('pop'); bumpCool = 0.3; }
  }
  ship.visible = ghostT <= 0 || Math.floor(ghostT * 12) % 2 === 0;
  debris.step(dt, camera);
  stepDrops(dt);
}

/* ── влёт в трассу ── */
let leaving = false;
function enterTrack(code) {
  if (leaving) return;
  leaving = true;
  quest('enter');
  const t = byCode.get(code);
  toast(`Влетаем: ${t ? t.name : 'трасса'}!`);
  // скорость влёта в гонку пока не переносится: гонка начинается своим отсчётом
  if (net) net.send({ t: 'space-out' });
  try { sessionStorage.setItem('tg.world.gate', JSON.stringify({ code, g: gates.get(code) })); } catch (e) { /* без памяти */ }
  setTimeout(() => { location.href = `race.html?code=${encodeURIComponent(code)}&from=world`; }, 420);
}

/* ── цель: ближайшая трасса или выбранная на большой карте ── */
let target = null;                                   // код трассы, выбранной на карте; null — ведём к ближайшей
const isPortal = (id) => typeof id === 'string' && id.startsWith('portal:');
const portalOf = (id) => ({ pos: PORTAL_POS[Number(id.slice(7))] });
function aim() {
  if (isPortal(target)) {
    const g = portalOf(target), d = [g.pos[0] - pilot.p[0], g.pos[1] - pilot.p[1], g.pos[2] - pilot.p[2]];
    return { id: target, gate: g, dist: len(d), ahead: dot(d, pilot.nose), picked: true };
  }
  if (target && gates.has(target)) {
    const g = gates.get(target), d = [g.pos[0] - pilot.p[0], g.pos[1] - pilot.p[1], g.pos[2] - pilot.p[2]];
    return { id: target, gate: g, dist: len(d), ahead: dot(d, pilot.nose), picked: true };
  }
  return nearest(pilot, gates);
}
/* «право» пилота смотрит влево на экране (камера глядит вдоль носа), поэтому экранное право — нос × верх */
const screenRight = () => cross(pilot.nose, pilot.up);

/* ── подсказка о трассе-цели ── */
const card = $('near-card'), arrow = $('near-arrow'), chip = $('enter-chip');
let hudAt = 0;
function hud(dt) {
  $('speed-num').textContent = String(Math.round(pilot.v));
  $('speed-fill').style.width = `${Math.min(100, (pilot.v / FLY.vmax) * 100)}%`;
  if ((hudAt += dt) < 0.12) return;
  hudAt = 0;
  const n = aim();
  if (!n) { card.hidden = true; chip.hidden = true; return; }
  const t = byCode.get(n.id);
  card.hidden = false;
  if (isPortal(n.id)) {
    $('near-name').textContent = '🎯 🌀 Портал';
    $('near-sub').textContent = `бесплатный телепорт · ${Math.round(n.dist)} ед.`;
  } else {
    $('near-name').textContent = t ? `${n.picked ? '🎯 ' : t.mine ? '🛠 ' : ''}${t.name}` : 'Трасса';
    const df = t && DIFFS[t.diff];
    $('near-sub').textContent = `${df ? df.name : ''} · ${Math.round(n.dist)} ед.`;
  }
  // стрелка ➤ смотрит вправо; поворачиваем её туда, куда довернуть, чтобы трасса оказалась перед носом
  const d = [n.gate.pos[0] - pilot.p[0], n.gate.pos[1] - pilot.p[1], n.gate.pos[2] - pilot.p[2]];
  const sx = dot(d, screenRight()), sy = -dot(d, pilot.up);
  arrow.style.transform = Math.hypot(sx, sy) < 1e-3 ? 'rotate(-90deg)' : `rotate(${(Math.atan2(sy, sx) * 180) / Math.PI}deg)`;
  // кольцо близко и впереди — зовём влетать
  const near = nearest(pilot, gates);
  const nd = near && [near.gate.pos[0] - pilot.p[0], near.gate.pos[1] - pilot.p[1], near.gate.pos[2] - pilot.p[2]];
  chip.hidden = !(near && near.dist < 420 && near.ahead > 0 && Math.abs(dot(norm(nd), pilot.nose)) > 0.9);
}

/* ── карта ──
   Вид сверху (мировой «верх» — ось Y). Мини-карта крутится вместе с кораблём: нос всегда вверх, радиус MINI_R.
   Большая карта — весь шар мира, север (+Z) вверх; нажатие на трассу делает её целью для стрелки. */
const MINI_R = 4000;                                   // мир больше, станции реже (п. 7.1)
const DIFF_CSS = { easy: '#5cff7a', mid: '#ffd84d', hard: '#ff5c7a' };
const MINE_CSS = '#9cf6ff';
const dotColor = (t) => (t && t.mine ? MINE_CSS : DIFF_CSS[t && t.diff] || DIFF_CSS.easy);
const mini = $('minimap'), miniCtx = mini.getContext('2d');
const big = $('bigmap'), bigCv = $('bigmap-cv'), bigCtx = bigCv.getContext('2d');
let mapOpen = false, bigPts = [];

function fitCanvas(cv) {
  const r = cv.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(r.width * k), h = Math.round(r.height * k);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w: r.width, h: r.height, k };
}
/** Метка высоты: трасса заметно выше или ниже корабля. */
function heightMark(ctx, x, y, dy, s) {
  if (Math.abs(dy) < 300) return;
  ctx.fillStyle = '#ffffffdd';
  ctx.beginPath();
  if (dy > 0) { ctx.moveTo(x, y - s * 2.6); ctx.lineTo(x - s, y - s * 1.5); ctx.lineTo(x + s, y - s * 1.5); }
  else { ctx.moveTo(x, y + s * 2.6); ctx.lineTo(x - s, y + s * 1.5); ctx.lineTo(x + s, y + s * 1.5); }
  ctx.fill();
}
function shipGlyph(ctx, x, y, ang, s) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#06192b'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, s * 0.8); ctx.lineTo(0, s * 0.4); ctx.lineTo(-s * 0.7, s * 0.8); ctx.closePath();
  ctx.stroke(); ctx.fill();
  ctx.restore();
}

function portalGlyph(ctx, x, y, r, picked) {
  ctx.strokeStyle = '#c28bff'; ctx.lineWidth = Math.max(2, r * 0.45);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke();
  ctx.fillStyle = '#e6d2ff'; ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, 6.2832); ctx.fill();
  if (picked) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 6.2832); ctx.stroke(); }
}

function drawMini() {
  const { w, k } = fitCanvas(mini), R = w / 2, ctx = miniCtx;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.clearRect(0, 0, w, w);
  ctx.save();
  ctx.beginPath(); ctx.arc(R, R, R, 0, 6.2832); ctx.clip();
  let fx = pilot.nose[0], fz = pilot.nose[2];
  const fl = Math.hypot(fx, fz);
  if (fl < 1e-3) { fx = drawMini.fx || 0; fz = drawMini.fz || 1; } else { fx /= fl; fz /= fl; drawMini.fx = fx; drawMini.fz = fz; }
  const rx = -fz, rz = fx;                          // экранное право по горизонтали (нос × мировой верх)
  const sc = (R - 6) / MINI_R;
  const toS = (x, z) => [R + ((x - pilot.p[0]) * rx + (z - pilot.p[2]) * rz) * sc, R - ((x - pilot.p[0]) * fx + (z - pilot.p[2]) * fz) * sc];
  // кольца дальности
  ctx.strokeStyle = '#ffffff1c'; ctx.lineWidth = 1;
  for (const f of [1 / 3, 2 / 3]) { ctx.beginPath(); ctx.arc(R, R, (R - 6) * f, 0, 6.2832); ctx.stroke(); }
  // край мира на высоте корабля
  const ey = WORLD_R * WORLD_R - pilot.p[1] * pilot.p[1];
  if (ey > 0) {
    const [cx, cy] = toS(0, 0);
    ctx.strokeStyle = '#3a6cffaa'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, Math.sqrt(ey) * sc, 0, 6.2832); ctx.stroke();
  }
  ctx.fillStyle = '#8fa6c855';
  for (const p of CLOUD_POS) {
    const [x, y] = toS(p[0], p[2]);
    if (Math.hypot(x - R, y - R) < R - 6) { ctx.beginPath(); ctx.arc(x, y, Math.max(3, CLOUD_R * sc), 0, 6.2832); ctx.fill(); }
  }
  for (const gn of gateNodes) {
    const g = gn.gate, t = byCode.get(gn.code);
    let [x, y] = toS(g.pos[0], g.pos[2]);
    const dx = x - R, dy = y - R, dd = Math.hypot(dx, dy), isT = gn.code === target;
    if (dd > R - 6) { if (!isT) continue; x = R + (dx / dd) * (R - 7); y = R + (dy / dd) * (R - 7); }
    ctx.fillStyle = dotColor(t);
    ctx.beginPath(); ctx.arc(x, y, isT ? 5 : 3.6, 0, 6.2832); ctx.fill();
    if (isT) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.2832); ctx.stroke(); }
    heightMark(ctx, x, y, g.pos[1] - pilot.p[1], 2.4);
  }
  PORTAL_POS.forEach((p, i) => {
    let [x, y] = toS(p[0], p[2]);
    const dx = x - R, dy = y - R, dd = Math.hypot(dx, dy), isT = target === `portal:${i}`;
    if (dd > R - 6) { if (!isT) return; x = R + (dx / dd) * (R - 7); y = R + (dy / dd) * (R - 7); }
    portalGlyph(ctx, x, y, isT ? 5.5 : 4.2, isT);
    heightMark(ctx, x, y, p[1] - pilot.p[1], 2.4);
  });
  for (const q of peers.values()) {
    if (!q.shown) continue;
    let [x, y] = toS(q.shown[0], q.shown[2]);
    const dx = x - R, dy = y - R, dd = Math.hypot(dx, dy);
    if (dd > R - 6) { x = R + (dx / dd) * (R - 7); y = R + (dy / dd) * (R - 7); }   // живых пилотов видно всегда — у края
    ctx.fillStyle = q.m.color || '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 4.6, 0, 6.2832); ctx.fill(); ctx.stroke();
  }
  for (const c of crew) {
    const [x, y] = toS(c.q.p[0], c.q.p[2]);
    if (Math.hypot(x - R, y - R) > R - 6) continue;
    ctx.fillStyle = c.m.color || '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 6.2832); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  shipGlyph(ctx, R, R, 0, 8);
}

function drawBig() {
  const { w, h, k } = fitCanvas(bigCv), ctx = bigCtx;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const top = 70, cx = w / 2, cy = top + (h - top) / 2, R = Math.max(40, Math.min(w / 2, (h - top) / 2) - 14);
  const sc = R / WORLD_R;
  const toS = (x, z) => [cx - x * sc, cy - z * sc];   // взгляд сверху: север (+Z) вверх, восток (−X) вправо
  ctx.fillStyle = '#0a1840'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#3a6cff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#ffffff14'; ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, 6.2832); ctx.stroke(); }
  bigPts = [];
  const s = Math.max(4, Math.min(7, R / 60));
  ctx.fillStyle = '#8fa6c844';
  for (const p of CLOUD_POS) { const [x, y] = toS(p[0], p[2]); ctx.beginPath(); ctx.arc(x, y, s * 1.1, 0, 6.2832); ctx.fill(); }
  for (const gn of gateNodes) {
    const g = gn.gate, t = byCode.get(gn.code), [x, y] = toS(g.pos[0], g.pos[2]), isT = gn.code === target;
    ctx.fillStyle = dotColor(t);
    ctx.beginPath(); ctx.arc(x, y, isT ? s * 1.4 : s, 0, 6.2832); ctx.fill();
    if (isT) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, s * 2.4, 0, 6.2832); ctx.stroke(); }
    heightMark(ctx, x, y, g.pos[1] - pilot.p[1], s * 0.9);
    if (isT || (t && t.mine)) {
      ctx.font = `800 ${Math.round(s * 2.2)}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = '#030617'; ctx.fillStyle = '#fff';
      const label = t ? t.name : '';
      ctx.strokeText(label, x, y - s * 3); ctx.fillText(label, x, y - s * 3);
    }
    bigPts.push([x, y, gn.code]);
  }
  PORTAL_POS.forEach((p, i) => {
    const [x, y] = toS(p[0], p[2]), id = `portal:${i}`;
    portalGlyph(ctx, x, y, s * 1.25, target === id);
    heightMark(ctx, x, y, p[1] - pilot.p[1], s * 0.9);
    bigPts.push([x, y, id]);
  });
  // свой корабль и линия к цели
  const [px, py] = toS(pilot.p[0], pilot.p[2]);
  const tg = isPortal(target) ? portalOf(target) : target && gates.get(target);
  if (tg) {
    const g = tg, [tx, ty] = toS(g.pos[0], g.pos[2]);
    ctx.setLineDash([6, 6]); ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const c of crew) {
    const [x, y] = toS(c.q.p[0], c.q.p[2]);
    ctx.fillStyle = c.m.color || '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, s * 0.8, 0, 6.2832); ctx.fill(); ctx.stroke();
  }
  for (const q of peers.values()) {
    if (!q.shown) continue;
    const [x, y] = toS(q.shown[0], q.shown[2]);
    ctx.fillStyle = q.m.color || '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, s * 1.2, 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.font = `800 ${Math.round(s * 2)}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = '#030617'; ctx.fillStyle = '#fff';
    ctx.strokeText(q.m.name || '', x, y - s * 2.4); ctx.fillText(q.m.name || '', x, y - s * 2.4);
  }
  shipGlyph(ctx, px, py, Math.atan2(-pilot.nose[0], pilot.nose[2]), Math.max(10, s * 2));
}

/* Карта открывается в двух видах: обычная (выбрать цель, за ⭐ телепортироваться к трассе)
   и портальная (влетел в портал — любую трассу выбираешь бесплатно). */
let mapMode = 'view', portalCool = 0;
const tpBtn = $('bm-tp');
function mapUi() {
  const free = mapMode === 'portal';
  $('bm-title').textContent = free ? '🌀 Портал' : '🗺 Карта космоса';
  $('bm-hint').textContent = free ? 'Нажми на любую трассу — перенесу бесплатно!' : `Нажми на трассу — стрелка поведёт к ней. У тебя ${points.balance()} ⭐`;
  const g = !free && target && !isPortal(target) && gates.get(target);
  tpBtn.hidden = !g;
  if (g) {
    const price = teleportPrice(len([g.pos[0] - pilot.p[0], g.pos[1] - pilot.p[1], g.pos[2] - pilot.p[2]]));
    tpBtn.textContent = `⚡ Телепорт — ${price} ⭐`;
    tpBtn.dataset.price = String(price);
    tpBtn.classList.toggle('poor', points.balance() < price);
  }
}
function openMap(mode = 'view') {
  mapMode = mode; mapOpen = true; big.hidden = false;
  big.classList.toggle('portal', mode === 'portal');
  readInput(); keys.clear();
  mapUi(); drawBig();
}
function closeMap() { mapOpen = false; big.hidden = true; last = performance.now(); }
function jumpTo(code) {
  const g = gates.get(code), t = byCode.get(code);
  if (!g) return;
  teleport(pilot, g);
  portalCool = 1.5;
  target = null; hudAt = 1;
  closeMap();
  flash();
  toast(`⚡ Ты у старта «${t ? t.name : 'трассы'}» — лети прямо в кольцо!`, 2600);
}
/* вспышка телепорта на весь экран */
function flash() {
  const f = $('tp-flash');
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}
mini.addEventListener('click', (e) => { e.stopPropagation(); openMap(); });
$('bm-close').addEventListener('click', closeMap);
tpBtn.addEventListener('click', () => {
  const price = Number(tpBtn.dataset.price) || 0;
  if (!points.spend(price)) {
    toast(`Не хватает ⭐: нужно ${price}, у тебя ${points.balance()}. Лети к порталу 🌀 — там бесплатно`, 3200);
    return;
  }
  jumpTo(target);
});
bigCv.addEventListener('click', (e) => {
  const r = bigCv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let best = null, bd = 30;
  for (const [px, py, code] of bigPts) { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = code; } }
  if (!best) return;
  if (mapMode === 'portal') {
    if (isPortal(best)) { toast('Выбери трассу — портал перенесёт к её старту'); return; }
    jumpTo(best);
    return;
  }
  if (best === target) { target = null; toast('Стрелка снова ведёт к ближайшей трассе'); }
  else {
    target = best;
    const t = byCode.get(best);
    toast(isPortal(best) ? '🎯 Летим к порталу — там телепорт бесплатный' : `🎯 Летим к трассе «${t ? t.name : ''}»`);
  }
  hudAt = 1;
  mapUi(); drawBig();
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') { mapOpen ? closeMap() : openMap(); }
  else if (e.code === 'Escape' && mapOpen) closeMap();
});
addEventListener('resize', () => { if (mapOpen) drawBig(); });

/* ── кадр ── */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _look = new THREE.Vector3();
let last = performance.now(), t0 = 0, flown = 0, flyAt = 0;
let siteAt = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t0 += dt;

  if (mapOpen) { requestAnimationFrame(frame); return; }   // карта на весь экран — полёт на паузе
  const p0 = [...pilot.p];
  portalCool = Math.max(0, portalCool - dt);
  for (const [e, id] of stepPilot(pilot, readInput(), gates, dt)) {
    if (e === 'enter') enterTrack(id);
    else if (e === 'wrap') { flash(); toast('🔄 Пролетел край — ты с другой стороны космоса!', 2400); }
  }

  collide(dt);
  stepBoost(dt);
  const step = len([pilot.p[0] - p0[0], pilot.p[1] - p0[1], pilot.p[2] - p0[2]]);
  if (step < 400) flown += step;                       // перелёт через край и телепорт не считаем
  if ((flyAt += dt) > 2 && flown >= 1) { quest('fly', Math.floor(flown)); flown -= Math.floor(flown); flyAt = 0; }
  collect(dt);
  for (const c of crew) stepCrew(c, dt);
  stepPeers(dt);
  updateAim();
  if ((refillAt += dt) > 5) { refillAt = 0; refillClouds(); regrowStrips(); repairUi(); }
  if ((siteAt += dt) > 0.5) { siteAt = 0; siteUi(); }
  if (!leaving && portalCool <= 0 && portalHit(p0, pilot.p) >= 0) {
    portalCool = 3;                                    // закрыл карту, не выбрав, — успеваешь вылететь из портала
    quest('portal');
    if (isPortal(target)) target = null;
    const e = materials.portalReward();
    if (e) { showMats(true); setTimeout(() => toast(`⚡ +${e} энергии — первый портал за сегодня`, 2400), 300); }
    flash();
    openMap('portal');
  }

  // корабль: базис пилота, крен только для вида
  const bank = pilot.bank * 0.7;
  const cb = Math.cos(bank), sb = Math.sin(bank);
  const right = [pilot.right[0] * cb + pilot.up[0] * sb, pilot.right[1] * cb + pilot.up[1] * sb, pilot.right[2] * cb + pilot.up[2] * sb];
  const up = cross(pilot.nose, right);
  ship.position.set(...pilot.p);
  _m4.makeBasis(_a.set(...right), _b.set(...up), _c.set(...pilot.nose));
  ship.quaternion.setFromRotationMatrix(_m4);
  flames.set(0.6 + (pilot.v / FLY.vmax) * 2.2);

  // камера сзади и чуть выше, с запасом на скорость
  const back = 26 + (pilot.v / FLY.vmax) * 10;
  camera.position.set(
    pilot.p[0] - pilot.nose[0] * back + up[0] * 8,
    pilot.p[1] - pilot.nose[1] * back + up[1] * 8,
    pilot.p[2] - pilot.nose[2] * back + up[2] * 8,
  );
  camera.up.set(up[0], up[1], up[2]);
  camera.lookAt(_look.set(pilot.p[0] + pilot.nose[0] * 60, pilot.p[1] + pilot.nose[1] * 60, pilot.p[2] + pilot.nose[2] * 60));
  sky.position.copy(camera.position);

  // кольца медленно крутятся, чтобы их было видно издалека
  for (const g of gateNodes) g.ring.rotation.z = t0 * 0.6;
  for (const n of portalNodes) { n.rotation.y = t0 * 0.9; n.rotation.x = t0 * 0.4; }

  // сетка края: проступает в последних 1500 единицах
  const edge = Math.max(0, (len(pilot.p) - (WORLD_R - 1500)) / 1500);
  edgeNet.visible = edge > 0.01;
  if (edgeNet.visible) edgeNet.material.opacity = Math.min(0.3, edge * 0.3);

  const secs = Math.floor(t0);
  $('clock').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  hud(dt);
  drawMini();

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ?debug — доступ к пилоту и трассам: так проверяют влёт, не подлетая к кольцу руками
if (qs.has('debug')) window.__world = { pilot, gates, stations, boost, debris, drops, stripGone, takeIt: () => takeBlock(), get aimTake() { return aimTake; }, setBuild: (v) => setBuilding(v), get ghostT() { return ghostT; }, tracks, byCode, FLY, openMap, closeMap, jumpTo, PORTAL_POS, crew, peers, world, lootList, lootGone, setBuilding, putBlock, takeBlock, get aimTake() { return aimTake; }, get net() { return net; }, get spaceState() { return spaceState; }, get target() { return target; } };

showMats(false);
showQuests();
showPilots();
joinSpace();
$('load-bar').style.width = '100%';
$('loading').classList.add('done');
setTimeout(() => { $('loading').hidden = true; }, 500);
if (back) toast(crew.length ? `🚀 Вылетели из трассы! С тобой летят: ${crew.map((c) => c.m.name).join(', ')}` : '🚀 Вылетели из трассы обратно в космос!', 3600);
else toast(gates.size > 1 ? `В космосе ${gates.size} трасс. Лети к ближайшему кольцу!` : 'Лети к кольцу — это старт трассы!', 3400);
if (!quests.doneCount()) setTimeout(() => toast(`📋 Задания дня: ${quests.list().map((q) => q.icon).join(' ')} — нажми 📋`, 3200), 3800);
requestAnimationFrame(frame);
