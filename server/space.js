/**
 * Общий открытый космос (world.html): все, кто входят, попадают в один и тот же космос, пока там меньше SPACE_MAX.
 * Дальше — «зайди позже». Хоста нет: сервер просто пересылает позиции кораблей остальным в космосе.
 * Трассы, порталы и хлам у всех и так одинаковые (из хеша), поэтому синхронизировать нужно только корабли.
 *
 * Сообщения клиента:  space-in { bid } → space-ok { me, peers, mine, blocks, loot } | space-full { msg }
 *                     space-pos { p, n, u, v } (≈8 в секунду) → остальным space-pos { id, … }
 *                     space-put { c: [i,j,k], ty } → всем space-block { k, ty, o } | себе space-no { why }
 *                     space-take { k } → всем space-unblock { k, ty, o, byTag, byName } (свой — снял, чужой — утащил)
 *                     space-loot { code, i } → всем space-looted { key, byTag, byName } (трофей трассы, отрастёт через сутки)
 *                     space-out → остальным space-gone { id }
 * Обрыв связи — тоже space-gone. Стройка — src/build.js, хранение — DATA_DIR/space.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BLOCK_TYPES, MAX_BLOCKS, MAX_PER_BUILDER, LOOT_PER_TRACK, LOOT_REGROW, cellOk, keyOfCell, cellFromKey, ownerTag, lootKey } from '../src/build.js';

export const SPACE_MAX = 4;

/* ── стройка: блоки в космосе и утащенные трофеи трасс; хранятся в DATA_DIR/space.json ── */
let FILE = '';
const blocks = new Map();                // 'i,j,k' → { t, bid, o, at }
const loot = new Map();                  // lootKey(код трассы, i) → когда утащили
export function spaceInit(dataDir) {
  FILE = path.join(dataDir, 'space.json');
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const [k, b] of d.blocks || []) if (cellFromKey(k) && BLOCK_TYPES[b.t]) blocks.set(k, b);
    for (const [k, at] of d.loot || []) loot.set(k, at);
  } catch { /* космос ещё пустой */ }
}
let saveT = null;
function save() {
  if (!FILE || saveT) return;
  saveT = setTimeout(() => {
    saveT = null;
    const now = Date.now();
    for (const [k, at] of loot) if (now - at > LOOT_REGROW) loot.delete(k);
    const tmp = `${FILE}.tmp`;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFile(tmp, JSON.stringify({ blocks: [...blocks], loot: [...loot] }), (err) => { if (!err) fs.rename(tmp, FILE, () => {}); });
  }, 2000);
}
const builderCount = (bid) => { let n = 0; for (const b of blocks.values()) if (b.bid === bid) n++; return n; };
const lootTaken = (key, now = Date.now()) => loot.has(key) && now - loot.get(key) < LOOT_REGROW;
/** Не чаще 6 построек/взятий в секунду с одного пилота. */
function rate(me) {
  const now = Date.now();
  me.buildBucket = Math.min(6, (me.buildBucket ?? 6) + ((now - (me.buildAt || now)) / 1000) * 6);
  me.buildAt = now;
  if (me.buildBucket < 1) return false;
  me.buildBucket--;
  return true;
}

const inSpace = new Map();               // id игрока → человек (из people в index.js)

const view = (p) => ({ id: p.id, name: p.name, color: p.color, emoji: p.emoji, ship: p.ship, kit: p.kit });
const num = (x, lim) => Number.isFinite(x) && Math.abs(x) <= lim;
const vec = (a, lim) => Array.isArray(a) && a.length === 3 && a.every((x) => num(x, lim));

function all(msg, send) {
  const s = JSON.stringify(msg);
  for (const p of inSpace.values()) send(p.ws, s);
}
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
      me.bid = typeof m.bid === 'string' && /^[\w-]{8,64}$/.test(m.bid) ? m.bid : `anon-${me.id}`;
      inSpace.set(me.id, me);
      const now = Date.now();
      send(me.ws, {
        t: 'space-ok', me: me.id, max: SPACE_MAX, mine: ownerTag(me.bid),
        peers: [...inSpace.values()].filter((p) => p.id !== me.id).map(view),
        blocks: [...blocks].map(([k, b]) => [k, b.t, b.o]),
        loot: [...loot].filter(([, at]) => now - at < LOOT_REGROW).map(([k]) => k),
      });
      others(me.id, { t: 'space-peer', p: view(me) }, send);
      log(`space: ${me.name}#${me.id} влетел (${inSpace.size}/${SPACE_MAX})`);
      return true;
    }
    case 'space-pos': {
      if (!inSpace.has(me.id) || !vec(m.p, 12000) || !vec(m.n, 1.01) || !vec(m.u, 1.01) || !num(m.v, 400)) return true;
      others(me.id, { t: 'space-pos', id: me.id, p: m.p.map((x) => Math.round(x * 10) / 10), n: m.n, u: m.u, v: m.v }, send);
      return true;
    }
    case 'space-put': {          // поставить блок: материалы клиент уже списал, при отказе вернёт
      if (!inSpace.has(me.id)) return true;
      const c = m.c, t = Number(m.ty);
      const no = (why) => send(me.ws, { t: 'space-no', c, k: 'put', ty: t, why });
      if (!rate(me)) return no('Не так быстро'), true;
      if (!cellOk(c) || !BLOCK_TYPES[t]) return no('Сюда нельзя'), true;
      const k = keyOfCell(c);
      if (blocks.has(k)) return no('Тут уже стоит блок'), true;
      if (blocks.size >= MAX_BLOCKS) return no('Космос застроен до отказа'), true;
      if (builderCount(me.bid) >= MAX_PER_BUILDER) return no(`У тебя уже ${MAX_PER_BUILDER} блоков — разбери старые`), true;
      const o = ownerTag(me.bid);
      blocks.set(k, { t, bid: me.bid, o, at: Date.now() });
      all({ t: 'space-block', k, ty: t, o }, send);
      save();
      return true;
    }
    case 'space-take': {         // снять свой или утащить чужой блок
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const c = cellFromKey(m.k), b = c && blocks.get(m.k);
      if (!b) { send(me.ws, { t: 'space-no', k: 'take', why: 'Этот блок уже кто-то забрал' }); return true; }
      blocks.delete(m.k);
      all({ t: 'space-unblock', k: m.k, ty: b.t, o: b.o, by: me.id, byName: `${me.emoji} ${me.name}`, byTag: ownerTag(me.bid) }, send);
      if (b.bid !== me.bid) log(`space: ${me.name}#${me.id} утащил блок`);
      save();
      return true;
    }
    case 'space-loot': {         // утащить трофей у трассы
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const i = Number(m.i), code = typeof m.code === 'string' && m.code.length < 6000 && /^r[12][\w-]+$/.test(m.code) ? m.code : '';
      if (!code || !Number.isInteger(i) || i < 0 || i >= LOOT_PER_TRACK) return true;
      const key = lootKey(code, i);
      if (lootTaken(key)) { send(me.ws, { t: 'space-no', k: 'loot', why: 'Этот трофей уже утащили' }); return true; }
      loot.set(key, Date.now());
      all({ t: 'space-looted', key, by: me.id, byTag: ownerTag(me.bid), byName: `${me.emoji} ${me.name}` }, send);
      save();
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
