/**
 * Осколки в открытом космосе. Куски режутся тем же fracture() из debris.js, что и в гонке (настоящая форма, массы,
 * моменты инерции), но летят свободно: без тяжести и тоннеля, с лёгким «космическим» сопротивлением, чтобы не улетали навсегда.
 * Удар: импульс J делится между кусками по близости к точке удара, Δv = J_i / m_i, вращение ω = (r × J_i) / I.
 */
import * as THREE from 'three';
import { SPACE_CRASH } from './station.js';

const DRAG = 0.6, MAX = 90, WMAX = 24;
const rnd = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3();

export class SpaceDebris {
  constructor(scene) { this.scene = scene; this.pieces = []; }

  /**
   * Рассыпать модель root (её куски frags из fracture). V — скорость корабля в мире, hit — точка удара,
   * J — импульс удара в мире (вектор), radial — сколько импульса уходит «врассыпную» от точки удара.
   */
  burst(root, frags, { V = [0, 0, 0], hit, J = [0, 0, 0], radial = 0.8, vcap = 90 } = {}) {
    root.updateMatrixWorld(true);
    const Jm = Math.hypot(...J);
    const at = frags.map((f) => _v.copy(f.c).applyMatrix4(f.src.matrixWorld).toArray());
    const h = hit || at[0];
    const w = frags.map((f, i) => Math.exp(-((at[i][0] - h[0]) ** 2 + (at[i][1] - h[1]) ** 2 + (at[i][2] - h[2]) ** 2) / 18) * Math.sqrt(f.area) + 1e-3);
    const sw = w.reduce((a, b) => a + b, 0);
    frags.forEach((f, i) => {
      const k = w[i] / sw, r = [at[i][0] - h[0], at[i][1] - h[1], at[i][2] - h[2]], rl = Math.hypot(...r) || 1;
      const Ji = [0, 1, 2].map((c) => J[c] * k + (r[c] / rl) * Jm * radial * k);
      let dv = Ji.map((c) => c / f.mass);
      const dl = Math.hypot(...dv);
      if (dl > vcap) dv = dv.map((c) => (c * vcap) / dl);
      const omega = new THREE.Vector3(...r).negate().cross(new THREE.Vector3(...Ji)).divideScalar(f.I);
      if (omega.length() > WMAX) omega.setLength(WMAX);
      omega.x += rnd(-2, 2); omega.y += rnd(-2, 2); omega.z += rnd(-2, 2);
      this.add(f, at[i], [V[0] + dv[0], V[1] + dv[1], V[2] + dv[2]], omega);
    });
  }

  add(f, p, v, omega) {
    if (this.pieces.length >= MAX) this.kill(0);
    const src = f.src.material, mat = src.clone();
    mat.transparent = true; mat.side = THREE.DoubleSide;
    const op = src.userData.op !== undefined ? src.userData.op : src.opacity;
    const m = new THREE.Mesh(f.geo, mat);
    f.src.matrixWorld.decompose(_v, m.quaternion, m.scale);
    m.position.set(...p);                                  // геометрия куска уже отцентрована по f.c (fracture)
    this.scene.add(m);
    this.pieces.push({ m, op, v, omega, life: rnd(SPACE_CRASH.ghost - 0.3, SPACE_CRASH.ghost + 0.4), scale0: m.scale.clone() });
  }

  step(dt, cam) {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const d = this.pieces[i];
      d.life -= dt;
      if (d.life <= 0) { this.kill(i); continue; }
      const k = 1 - Math.min(0.9, DRAG * dt);
      for (let c = 0; c < 3; c++) d.v[c] *= k;
      d.m.position.x += d.v[0] * dt; d.m.position.y += d.v[1] * dt; d.m.position.z += d.v[2] * dt;
      const w = d.omega.length();
      if (w > 1e-4) d.m.quaternion.premultiply(_q.setFromAxisAngle(_ax.copy(d.omega).divideScalar(w), w * dt));
      const fade = Math.min(1, d.life / 0.5);
      const near = cam ? Math.min(1, Math.max(0, (d.m.position.distanceTo(cam.position) - 3) / 6)) : 1;
      d.m.material.opacity = d.op * fade * near;
      d.m.visible = near > 0.02;
      d.m.scale.copy(d.scale0).multiplyScalar(0.4 + 0.6 * fade);
    }
  }

  kill(i) {
    const d = this.pieces[i];
    this.scene.remove(d.m);
    d.m.material.dispose();
    this.pieces.splice(i, 1);
  }
}
