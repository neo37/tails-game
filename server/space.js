/**
 * Общий открытый космос (world.html): все, кто входят, попадают в один и тот же космос, пока там меньше SPACE_MAX.
 * Дальше — «зайди позже». Хоста нет: сервер просто пересылает позиции кораблей остальным в космосе.
 * Трассы, порталы и хлам у всех и так одинаковые (из хеша), поэтому синхронизировать нужно только корабли.
 *
 * Сообщения клиента:  space-in { bid } → space-ok { me, peers, mine, blocks, loot, strips } | space-full { msg }
 *                     space-pos { p, n, u, v } (≈8 в секунду) → остальным space-pos { id, … }
 *                     space-put { c: [i,j,k], ty } → всем space-block { k, ty, o } | себе space-no { why }
 *                     space-take { k } → всем space-unblock { k, ty, o, byTag, byName } (свой — снял, чужой — утащил)
 *                     space-loot { code, i } → всем space-looted { key, byTag, byName } (трофей трассы, отрастёт через сутки)
 *                     space-strip { code, k } → всем space-stripped { key, k, ty, byTag, byName } (блок трассы-станции, отрастёт через 6 ч)
 *                     space-repair { code } → всем space-repaired { key, byTag, byName } (все дырки станции сразу)
 *                     space-out → остальным space-gone { id }
 *                     space-found { plot, code } → всем space-built { plot, code, o, name, until } (стройплощадка, п. 8.2)
 *                     space-unbuild { plot } → всем space-unbuilt { plot, code, o, gone, why }; space-raced { code } — продление
 * Боты (server/space-bots.js) для клиентов — обычные пилоты с bot: true.
 * Обрыв связи — тоже space-gone. Стройка — src/build.js, хранение — DATA_DIR/space.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BLOCK_TYPES, MAX_BLOCKS, MAX_PER_BUILDER, LOOT_PER_TRACK, LOOT_REGROW, cellOk, keyOfCell, cellFromKey, ownerTag, lootKey,
  STRIP_REGROW, STRIP_SHARE, STRIP_DAY, STRIP_GIVES, stripCell, trackKey, BUILD_DAYS, BUILD_EXTEND } from '../src/build.js';
import { BUILD_PLOTS, CATALOG_PLOTS } from '../src/world-sim.js';
import { placeStations, stationOf } from '../src/station.js';
import { SpaceBots } from './space-bots.js';
import { decode, encode, keyOf, BLOCKS, analyze, EXAMPLES } from '../src/race-design.js';

export const SPACE_MAX = 4;

/* ── стройка: блоки в космосе и утащенные трофеи трасс; хранятся в DATA_DIR/space.json ── */
let FILE = '';
const blocks = new Map();                // 'i,j,k' → { t, bid, o, at }
const loot = new Map();                  // lootKey(код трассы, i) → когда утащили
const strips = new Map();                // trackKey(код) → Map 'x,y,z' → когда сняли (разбор станций, п. 7.4)
const stripDay = new Map();              // ключ строителя → { day, n }: сколько блоков трасс снял сегодня
const designs = new Map();               // код → разобранная трасса (кэш decode)
const built = new Map();                 // участок → { plot, code, bid, o, name, until } — стройплощадки (п. 8.2)
const refunds = new Map();               // ключ строителя → [{ code, gone: [клетки] }]: истёкшие стройки, детали вернуть
let catalogOf = () => [];                // коды каталога в том же порядке, что GET /api/tracks (задаёт index.js)
function designOf(code) {
  if (!designs.has(code)) { if (designs.size > 500) designs.clear(); designs.set(code, decode(code)); }
  return designs.get(code);
}
/** Снятые и ещё не отросшие блоки станции code. */
function activeStrips(code, now = Date.now()) {
  const m = strips.get(code);
  if (!m) return null;
  for (const [k, at] of m) if (now - at >= STRIP_REGROW) m.delete(k);
  if (!m.size) { strips.delete(code); return null; }
  return m;
}
export function spaceInit(dataDir, opts = {}) {
  if (opts.catalog) catalogOf = opts.catalog;
  FILE = path.join(dataDir, 'space.json');
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const [k, b] of d.blocks || []) if (cellFromKey(k) && BLOCK_TYPES[b.t]) blocks.set(k, b);
    for (const [k, at] of d.loot || []) loot.set(k, at);
    for (const [code, list] of d.strips || []) strips.set(code, new Map(list));
    for (const b of d.built || []) if (BUILD_PLOTS.includes(b.plot) && designOf(b.code)) built.set(b.plot, b);
    for (const [bid, list] of d.refunds || []) refunds.set(bid, list);
  } catch { /* космос ещё пустой */ }
}
let saveT = null;
function save() {
  if (!FILE || saveT) return;
  saveT = setTimeout(() => {
    saveT = null;
    const now = Date.now();
    for (const [k, at] of loot) if (now - at > LOOT_REGROW) loot.delete(k);
    for (const code of [...strips.keys()]) activeStrips(code, now);
    const tmp = `${FILE}.tmp`;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFile(tmp, JSON.stringify({ blocks: [...blocks], loot: [...loot], strips: [...strips].map(([c, m]) => [c, [...m]]), built: [...built.values()], refunds: [...refunds] }), (err) => { if (!err) fs.rename(tmp, FILE, () => {}); });
  }, 2000);
}
/* ── стройплощадки ── */
const builtView = (b) => ({ plot: b.plot, code: b.code, o: b.o, name: b.name, until: b.until });
const goneCells = (code) => [...(activeStrips(trackKey(code)) || new Map()).keys()];
/** Снести стройку: всем — space-unbuilt (владелец вернёт себе детали), офлайн-владельцу — в refunds. */
function unbuild(b, send, why) {
  built.delete(b.plot);
  const gone = goneCells(b.code);
  strips.delete(trackKey(b.code));
  const online = [...inSpace.values()].some((p) => p.bid === b.bid);
  if (!online) { const l = refunds.get(b.bid) || []; l.push({ code: b.code, gone }); refunds.set(b.bid, l.slice(-5)); }
  all({ t: 'space-unbuilt', plot: b.plot, code: b.code, o: b.o, gone, why }, send);
  save();
  world = null;
}
let lastSend = null;
function expire() {
  const now = Date.now();
  for (const b of [...built.values()]) if (now > b.until) unbuild(b, lastSend || (() => {}), 'expired');
}
setInterval(expire, 60 * 1000).unref?.();
/** Коды каталога, которые сейчас висят в космосе (тот же расчёт, что у клиента в world.js). */
function catalogCodes() {
  const out = [], seen = new Set();
  for (const c of catalogOf()) if (!seen.has(c) && decode(c)) { seen.add(c); out.push(c); }
  if (!out.length) for (const d of EXAMPLES) out.push(encode(d));
  return out;
}
/* станции для ботов: каталог на своих участках + стройки; пересчёт при изменениях и раз в минуту */
let world = null, worldAt = 0;
function spaceWorld() {
  if (world && Date.now() - worldAt < 60000) return world;
  const stations = placeStations(catalogCodes(), [], designOf, CATALOG_PLOTS);
  for (const b of built.values()) if (!stations.has(b.code)) stations.set(b.code, stationOf(b.code, designOf(b.code), b.plot));
  const gates = new Map([...stations].filter(([, st]) => st.gate).map(([id, st]) => [id, st.gate]));
  world = { stations, gates }; worldAt = Date.now();
  return world;
}
const bots = new SpaceBots(spaceWorld, (msg) => { if (lastSend) all(msg, lastSend); });
const botSync = () => bots.sync(inSpace.size, SPACE_MAX);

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
  lastSend = send; botSync();
}

/** true — сообщение про космос (обработано). */
export function spaceMsg(me, m, send, log = () => {}) {
  lastSend = send;
  switch (m.t) {
    case 'space-in': {
      if (!inSpace.has(me.id) && inSpace.size >= SPACE_MAX) {
        send(me.ws, { t: 'space-full', max: SPACE_MAX, msg: `В космосе уже ${SPACE_MAX} пилота — загляни чуть позже` });
        return true;
      }
      me.bid = typeof m.bid === 'string' && /^[\w-]{8,64}$/.test(m.bid) ? m.bid : `anon-${me.id}`;
      inSpace.set(me.id, me);
      botSync();                         // вошёл человек — один бот улетает (до ответа: бот не попадёт в peers)
      expire();
      const now = Date.now(), refund = refunds.get(me.bid) || [];
      refunds.delete(me.bid);
      send(me.ws, {
        t: 'space-ok', me: me.id, max: SPACE_MAX, mine: ownerTag(me.bid),
        peers: [...[...inSpace.values()].filter((p) => p.id !== me.id).map(view), ...bots.views()],
        built: [...built.values()].map(builtView), refund,
        blocks: [...blocks].map(([k, b]) => [k, b.t, b.o]),
        loot: [...loot].filter(([, at]) => now - at < LOOT_REGROW).map(([k]) => k),
        // снятые блоки станций: [trackKey, [[клетка, сколько мс назад], …]] — клиент сам досчитает, когда отрастут
        strips: [...strips.keys()].map((c) => [c, activeStrips(c, now)]).filter(([, m]) => m).map(([c, m]) => [c, [...m].map(([k, at]) => [k, now - at])]),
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
    case 'space-strip': {        // снять блок трассы-станции (п. 7.4): гонка не меняется, дырка отрастёт через 6 ч
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const code = typeof m.code === 'string' && m.code.length < 6000 && /^r[12][\w-]+$/.test(m.code) ? m.code : '';
      const c = stripCell(m.k), d = code && c && designOf(code);
      if (!d) return true;
      const t = d.blocks.get(keyOf(c[0], c[1], c[2])), b = BLOCKS[t];
      if (!b || !STRIP_GIVES[b.id]) { send(me.ws, { t: 'space-no', k: 'strip', why: b ? 'Старт и финиш не снимаются' : 'Тут нет блока' }); return true; }
      const now = Date.now(), k = c.join(','), tk = trackKey(code), list = activeStrips(tk, now) || new Map();
      if (list.has(k)) { send(me.ws, { t: 'space-no', k: 'strip', why: 'Этот блок уже сняли' }); return true; }
      if (list.size + 1 > Math.floor(d.blocks.size * STRIP_SHARE)) { send(me.ws, { t: 'space-no', k: 'strip', why: 'Это несущий блок: станцию уже сильно разобрали' }); return true; }
      const day = new Date().toISOString().slice(0, 10), sd = stripDay.get(me.bid);
      const n = sd && sd.day === day ? sd.n : 0;
      if (n >= STRIP_DAY) { send(me.ws, { t: 'space-no', k: 'strip', why: `На сегодня хватит: ${STRIP_DAY} блоков трасс` }); return true; }
      stripDay.set(me.bid, { day, n: n + 1 });
      list.set(k, now); strips.set(tk, list);
      all({ t: 'space-stripped', key: tk, k, ty: t, by: me.id, byTag: ownerTag(me.bid), byName: `${me.emoji} ${me.name}` }, send);
      save();
      return true;
    }
    case 'space-repair': {       // починить станцию: все дырки сразу (материалы списал клиент — половина цены)
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const tk = typeof m.code === 'string' && m.code.length < 6000 ? trackKey(m.code) : '';
      if (!tk || !strips.has(tk)) return true;
      strips.delete(tk);
      all({ t: 'space-repaired', key: tk, byTag: ownerTag(me.bid), byName: `${me.emoji} ${me.name}` }, send);
      save();
      return true;
    }
    case 'space-found': {        // построить трассу из редактора на стройплощадке (детали списал клиент)
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const no = (why) => { send(me.ws, { t: 'space-no', k: 'found', why, plot: m.plot }); return true; };
      const code = typeof m.code === 'string' && m.code.length < 6000 && /^r[12][\w-]+$/.test(m.code) ? m.code : '';
      const d = code && designOf(code);
      if (!d || !BUILD_PLOTS.includes(m.plot)) return no('Сюда трассу не поставить');
      if (!analyze(d).ok) return no('Трасса не готова: нужны старт, финиш и дорога между ними');
      if (built.has(m.plot) && built.get(m.plot).bid !== me.bid) return no('Площадку только что заняли');
      if ([...built.values()].some((b) => b.code === code && b.bid !== me.bid) || spaceWorld().stations.has(code) && ![...built.values()].some((b) => b.code === code)) return no('Эта трасса уже висит в космосе');
      for (const b of [...built.values()]) if (b.bid === me.bid) unbuild(b, send, 'moved');   // у игрока одна стройка
      const b = { plot: m.plot, code, bid: me.bid, o: ownerTag(me.bid), name: `${me.emoji} ${me.name}`, until: Date.now() + BUILD_DAYS };
      built.set(m.plot, b);
      world = null;
      all({ t: 'space-built', ...builtView(b) }, send);
      log(`space: ${me.name}#${me.id} построил трассу на участке ${m.plot}`);
      save();
      return true;
    }
    case 'space-unbuild': {      // снести свою стройку
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const b = built.get(m.plot);
      if (b && b.bid === me.bid) unbuild(b, send, 'own');
      return true;
    }
    case 'space-raced': {        // чужая гонка по стройке продлевает её срок на сутки
      if (!inSpace.has(me.id) || !rate(me)) return true;
      const b = [...built.values()].find((x) => x.code === m.code);
      if (b && b.bid !== me.bid) {
        b.until = Math.min(Date.now() + BUILD_DAYS, b.until + BUILD_EXTEND);
        all({ t: 'space-built', ...builtView(b) }, send);
        save();
      }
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
