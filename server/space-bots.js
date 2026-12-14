/**
 * Боты общего космоса (docs/GAMEDESIGN-SPACE.md, п. 8.3). Пока в космосе есть хоть один человек, кораблей всегда
 * SPACE_MAX: 3 бота при одном игроке, 2 при двоих, 1 при троих. Вошёл человек — один бот улетает; людей нет — ботов нет.
 * Летают на сервере теми же stepPilot / станциями, что у клиента: облака, станции, порталы; влетают в гонку через
 * старт, пропадают на время гонки и вылетают из раструба. Ничего не разбирают и не строят.
 * Для клиентов бот — обычный пилот: space-peer / space-pos / space-gone, с полем bot: true.
 */
import { newPilot, stepPilot, len, norm, dot, cross, hash32, PORTAL_POS } from '../src/world-sim.js';
import { CLOUD_POS } from '../src/materials.js';
import { hitAny, SHIP_HIT_R } from '../src/station.js';
const SHIP_IDS = ['wedge', 'arrow', 'delta'];          // как в src/ships.js (там three.js — серверу не подходит)

const NAMES = ['Комета', 'Пиксель', 'Бублик', 'Звездун', 'Шуруп', 'Орбитка', 'Метеор', 'Винтик', 'Кварк', 'Зигзаг', 'Фотон', 'Ракетка'];
const COLORS = ['#ff7a59', '#7ad3ff', '#b78cff', '#7dff9b', '#ffd84d', '#ff8fd0'];
const DT = 0.1, POS_EVERY = 1;                  // шаг 10 раз в секунду, позиция каждый шаг (≈ как у людей)
const NO_GATES = new Map();

let seq = 0;
const rnd = (b) => { b.seed = (b.seed * 16807) % 2147483647; return b.seed / 2147483647; };

export class SpaceBots {
  /** world() → { stations: Map, gates: Map } — те же станции, что у клиентов; out(msg) — всем в космосе. */
  constructor(world, out) {
    this.world = world; this.out = out; this.list = []; this.timer = null;
  }
  views() { return this.list.filter((b) => !b.away).map((b) => b.view); }
  /** Сколько людей сейчас в космосе — столько ботов, чтобы всего было max. */
  sync(humans, max) {
    const want = humans > 0 ? Math.max(0, max - humans) : 0;
    while (this.list.length > want) {
      const b = this.list.pop();
      if (!b.away) this.out({ t: 'space-gone', id: b.view.id });
    }
    while (this.list.length < want) this.spawn();
    if (want && !this.timer) this.timer = setInterval(() => this.step(), DT * 1000);
    if (!want && this.timer) { clearInterval(this.timer); this.timer = null; }
  }
  spawn() {
    const n = ++seq, seed = (hash32(`bot:${n}:${Date.now()}`) % 2147483646) + 1;
    const b = { seed, think: 0, goal: null, plan: 'fly', away: 0, race: null, tick: 0 };
    const used = new Set(this.list.map((x) => x.name)), free = NAMES.filter((x) => !used.has(x));
    const name = free[Math.floor(rnd(b) * free.length)] || NAMES[n % NAMES.length];   // имена у ботов не повторяются
    b.name = name;
    b.view = { id: -n, name: `🤖 ${name}`, color: COLORS[n % COLORS.length], emoji: '🤖', ship: SHIP_IDS[n % SHIP_IDS.length], kit: '', bot: true };
    // появляется у случайного облака — чтобы не на голове у игрока
    const c = CLOUD_POS[Math.floor(rnd(b) * CLOUD_POS.length)] || [0, 0, 0];
    b.q = newPilot([c[0] + 200, c[1] + 80, c[2]], norm([-c[0] || 1, 0, -c[2] || 1]));
    this.list.push(b);
    this.out({ t: 'space-peer', p: b.view });
  }
  pick(b) {
    const { gates } = this.world(), list = [...gates.entries()];
    const r = rnd(b);
    if (r < 0.4 && list.length) {                     // на гонку: сначала к точке перед раструбом, потом в него
      const [code, g] = list[Math.floor(rnd(b) * list.length)];
      b.plan = 'approach'; b.race = { code, g };
      b.goal = g.pos.map((v, k) => v - g.nose[k] * 260);
    } else {
      const pool = r < 0.8 ? CLOUD_POS : PORTAL_POS;
      const p = pool[Math.floor(rnd(b) * pool.length)] || [0, 0, 0];
      b.plan = 'fly'; b.race = null;
      b.goal = [p[0] + 140, p[1] + 70, p[2]];          // мимо центра: в портал не влетают
    }
    b.think = 40 + rnd(b) * 30;
  }
  step() {
    const { stations } = this.world();
    for (const b of this.list) {
      if (b.away > 0) {                               // в гонке
        b.away -= DT;
        if (b.away <= 0) {
          const g = b.race.g, out = g.nose.map((x) => -x);
          b.q = newPilot(g.pos.map((v, k) => v - g.nose[k] * 70), out);
          b.q.v = 60; b.q.vel = out.map((x) => x * 60);
          b.plan = 'fly'; b.race = null; b.think = 0;
          this.out({ t: 'space-peer', p: b.view });
        }
        continue;
      }
      b.think -= DT;
      const dist = b.goal ? len([b.goal[0] - b.q.p[0], b.goal[1] - b.q.p[1], b.goal[2] - b.q.p[2]]) : 0;
      if (b.plan === 'approach' && b.goal && dist < 90) { b.plan = 'enter'; b.goal = b.race.g.pos.map((v, k) => v + b.race.g.nose[k] * 30); }
      else if (b.plan === 'enter' && dist < 45) {      // влетел в старт — гонка ≈ 60–95 с
        b.away = 60 + rnd(b) * 35;
        this.out({ t: 'space-gone', id: b.view.id });
        continue;
      } else if (!b.goal || b.think <= 0 || (b.plan === 'fly' && dist < 260)) this.pick(b);
      const d = norm([b.goal[0] - b.q.p[0], b.goal[1] - b.q.p[1], b.goal[2] - b.q.p[2]]);
      const sr = cross(b.q.nose, b.q.up), ahead = dot(d, b.q.nose);
      const slow = b.plan !== 'fly' && dist < 400 && b.q.v > 45;
      const inp = { x: Math.max(-1, Math.min(1, dot(d, sr) * 2.5 + (ahead < 0 ? 1 : 0))), y: Math.max(-1, Math.min(1, dot(d, b.q.up) * 2.5)), brake: slow };
      stepPilot(b.q, inp, NO_GATES, DT);
      if (b.plan !== 'enter') {                       // в станции не врезаются: отскок и новая цель
        const h = hitAny(stations, b.q.p, SHIP_HIT_R);
        if (h) {
          for (let k = 0; k < 3; k++) b.q.p[k] += h.n[k] * (h.depth + 0.05);
          const vn = dot(b.q.vel, h.n);
          if (vn < 0) for (let k = 0; k < 3; k++) b.q.vel[k] -= h.n[k] * vn * 1.4;
          if (b.plan === 'fly') b.think = 0;
        }
      }
      if (++b.tick % POS_EVERY === 0) {
        const r = (x) => Math.round(x * 10) / 10, f = (x) => +x.toFixed(4);
        this.out({ t: 'space-pos', id: b.view.id, p: b.q.p.map(r), n: b.q.nose.map(f), u: b.q.up.map(f), v: r(b.q.v) });
      }
    }
  }
}
