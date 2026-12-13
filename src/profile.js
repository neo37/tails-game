/** Профиль: кто твой персонаж, какого он цвета, как тебя зовут. Всё сохраняется сразу и видно другим в командной игре. */
import { openMath } from './math-earn.js';
import { points, MATH_DAY } from './points.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { me, saveMe, COLORS, EMOJIS, TINTS, HERO_IDS, SHIP_IDS } from './net.js';
import { NICK_ADJ, NICK_WHO, nickOf, nickParts, randomNick } from './nick.js';
import { SHIPS, shipIcon, makeShip } from './ships.js';
import { Runner, HEROES, loadRunnerModel, isToy } from './runner.js';
import { LOOK_PARTS, LOOK_COLORS, BELLY_COLORS, parseLook, lookCode, randomLook } from './toys.js';

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
if (qs.get('back') === 'lobby') { $('back').href = 'lobby.html'; $('back').textContent = '← В лобби'; }
const profile = me();

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: qs.has('debug') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
camera.position.set(0, 3.2, 11);
camera.lookAt(0, 2.3, 0);
scene.add(new THREE.HemisphereLight(0xdff4ff, 0x4a6a58, 1.6));
const sun = new THREE.DirectionalLight(0xfff4d8, 2.4);
sun.position.set(4, 8, 6);
scene.add(sun);

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
let runner = null, drawId = 0;
async function draw() {
  const id = ++drawId;
  $('stage-hint').textContent = 'Загружаем…';
  await loadRunnerModel(loader, profile.hero);
  if (id !== drawId) return;
  if (runner) runner.dispose();
  runner = new Runner(scene, { color: profile.color, hero: profile.hero, tint: profile.tint, look: profile.look, me: true });
  runner.dance(600);
  $('stage-hint').textContent = profile.hero === 'ghost' ? 'Призрак: в игре растёт за ракушки, как замок' : HEROES[profile.hero].name;
  $('maker-open').hidden = profile.hero !== 'mine';
  $('tints').closest('.field').hidden = profile.hero === 'mine';     // у своего героя цвета — в конструкторе
}
const save = () => { saveMe(profile); };

/* корабль для гонки парит рядом с персонажем, в цвете кольца */
let ship = null;
function drawShip() {
  if (ship) scene.remove(ship);
  ship = makeShip(profile.ship, profile.color);
  ship.scale.setScalar(0.5);
  ship.position.set(2.1, 4.1, 0);
  scene.add(ship);
}

const mark = (host, v) => host.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
function pick(host, list, key, html, redraw) {
  host.innerHTML = list.map(html).join('');
  mark(host, profile[key]);
  host.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    profile[key] = b.dataset.v;
    mark(host, profile[key]);
    save();
    if (redraw) draw();
    drawShip();
  };
}
pick($('heroes'), HERO_IDS, 'hero', (v) => `<button type="button" data-v="${v}"><b>${HEROES[v].emoji}</b>${HEROES[v].name}</button>`, true);
$('heroes').addEventListener('click', (e) => { if (e.target.closest('[data-v="mine"]')) openMaker(); });

/* ── конструктор своего героя: детали и цвета, всё видно сразу на сцене ── */
function renderMaker() {
  const L = parseLook(profile.look);
  const rows = LOOK_PARTS.map(([k, title, opts]) => `<div class="row">${title}<div class="opts">${
    opts.map(([v, n]) => `<button type="button" data-k="${k}" data-v="${v}" class="${L[k] === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>`);
  const sw = (k, list) => list.map((c) => `<button type="button" data-k="${k}" data-v="${c}" class="sw ${c ? '' : 'same'} ${L[k] === c ? 'on' : ''}" ${c ? `style="background:${c}"` : ''} aria-label="${c || 'как тело'}">${c ? '' : '='}</button>`).join('');
  rows.push(`<div class="row">Цвет<div class="opts">${sw('color', LOOK_COLORS)}</div></div>`);
  rows.push(`<div class="row">Живот и лапки<div class="opts">${sw('belly', BELLY_COLORS)}</div></div>`);
  $('maker-parts').innerHTML = rows.join('');
}
function openMaker() { renderMaker(); $('maker').hidden = false; }
$('maker-open').onclick = openMaker;
$('maker-done').onclick = () => { $('maker').hidden = true; };
$('maker-dice').onclick = () => { profile.look = randomLook(); save(); renderMaker(); draw(); };
$('maker-parts').onclick = (e) => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  const L = parseLook(profile.look);
  L[b.dataset.k] = b.dataset.v;
  profile.look = lookCode(L);
  save(); renderMaker(); draw();
};
pick($('tints'), TINTS, 'tint', (v) => (v ? `<button type="button" data-v="${v}" style="background:${v}" aria-label="цвет"></button>` : '<button type="button" data-v="" class="none" title="Как есть"></button>'), true);
pick($('colors'), COLORS, 'color', (v) => `<button type="button" data-v="${v}" style="background:${v}" aria-label="кольцо"></button>`, true);
pick($('emojis'), EMOJIS, 'emoji', (v) => `<button type="button" data-v="${v}">${v}</button>`, false);
pick($('ships'), SHIP_IDS, 'ship', (v) => `<button type="button" data-v="${v}" title="${SHIPS[v].name}" aria-label="Корабль: ${SHIPS[v].name}">${shipIcon(v, profile.color)}</button>`, false);
$('ships').addEventListener('click', () => { $('stage-hint').textContent = `Корабль в гонке: ${SHIPS[profile.ship].name}`; });
$('colors').addEventListener('click', () => { $('ships').querySelectorAll('path').forEach((p) => p.setAttribute('fill', profile.color)); });
drawShip();
/* имя — из готовых слов (src/nick.js): «какой» подстраивается под род «кого» */
function fillNick() {
  const [a, w] = nickParts(profile.name) || [0, 0];
  $('nick-w').innerHTML = NICK_WHO.map(([word], i) => `<option value="${i}">${word}</option>`).join('');
  $('nick-a').innerHTML = NICK_ADJ.map((forms, i) => `<option value="${i}">${forms[NICK_WHO[w][1]]}</option>`).join('');
  $('nick-a').value = String(a); $('nick-w').value = String(w);
}
const setName = (name) => { profile.name = name; save(); fillNick(); };
$('nick-a').onchange = $('nick-w').onchange = () => setName(nickOf(Number($('nick-a').value), Number($('nick-w').value)));
$('nick-dice').onclick = () => setName(randomNick());
fillNick();

const clock = new THREE.Clock();
function tick() {
  requestAnimationFrame(tick);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  const dt = Math.min(clock.getDelta(), 0.1);
  if (runner) { runner.yaw += dt * 0.5; runner.root.rotation.y = runner.yaw; runner.update(dt); }
  if (ship) { ship.rotation.y += dt * 0.8; ship.position.y = 4.1 + Math.sin(performance.now() / 600) * 0.15; }
  renderer.render(scene, camera);
}
try { await draw(); } catch (e) { console.error(e); $('stage-hint').textContent = 'Не получилось загрузить персонажа'; }
tick();
if (qs.has('debug')) window.__pf = { profile, get runner() { return runner; }, get ship() { return ship; } };

/* ── заработать ⭐ примерами (src/math-earn.js) ── */
function earnInfo() {
  document.getElementById('earn-bal').textContent = `⭐ ${points.balance()}`;
  document.getElementById('earn-day').textContent = `Сегодня за примеры: ⭐${points.mathToday()} из ${MATH_DAY}`;
}
document.getElementById('math-open').onclick = () => openMath(earnInfo);
earnInfo();
