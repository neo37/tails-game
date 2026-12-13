/**
 * Герои из фигур (без 3D-файлов): тело, голова, глаза, уши/рога, хвост, шапка, ноги и руки собираются кодом
 * и двигаются сами — шаг и бег, прыжок, стройка молотком, танец, радость и грусть. Готовые герои (Робот, Котик,
 * Динозаврик, Пингвин) и «Мой герой» из конструктора — это одна и та же сборка по «облику».
 *
 * Облик — 8 знаков base36: тело, глаза, уши, хвост, шапка, ноги, цвет, цвет живота (индексы в списках ниже).
 * Так его можно хранить в профиле и передавать по сети: сервер проверяет его тем же правилом (LOOK_RE).
 */
import * as THREE from 'three';

export { LOOK_PARTS, LOOK_COLORS, BELLY_COLORS, LOOK_RE, parseLook, lookCode, randomLook, TOY_PRESETS } from './look.js';
import { parseLook } from './look.js';

const G = {
  sphere: new THREE.SphereGeometry(1, 20, 14), box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.ConeGeometry(1, 1, 14), torus: new THREE.TorusGeometry(1, 0.28, 8, 20), capsule: new THREE.CapsuleGeometry(1, 1, 6, 12),
};
const DARK = new THREE.MeshStandardMaterial({ color: 0x232436, roughness: 0.4 });
const WHITE = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
const GOLD = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 0.6, roughness: 0.3, emissive: 0x6a4a00, emissiveIntensity: 0.3 });
const PINK = new THREE.MeshStandardMaterial({ color: 0xff8fb5, roughness: 0.5 });

function mesh(geo, mat, [x, y, z] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1], rot) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  if (rot) m.rotation.set(...rot);
  m.castShadow = true;
  return m;
}
/** Узел-шарнир: дети крутятся вокруг его точки (плечо, бедро, основание хвоста). */
function joint(parent, x, y, z) {
  const j = new THREE.Group();
  j.position.set(x, y, z);
  parent.add(j);
  return j;
}

/**
 * Собрать героя по облику. tint — цвет из профиля поверх основного (для готовых героев).
 * Возвращает { group, parts } — parts нужны для анимации (animateToy).
 */
export function makeToy(code, tint = '') {
  const L = parseLook(code);
  const main = new THREE.MeshStandardMaterial({ color: new THREE.Color(tint || L.color), roughness: 0.55, flatShading: L.body === 'box' });
  const belly = L.belly ? new THREE.MeshStandardMaterial({ color: new THREE.Color(L.belly), roughness: 0.6 }) : main;
  const group = new THREE.Group();
  const lift = L.feet === 'legs' ? 0 : L.feet === 'stubby' ? -0.35 : 0.2;
  const torso = joint(group, 0, lift, 0);       // всё, что качается при шаге
  const P = { torso, legs: [], arms: [], feet: L.feet, body: L.body };

  // тело и голова
  let headY, headR, torsoTop;
  if (L.body === 'box') {
    torso.add(mesh(G.box, main, [0, 1.85, 0], [1.8, 1.5, 1.3]));
    torso.add(mesh(G.box, belly, [0, 1.8, 0.62], [1.2, 1.0, 0.1]));
    headY = 3.5; headR = 0.95; torsoTop = 2.6;
  } else if (L.body === 'tall') {
    torso.add(mesh(G.capsule, main, [0, 1.95, 0], [0.8, 0.75, 0.75]));
    torso.add(mesh(G.sphere, belly, [0, 1.85, 0.42], [0.55, 0.75, 0.4]));
    headY = 3.65; headR = 0.95; torsoTop = 2.9;
  } else if (L.body === 'pear') {
    torso.add(mesh(G.sphere, main, [0, 1.65, 0], [1.25, 1.05, 1.1]));
    torso.add(mesh(G.sphere, belly, [0, 1.55, 0.55], [0.9, 0.8, 0.6]));
    headY = 3.25; headR = 0.95; torsoTop = 2.6;
  } else {
    torso.add(mesh(G.sphere, main, [0, 1.75, 0], [1.05, 1.0, 0.95]));
    torso.add(mesh(G.sphere, belly, [0, 1.7, 0.45], [0.75, 0.7, 0.55]));
    headY = 3.35; headR = 1.15; torsoTop = 2.65;
  }
  const head = joint(torso, 0, headY, 0);
  P.head = head;
  if (L.body === 'box') head.add(mesh(G.box, main, [0, 0, 0], [1.9, 1.55, 1.6]));
  else head.add(mesh(G.sphere, main, [0, 0, 0], [headR, headR * 0.95, headR * 0.92]));
  const fz = L.body === 'box' ? 0.82 : headR * 0.85;   // где лицо

  // глаза
  const eye = (x, y, sx, sy) => {
    head.add(mesh(G.sphere, WHITE, [x, y, fz - 0.05], [sx * 1.25, sy * 1.25, 0.12]));
    head.add(mesh(G.sphere, DARK, [x, y - sy * 0.1, fz + 0.04], [sx, sy, 0.1]));
    head.add(mesh(G.sphere, WHITE, [x + sx * 0.35, y + sy * 0.3, fz + 0.12], [sx * 0.3, sy * 0.3, 0.05]));
  };
  if (L.eyes === 'big') { eye(-0.38, 0.12, 0.22, 0.27); eye(0.38, 0.12, 0.22, 0.27); }
  else if (L.eyes === 'dots') { for (const s of [-1, 1]) head.add(mesh(G.sphere, DARK, [s * 0.35, 0.15, fz + 0.02], [0.1, 0.13, 0.08])); }
  else if (L.eyes === 'visor') head.add(mesh(G.box, new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x2299cc, emissiveIntensity: 0.9 }), [0, 0.15, fz + 0.02], [1.3, 0.38, 0.1]));
  else if (L.eyes === 'sleepy') { for (const s of [-1, 1]) head.add(mesh(G.torus, DARK, [s * 0.36, 0.12, fz + 0.02], [0.17, 0.17, 0.17], [0, 0, Math.PI])); }
  else eye(0, 0.15, 0.32, 0.36);
  // рот и щёки
  head.add(mesh(G.torus, DARK, [0, -0.32, fz + 0.02], [0.13, 0.13, 0.13]));
  if (L.body !== 'box') for (const s of [-1, 1]) head.add(mesh(G.sphere, PINK, [s * 0.66, -0.2, fz - 0.12], [0.16, 0.1, 0.05]));

  // уши, антенна, рожки
  const top = L.body === 'box' ? 0.8 : headR * 0.85;
  if (L.ears === 'cat') for (const s of [-1, 1]) head.add(mesh(G.cone, main, [s * 0.55, top + 0.1, 0], [0.32, 0.6, 0.25], [0, 0, -s * 0.35]));
  else if (L.ears === 'bunny') for (const s of [-1, 1]) {
    const e = joint(head, s * 0.35, top - 0.05, 0);
    e.rotation.z = -s * 0.15;
    e.add(mesh(G.capsule, main, [0, 0.75, 0], [0.2, 0.55, 0.15]));
    e.add(mesh(G.capsule, PINK, [0, 0.75, 0.1], [0.1, 0.45, 0.06]));
    (P.ears ||= []).push(e);
  } else if (L.ears === 'bear') for (const s of [-1, 1]) head.add(mesh(G.sphere, main, [s * 0.7, top - 0.05, -0.1], [0.32, 0.32, 0.2]));
  else if (L.ears === 'antenna') {
    const a = joint(head, 0, top, 0);
    a.add(mesh(G.cyl, DARK, [0, 0.35, 0], [0.05, 0.7, 0.05]));
    a.add(mesh(G.sphere, new THREE.MeshStandardMaterial({ color: 0xff5a6e, emissive: 0xff2244, emissiveIntensity: 0.8 }), [0, 0.75, 0], [0.16, 0.16, 0.16]));
    P.ears = [a];
  } else if (L.ears === 'horns') for (const s of [-1, 1]) head.add(mesh(G.cone, new THREE.MeshStandardMaterial({ color: 0xfff1c9, roughness: 0.4 }), [s * 0.45, top + 0.05, 0.05], [0.16, 0.45, 0.16], [0.2, 0, -s * 0.3]));

  // шапка
  const hatY = top + 0.05;
  if (L.hat === 'cap') {
    const c = new THREE.MeshStandardMaterial({ color: 0xe0434f, roughness: 0.6 });
    head.add(mesh(G.sphere, c, [0, hatY - 0.15, 0], [headR * 0.82, 0.42, headR * 0.82]));
    head.add(mesh(G.cyl, c, [0, hatY - 0.2, 0.55], [0.55, 0.05, 0.45]));
  } else if (L.hat === 'crown') {
    head.add(mesh(G.cyl, GOLD, [0, hatY + 0.05, 0], [0.55, 0.32, 0.55]));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; head.add(mesh(G.cone, GOLD, [Math.sin(a) * 0.48, hatY + 0.35, Math.cos(a) * 0.48], [0.12, 0.3, 0.12])); }
  } else if (L.hat === 'top') {
    head.add(mesh(G.cyl, DARK, [0, hatY - 0.05, 0], [0.85, 0.06, 0.85]));
    head.add(mesh(G.cyl, DARK, [0, hatY + 0.45, 0], [0.5, 0.95, 0.5]));
    head.add(mesh(G.cyl, new THREE.MeshStandardMaterial({ color: 0xe0434f }), [0, hatY + 0.1, 0], [0.52, 0.15, 0.52]));
  } else if (L.hat === 'bow') {
    for (const s of [-1, 1]) head.add(mesh(G.cone, PINK, [0.5 + s * 0.2, hatY, 0.2], [0.22, 0.4, 0.15], [0, 0, s * Math.PI / 2]));
    head.add(mesh(G.sphere, PINK, [0.5, hatY, 0.2], [0.12, 0.12, 0.12]));
  } else if (L.hat === 'flower') {
    const fl = joint(head, 0.35, hatY + 0.1, 0.15);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; fl.add(mesh(G.sphere, WHITE, [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0], [0.13, 0.13, 0.06])); }
    fl.add(mesh(G.sphere, GOLD, [0, 0, 0.04], [0.11, 0.11, 0.08]));
  }

  // руки
  const armY = torsoTop - 0.5, armX = L.body === 'box' ? 1.05 : L.body === 'pear' ? 1.15 : 0.95;
  for (const s of [-1, 1]) {
    const sh = joint(torso, s * armX, armY, 0);
    if (L.body === 'box') sh.add(mesh(G.box, main, [s * 0.15, -0.5, 0], [0.32, 1.0, 0.32]));
    else sh.add(mesh(G.capsule, main, [s * 0.12, -0.45, 0], [0.22, 0.45, 0.22], [0, 0, s * 0.2]));
    sh.add(mesh(G.sphere, belly === main ? main : belly, [s * 0.2, -1.0, 0], [0.25, 0.25, 0.25]));
    P.arms.push(sh);
  }
  // молоток для стройки (виден только во время удара)
  const hammer = new THREE.Group();
  hammer.add(mesh(G.cyl, new THREE.MeshStandardMaterial({ color: 0x8a5a33 }), [0, -0.3, 0.35], [0.06, 0.9, 0.06], [Math.PI / 2, 0, 0]));
  hammer.add(mesh(G.box, new THREE.MeshStandardMaterial({ color: 0x9aa4b8, metalness: 0.6, roughness: 0.3 }), [0, -0.3, 0.85], [0.45, 0.3, 0.3]));
  hammer.position.set(0.2, -0.95, 0);
  hammer.visible = false;
  P.arms[1].add(hammer);
  P.hammer = hammer;

  // ноги
  if (L.feet !== 'hover') for (const s of [-1, 1]) {
    const hip = joint(group, s * 0.5, L.feet === 'legs' ? 1.0 : 0.55, 0);
    if (L.feet === 'legs') {
      if (L.body === 'box') hip.add(mesh(G.box, main, [0, -0.45, 0], [0.4, 0.9, 0.4]));
      else hip.add(mesh(G.capsule, main, [0, -0.45, 0], [0.25, 0.45, 0.25]));
      hip.add(mesh(G.sphere, DARK, [0, -0.92, 0.18], [0.33, 0.18, 0.45]));
    } else hip.add(mesh(G.sphere, L.body === 'pear' && L.belly ? GOLD : main, [0, -0.4, 0.2], [0.38, 0.2, 0.5]));
    P.legs.push(hip);
  } else {
    group.add(mesh(G.sphere, new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.35, depthWrite: false }), [0, 0.35, 0], [0.9, 0.08, 0.9]));
  }

  // хвост
  if (L.tail !== 'none') {
    const t = joint(torso, 0, L.tail === 'dino' ? 1.2 : 1.35, L.body === 'pear' ? -1.0 : -0.85);
    if (L.tail === 'cat') { for (let i = 0; i < 5; i++) t.add(mesh(G.sphere, main, [0, i * 0.18, -i * 0.16], [0.14, 0.14, 0.14])); }
    else if (L.tail === 'dino') t.add(mesh(G.cone, main, [0, -0.1, -0.7], [0.45, 1.5, 0.4], [-Math.PI / 2 - 0.25, 0, 0]));
    else t.add(mesh(G.sphere, belly, [0, 0.1, -0.15], [0.42, 0.42, 0.42]));
    P.tail = t;
  }
  return { group, parts: P, look: L };
}

/**
 * Движение героя каждый кадр. st: { t, speedK (0..1), air, shot: { kind, t, dur } | null }.
 * Шаг/бег — качаются ноги и руки, тело подпрыгивает; в прыжке ноги поджаты, руки вверх;
 * build — удар молотком, dance — пляска с поворотом, cheer — прыжки с поднятыми руками, sad — голова вниз.
 */
export function animateToy(P, st, dt) {
  st.phase = (st.phase || 0) + dt * (2 + st.speedK * 9);
  const sw = Math.sin(st.phase), k = Math.min(1, st.speedK * 1.4);
  let armL = -sw * 0.8 * k, armR = sw * 0.8 * k, legL = sw * 0.75 * k, legR = -sw * 0.75 * k;
  let bob = Math.abs(Math.cos(st.phase)) * 0.18 * k, spin = 0, headTilt = Math.sin(st.t * 1.3) * 0.06, armSideL = 0, armSideR = 0;
  if (P.feet === 'hover') { bob = 0.35 + Math.sin(st.t * 2.4) * 0.25; legL = legR = 0; }
  if (st.air) { legL = legR = -0.6; armSideL = armSideR = 1.9; armL = armR = 0; }
  const sh = st.shot;
  if (P.hammer) P.hammer.visible = !!sh && sh.kind === 'build';
  if (sh) {
    const u = sh.t / sh.dur;
    if (sh.kind === 'build') { armR = -2.6 + Math.abs(Math.sin(sh.t * 7)) * 2.4; armL = 0.2; }
    else if (sh.kind === 'dance') { spin = Math.sin(sh.t * 2.2) * 1.2; bob = Math.abs(Math.sin(sh.t * 6)) * 0.45; armSideL = 1.2 + Math.sin(sh.t * 6) * 0.9; armSideR = 1.2 - Math.sin(sh.t * 6) * 0.9; legL = Math.sin(sh.t * 6) * 0.4; legR = -legL; }
    else if (sh.kind === 'cheer') { bob = Math.abs(Math.sin(sh.t * 7)) * 0.9; armSideL = armSideR = 2.6; }
    else if (sh.kind === 'sad') { headTilt = 0.45; armL = armR = 0.15; bob = -0.12; }
    else if (sh.kind === 'jump') { const q = Math.sin(Math.min(1, u) * Math.PI); bob = q * 0.3; armSideL = armSideR = q * 1.6; }
  }
  P.torso.position.y = (P.torso.userData.y0 ??= P.torso.position.y) + bob;
  P.torso.rotation.y = spin;
  P.head.rotation.x = headTilt;
  P.head.rotation.z = Math.sin(st.t * 0.9) * 0.05;
  const [aL, aR] = P.arms;
  aL.rotation.set(armL, 0, -armSideL);
  aR.rotation.set(armR, 0, armSideR);
  if (P.legs.length) { P.legs[0].rotation.x = legL; P.legs[1].rotation.x = legR; }
  if (P.tail) { P.tail.rotation.y = Math.sin(st.t * (5 + k * 6)) * 0.5; P.tail.rotation.x = -0.1 + Math.sin(st.t * 3) * 0.1; }
  if (P.ears) for (const [i, e] of P.ears.entries()) e.rotation.x = Math.sin(st.t * 4 + i) * 0.15 * (1 + k);
}
