/**
 * Общий открытый космос (world.html): все, кто входят, попадают в один и тот же космос, пока там меньше SPACE_MAX.
 * Дальше — «зайди позже». Хоста нет: сервер просто пересылает позиции кораблей остальным в космосе.
 * Трассы, порталы и хлам у всех и так одинаковые (из хеша), поэтому синхронизировать нужно только корабли.
 *
 * Сообщения клиента:  space-in → space-ok { me, peers } | space-full { msg }
 *                     space-pos { p, n, u, v } (≈8 в секунду) → остальным space-pos { id, … }
 *                     space-out → остальным space-gone { id }
 * Обрыв связи — тоже space-gone.
 */
export const SPACE_MAX = 4;

const inSpace = new Map();               // id игрока → человек (из people в index.js)

const view = (p) => ({ id: p.id, name: p.name, color: p.color, emoji: p.emoji, ship: p.ship, kit: p.kit });
const num = (x, lim) => Number.isFinite(x) && Math.abs(x) <= lim;
const vec = (a, lim) => Array.isArray(a) && a.length === 3 && a.every((x) => num(x, lim));

function others(id, msg, send) {
  const s = JSON.stringify(msg);
  for (const [pid, p] of inSpace) if (pid !== id) send(p.ws, s);
}

export function spaceLeave(me, send) {
  if (!me || !inSpace.has(me.id)) return;
  inSpace.delete(me.id);
  others(me.id, { t: 'space-gone', id: me.id }, send);
}

/** true — сообщение про космос (обработано). */
export function spaceMsg(me, m, send, log = () => {}) {
  switch (m.t) {
    case 'space-in': {
      if (!inSpace.has(me.id) && inSpace.size >= SPACE_MAX) {
        send(me.ws, { t: 'space-full', max: SPACE_MAX, msg: `В космосе уже ${SPACE_MAX} пилота — загляни чуть позже` });
        return true;
      }
      inSpace.set(me.id, me);
      send(me.ws, { t: 'space-ok', me: me.id, max: SPACE_MAX, peers: [...inSpace.values()].filter((p) => p.id !== me.id).map(view) });
      others(me.id, { t: 'space-peer', p: view(me) }, send);
      log(`space: ${me.name}#${me.id} влетел (${inSpace.size}/${SPACE_MAX})`);
      return true;
    }
    case 'space-pos': {
      if (!inSpace.has(me.id) || !vec(m.p, 12000) || !vec(m.n, 1.01) || !vec(m.u, 1.01) || !num(m.v, 400)) return true;
      others(me.id, { t: 'space-pos', id: me.id, p: m.p.map((x) => Math.round(x * 10) / 10), n: m.n, u: m.u, v: m.v }, send);
      return true;
    }
    case 'space-out':
      spaceLeave(me, send);
      log(`space: ${me.name}#${me.id} вылетел (${inSpace.size}/${SPACE_MAX})`);
      return true;
    default:
      return false;
  }
}

export const spaceCount = () => inSpace.size;
