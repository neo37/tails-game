/**
 * Осколки в гонке. Каждая разбиваемая преграда и каждый корабль ЗАРАНЕЕ делятся на куски (fracture): поверхность
 * модели режется на мелкие треугольники, они группируются вокруг случайных центров (ячейки Вороного) — так получаются
 * осколки настоящей формы, из того же материала. У каждого куска своя площадь → масса и момент инерции.
 *
 * Удар (burst) считается векторно: импульс корабля J делится между кусками по близости к точке удара (и по размеру
 * куска), кусок получает скорость Δv = J_i / m_i — лёгкие летят быстрее тяжёлых — и вращение ω = (r × J_i) / I,
 * где r — плечо от центра куска до точки удара. Дальше полёт в координатах тоннеля (s вдоль оси, x и y в сечении):
 * тяжесть вниз по сечению, сопротивление воздуха по отношению площадь/масса, отскок от стенок с потерей скорости,
 * трением и сбитым вращением. Через CRASH.ghost секунд куски тают — тогда же у корабля кончается «призрачность».
 */
import * as THREE from 'three';
import { radiusAt, sample, CRASH } from './race-sim.js';

const GRAVITY = 22, AIR = 0.9, BOUNCE = 0.42, FRICTION = 0.72, MAX = 320, WMAX = 28;
/** Поверхностная плотность: масса куска = площадь × плотность. */
export const DENSITY = { wall: 0.25, bar: 2.2, rock: 3.5, ship: 1.4 };
/** Масса корабля в тех же единицах, что и куски (p.mass — множитель по размеру модели). */
export const SHIP_MASS = 16;

const rnd = (a, b) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _ax = new THREE.Vector3();
const _P = [0, 0, 0], _R = [0, 0, 0], _U = [0, 0, 0], _T = [0, 0, 0];

/* ── заранее: модель → куски ── */

/** Треугольники сетки (в её собственных координатах), длинные стороны делим пополам, пока не станут короче edge. */
function triangles(geo, edge, cap) {
  const g = geo.index ? geo.toNonIndexed() : geo, a = g.getAttribute('position');
  let tris = [];
  for (let i = 0; i + 2 < a.count; i += 3) tris.push([a.getX(i), a.getY(i), a.getZ(i), a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1), a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)]);
  if (g !== geo) g.dispose();
  const e2 = edge * edge, d2 = (t, i, j) => (t[i] - t[j]) ** 2 + (t[i + 1] - t[j + 1]) ** 2 + (t[i + 2] - t[j + 2]) ** 2;
  for (let pass = 0; pass < 12 && tris.length < cap; pass++) {
    const next = [];
    let split = false;
    for (const t of tris) {
      const l = [d2(t, 0, 3), d2(t, 3, 6), d2(t, 6, 0)], k = l.indexOf(Math.max(...l));
      if (l[k] <= e2 || next.length + tris.length > cap * 2) { next.push(t); continue; }
      split = true;
      const i = k * 3, j = ((k + 1) % 3) * 3, o = ((k + 2) % 3) * 3;
      const m = [(t[i] + t[j]) / 2, (t[i + 1] + t[j + 1]) / 2, (t[i + 2] + t[j + 2]) / 2];
      const P = (n) => [t[n], t[n + 1], t[n + 2]];
      next.push([...P(i), ...m, ...P(o)], [...m, ...P(j), ...P(o)]);
    }
    tris = next;
    if (!split) break;
  }
  return tris;
}

function triArea(t) {
  const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2], vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2];
  return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}

/**
 * Делит все сетки внутри root на куски. pieces — сколько кусков всего (делятся между сетками по площади),
 * density — поверхностная плотность, skip(mesh) — что не дробить (пламя двигателей и т. п.).
 * Возвращает шаблоны: { src, geo, c (центр в координатах сетки), area, mass, I }.
 */
export function fracture(root, { pieces = 20, density = 1, skip } = {}) {
  const meshes = [];
  root.traverse((m) => { if (m.isMesh && m.geometry && m.geometry.getAttribute('position') && !Array.isArray(m.material) && !(skip && skip(m))) meshes.push(m); });
  const areaOf = (m) => { let s = 0; const a = triangles(m.geometry, Infinity, 1); for (const t of a) s += triArea(t); return s; };
  const areas = meshes.map(areaOf), total = areas.reduce((a, b) => a + b, 0) || 1;
  const out = [];
  meshes.forEach((mesh, mi) => {
    const n = Math.max(1, Math.round((pieces * areas[mi]) / total));
    mesh.geometry.computeBoundingBox();
    const size = mesh.geometry.boundingBox.getSize(_v).length();
    const tris = triangles(mesh.geometry, Math.max(size / Math.sqrt(n) / 2.2, 1e-3), 2600);
    const cen = tris.map((t) => [(t[0] + t[3] + t[6]) / 3, (t[1] + t[4] + t[7]) / 3, (t[2] + t[5] + t[8]) / 3]);
    // центры ячеек: самые удалённые друг от друга точки (куски примерно поровну) + случайный «вес» — края неровные
    const seeds = [cen[Math.floor(Math.random() * cen.length)]], dist = cen.map(() => Infinity);
    while (seeds.length < Math.min(n, cen.length)) {
      const s = seeds[seeds.length - 1];
      let best = 0;
      for (let i = 0; i < cen.length; i++) {
        dist[i] = Math.min(dist[i], (cen[i][0] - s[0]) ** 2 + (cen[i][1] - s[1]) ** 2 + (cen[i][2] - s[2]) ** 2);
        if (dist[i] > dist[best]) best = i;
      }
      seeds.push(cen[best]);
    }
    const jitter = seeds.map(() => rnd(0.4, 2.4));   // разный «вес» ячеек: есть крупные куски и мелочь
    const cells = seeds.map(() => []);
    cen.forEach((c, i) => {
      let k = 0, bd = Infinity;
      seeds.forEach((s, j) => { const d = ((c[0] - s[0]) ** 2 + (c[1] - s[1]) ** 2 + (c[2] - s[2]) ** 2) * jitter[j]; if (d < bd) { bd = d; k = j; } });
      cells[k].push(tris[i]);
    });
    for (const cell of cells) {
      if (!cell.length) continue;
      let area = 0;
      const c = new THREE.Vector3();
      for (const t of cell) { const a = triArea(t) + 1e-6; area += a; c.x += a * (t[0] + t[3] + t[6]) / 3; c.y += a * (t[1] + t[4] + t[7]) / 3; c.z += a * (t[2] + t[5] + t[8]) / 3; }
      c.divideScalar(area);
      const pos = new Float32Array(cell.length * 9);
      let r2 = 0;
      cell.forEach((t, i) => { for (let v = 0; v < 3; v++) { const x = t[v * 3] - c.x, y = t[v * 3 + 1] - c.y, z = t[v * 3 + 2] - c.z; pos.set([x, y, z], i * 9 + v * 3); r2 += x * x + y * y + z * z; } });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const mass = Math.max(area * density, 0.02);
      out.push({ src: mesh, geo, c, area, mass, I: mass * Math.max(r2 / (cell.length * 3), 0.01) });
    }
  });
  return out;
}

/* ── в игре ── */

export class Debris {
  constructor(scene) {
    this.scene = scene;
    this.pieces = [];
  }

  /**
   * Пустить куски frags (из fracture) модели root. track — ветка, s0 — где модель вдоль тоннеля.
   * V = [vs, vx, vy] — скорость, с которой куски летят и без удара; H = [s, x, y] — точка удара;
   * J = [js, jx, jy] — импульс удара (делится между кусками); spread — радиус пятна удара; radial — доля импульса
   * «от точки удара в стороны»; clone — модель остаётся целой (корабль теряет только куски), а не исчезает.
   */
  burst(track, s0, root, frags, { V = [0, 0, 0], H, J = [0, 0, 0], spread = 3, radial = 0.6, vcap = 120 } = {}) {
    root.updateMatrixWorld(true);
    sample(track, s0, track.pos, _P); sample(track, s0, track.right, _R); sample(track, s0, track.up, _U); sample(track, s0, track.tan, _T);
    const Jm = Math.hypot(...J);
    // где каждый кусок сейчас: в мире и в координатах тоннеля
    const at = frags.map((f) => {
      _v.copy(f.c).applyMatrix4(f.src.matrixWorld);
      const dx = _v.x - _P[0], dy = _v.y - _P[1], dz = _v.z - _P[2];
      return { s: s0 + dx * _T[0] + dy * _T[1] + dz * _T[2], x: dx * _R[0] + dy * _R[1] + dz * _R[2], y: dx * _U[0] + dy * _U[1] + dz * _U[2] };
    });
    // доля импульса: ближе к точке удара и крупнее (больше поверхность, в которую пришёлся удар) — больше
    const w = frags.map((f, i) => Math.exp(-((at[i].x - H[1]) ** 2 + (at[i].y - H[2]) ** 2 + ((at[i].s - H[0]) * 0.7) ** 2) / (2 * spread * spread)) * Math.sqrt(f.area));
    // доли импульса с потолком: кусок нельзя разогнать быстрее vcap (дальше его просто сметает вместе с кораблём),
    // излишек переходит к остальным кускам — суммарный импульс сохраняется
    if (Jm > 0) {
      const capK = frags.map((f) => (vcap * f.mass) / Jm);
      let free = w.map((x) => x), left = 1;
      const share = w.map(() => 0);
      for (let it = 0; it < 8 && left > 1e-6; it++) {
        const fw = free.reduce((a, b) => a + b, 0);
        if (fw <= 0) break;
        let used = 0;
        free.forEach((x, i) => {
          if (!x) return;
          const add = Math.min((left * x) / fw, capK[i] - share[i]);
          share[i] += add; used += add;
          if (share[i] >= capK[i] - 1e-9) free[i] = 0;
        });
        left -= used;
      }
      for (let i = 0; i < w.length; i++) w[i] = share[i];
    }
    const sw = w.reduce((a, b) => a + b, 0) || 1;
    // «врассыпную» от точки удара: внутренние силы разрыва, в сумме они импульса не добавляют (вычитаем среднее)
    const rad = at.map((p, i) => {
      const rs = p.s - H[0], rx = p.x - H[1], ry = p.y - H[2], rl = Math.hypot(rs, rx, ry) || 1, k = (w[i] / sw) * Jm * radial;
      return [(rs / rl) * k, (rx / rl) * k, (ry / rl) * k, rl];
    });
    const mean = [0, 1, 2].map((c) => rad.reduce((a, r) => a + r[c], 0));
    frags.forEach((f, i) => {
      const k = w[i] / sw, p = at[i], rl = rad[i][3];
      const rs = (p.s - H[0]) / rl, rx = (p.x - H[1]) / rl, ry = (p.y - H[2]) / rl;
      const Ji = [0, 1, 2].map((c) => J[c] * k + rad[i][c] - mean[c] * k);
      let dv = [Ji[0] / f.mass, Ji[1] / f.mass, Ji[2] / f.mass];
      const dl = Math.hypot(...dv);
      if (dl > vcap) dv = dv.map((c) => (c * vcap) / dl);
      // вращение: ω = (r × J) / I, r — от центра куска к точке удара; всё переводим в мир
      const rW = new THREE.Vector3(), JW = new THREE.Vector3();
      for (let c = 0; c < 3; c++) {
        rW.setComponent(c, -rx * rl * _R[c] - ry * rl * _U[c] - rs * rl * _T[c]);
        JW.setComponent(c, Ji[1] * _R[c] + Ji[2] * _U[c] + Ji[0] * _T[c]);
      }
      const omega = rW.cross(JW).divideScalar(f.I);
      if (omega.length() > WMAX) omega.setLength(WMAX);
      omega.x += rnd(-1, 1); omega.y += rnd(-1, 1); omega.z += rnd(-1, 1);   // неровные края — немного случайного кручения
      this.add(track, f, p, [V[0] + dv[0], V[1] + dv[1], V[2] + dv[2]], omega);
    });
  }

  add(track, f, p, v, omega) {
    if (this.pieces.length >= MAX) this.kill(0);
    const src = f.src.material, mat = src.clone();
    mat.transparent = true;
    mat.side = THREE.DoubleSide;
    const op = src.userData.op !== undefined ? src.userData.op : src.opacity;   // корабль мог как раз мигать
    mat.userData = { op };
    const m = new THREE.Mesh(f.geo, mat);
    f.src.matrixWorld.decompose(_v, m.quaternion, m.scale);
    this.scene.add(m);
    this.pieces.push({ m, track, f, s: p.s, x: p.x, y: p.y, vs: v[0], vx: v[1], vy: v[2], omega, size: Math.sqrt(f.area) * 0.5 * m.scale.x,
      drag: AIR * Math.min(3, f.area / f.mass), life: rnd(CRASH.ghost - 0.25, CRASH.ghost), scale0: m.scale.clone() });
  }

  /** cam — камера: кусок у самого объектива гаснет, чтобы не закрывать полэкрана. */
  step(dt, cam) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const d = this.pieces[i];
      d.life -= dt;
      if (d.life <= 0) { this.kill(i); continue; }
      // полёт: тяжесть вниз по сечению, сопротивление воздуха — лёгкие плоские куски тормозятся сильнее
      d.vy -= GRAVITY * dt;
      const k = 1 - Math.min(0.9, d.drag * dt);
      d.vx *= k; d.vy *= k; d.vs *= 1 - Math.min(0.9, d.drag * 0.5 * dt);
      d.x += d.vx * dt; d.y += d.vy * dt; d.s += d.vs * dt;
      // стенка тоннеля: отражаем скорость по нормали, вдоль стенки — трение, вращение сбивается
      const lim = radiusAt(d.track, d.s) - Math.min(d.size, 1.2), r = Math.hypot(d.x, d.y);
      if (r > lim) {
        const nx = d.x / r, ny = d.y / r, vn = d.vx * nx + d.vy * ny;
        d.x = nx * lim; d.y = ny * lim;
        if (vn > 0) {
          d.vx -= nx * vn * (1 + BOUNCE); d.vy -= ny * vn * (1 + BOUNCE);
          d.vx *= FRICTION; d.vy *= FRICTION; d.vs *= FRICTION;
          d.omega.multiplyScalar(0.6).add(_ax.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(vn * 0.3));
        }
      }
      sample(d.track, d.s, d.track.pos, _P); sample(d.track, d.s, d.track.right, _R); sample(d.track, d.s, d.track.up, _U);
      d.m.position.set(_P[0] + _R[0] * d.x + _U[0] * d.y, _P[1] + _R[1] * d.x + _U[1] * d.y, _P[2] + _R[2] * d.x + _U[2] * d.y);
      const w = d.omega.length();
      if (w > 1e-4) d.m.quaternion.premultiply(_q.setFromAxisAngle(_ax.copy(d.omega).divideScalar(w), w * dt));
      // последние полсекунды тает и уменьшается
      const fade = Math.min(1, d.life / 0.5);
      const near = cam ? Math.min(1, Math.max(0, (d.m.position.distanceTo(cam.position) - 2.5) / 5)) : 1;
      d.m.material.opacity = d.m.material.userData.op * fade * near;
      d.m.visible = near > 0.02;
      d.m.scale.copy(d.scale0).multiplyScalar(0.4 + 0.6 * fade);
    }
  }

  kill(i) {
    const d = this.pieces[i];
    this.scene.remove(d.m);
    d.m.material.dispose();       // геометрия — общий шаблон, её не трогаем
    this.pieces.splice(i, 1);
  }

  get count() { return this.pieces.length; }
}
