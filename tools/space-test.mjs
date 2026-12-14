#!/usr/bin/env node
/** Общий космос и стройка без браузера: места до 4, блоки, «утащить», трофеи, хранение.  node tools/space-test.mjs */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { spaceMsg, spaceLeave, spaceInit, SPACE_MAX } = await import('../server/space.js');
const { CELL, LOOT_PER_TRACK, LOOT_RING, lootOf, lootKey, cellOk, ownerTag } = await import('../src/build.js');
const { GATE_R } = await import('../src/world-sim.js');
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? '✔' : '✘'} ${what}`); if (!ok) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-'));
spaceInit(dir);
const inbox = new Map();
const send = (ws, m) => { if (ws) inbox.get(ws).push(typeof m === 'string' ? JSON.parse(m) : m); };
const mk = (id) => { const ws = { id }; inbox.set(ws, []); return { id, name: `P${id}`, emoji: '🦊', color: '#fff', ship: 'wedge', kit: '', ws }; };
const last = (p, t) => inbox.get(p.ws).filter((m) => m.t === t).pop();
const ps = [1, 2, 3, 4, 5].map(mk);
ps.forEach((p, i) => spaceMsg(p, { t: 'space-in', bid: `builder-${i}-xxxx` }, send));
check(ps.slice(0, SPACE_MAX).every((p) => last(p, 'space-ok')) && last(ps[4], 'space-full'), `${SPACE_MAX} входят, пятый — «зайди позже»`);
const [a, b] = ps;
spaceMsg(a, { t: 'space-put', c: [1, 2, 3], ty: 0 }, send);
check(last(b, 'space-block')?.k === '1,2,3' && last(b, 'space-block').o === ownerTag('builder-0-xxxx'), 'блок A виден B, с меткой владельца');
spaceMsg(b, { t: 'space-put', c: [1, 2, 3], ty: 1 }, send);
check(last(b, 'space-no')?.k === 'put', 'в занятую клетку не ставится — отказ (клиент вернёт материалы)');
spaceMsg(a, { t: 'space-put', c: [99999, 0, 0], ty: 0 }, send);
check(last(a, 'space-no')?.why === 'Сюда нельзя', 'за краем мира не ставится');
spaceMsg(b, { t: 'space-take', k: '1,2,3' }, send);
const u = last(a, 'space-unblock');
check(u && u.byTag === ownerTag('builder-1-xxxx') && u.o === ownerTag('builder-0-xxxx'), 'B утащил блок A — A узнал, кто');
spaceMsg(a, { t: 'space-take', k: '1,2,3' }, send);
check(last(a, 'space-no')?.k === 'take', 'второй раз тот же блок не утащить');
spaceMsg(a, { t: 'space-loot', code: 'r1BBAAhh', i: 3 }, send);
check(last(b, 'space-looted')?.key === lootKey('r1BBAAhh', 3), 'трофей трассы утащен — видно всем');
spaceMsg(b, { t: 'space-loot', code: 'r1BBAAhh', i: 3 }, send);
check(last(b, 'space-no')?.k === 'loot', 'утащенный трофей второй раз не взять (отрастёт через сутки)');
// быстрее 6 в секунду — отказ
let no = 0;
for (let i = 0; i < 12; i++) { spaceMsg(a, { t: 'space-put', c: [10 + i, 0, 0], ty: 0 }, send); }
no = inbox.get(a.ws).filter((m) => m.t === 'space-no' && m.why === 'Не так быстро').length;
check(no >= 5, `стройка не быстрее 6 блоков в секунду (отказов ${no})`);
spaceLeave(a, send);
check(last(b, 'space-gone')?.id === a.id, 'ушёл — остальные видят');
spaceMsg(ps[4], { t: 'space-in', bid: 'late-builder-1' }, send);
check(last(ps[4], 'space-ok'), 'место освободилось — пятый вошёл');
await new Promise((r) => setTimeout(r, 2600));
const saved = JSON.parse(fs.readFileSync(path.join(dir, 'space.json'), 'utf8'));
check(saved.blocks.length >= 1 && saved.loot.length === 1 && !JSON.stringify(saved).includes('r1BBAAhh'), 'блоки и трофеи сохранены, коды трасс не хранятся целиком');
check(last(ps[4], 'space-ok').blocks.length === saved.blocks.length, 'вошедший получает все блоки');
// трофеи — снаружи воронки, не в горловине
const r = Math.min(...Array.from({ length: LOOT_PER_TRACK }, (_, i) => Math.hypot(lootOf('r2abc', i).x, lootOf('r2abc', i).y)));
check(r > GATE_R + 20, `трофеи кольцом вне горловины (${r.toFixed(0)} > ${GATE_R})`);
check(cellOk([0, 0, 0]) && !cellOk([1e6, 0, 0]) && CELL === 24, 'сетка 24, края мира проверяются');
// разбор станций (п. 7.4): блоки трасс снимаются, старт/финиш нет, не больше 40 %, ключ трассы вместо кода
{
  const { EXAMPLES, decode, encode, BLOCKS } = await import('../src/race-design.js');
  const { STRIP_SHARE, STRIP_GIVES, trackKey, repairCost } = await import('../src/build.js');
  const code = encode(EXAMPLES[0]), d = decode(code), list = [...d.blocks];
  const p = ps[2], q = ps[3];
  inbox.get(p.ws).length = 0; inbox.get(q.ws).length = 0;
  const W = 64, ck = (k) => [k % W, Math.floor(k / W / W), Math.floor(k / W) % W].join(',');
  const keyStr = ([k]) => { const c = ck(k); return c; };
  const start = list.find(([, t]) => !STRIP_GIVES[BLOCKS[t].id]);
  const plain = list.filter(([, t]) => STRIP_GIVES[BLOCKS[t].id]);
  check(!!start && plain.length > 10 && keyStr(plain[0]), `в примере есть старт и ${plain.length} снимаемых блоков`);
  spaceMsg(p, { t: 'space-strip', code, k: keyStr(start) }, send);
  check(last(p, 'space-no')?.k === 'strip', 'старт/финиш не снимаются');
  p.buildBucket = 6;
  spaceMsg(p, { t: 'space-strip', code, k: keyStr(plain[0]) }, send);
  const st = last(q, 'space-stripped');
  check(st && st.key === trackKey(code) && st.k === keyStr(plain[0]) && !JSON.stringify(st).includes(code), 'снятый блок виден всем — по ключу трассы, без кода');
  p.buildBucket = 6;
  spaceMsg(p, { t: 'space-strip', code, k: keyStr(plain[0]) }, send);
  check(last(p, 'space-no')?.why === 'Этот блок уже сняли', 'один блок дважды не снять');
  const cap = Math.floor(d.blocks.size * STRIP_SHARE);
  let got = 1;
  for (const b of plain.slice(1)) { p.buildBucket = 6; q.buildBucket = 6; const who = got % 2 ? q : p; const n0 = inbox.get(p.ws).filter((m) => m.t === 'space-stripped').length; spaceMsg(who, { t: 'space-strip', code, k: keyStr(b) }, send); if (inbox.get(p.ws).filter((m) => m.t === 'space-stripped').length > n0) got++; }
  check(got === Math.min(cap, plain.length), `снять можно не больше 40 %: ${got} из ${d.blocks.size} (предел ${cap})`);
  check(repairCost([{ iron: 1 }, { iron: 2 }, { crystal: 1 }]).iron === 2 && repairCost([{ crystal: 1 }]).crystal === 1, 'починка — половина цены, вверх');
  spaceMsg(p, { t: 'space-in', bid: 'builder-9-xxxx' }, send);
  const ok = last(p, 'space-ok');
  check(ok.strips.length === 1 && ok.strips[0][0] === trackKey(code) && ok.strips[0][1].length === got, 'вошедший получает дырки станций');
  p.buildBucket = 6;
  spaceMsg(p, { t: 'space-repair', code }, send);
  check(last(q, 'space-repaired')?.key === trackKey(code), 'починка видна всем');
  await new Promise((r) => setTimeout(r, 2600));
  const sv = JSON.parse(fs.readFileSync(path.join(dir, 'space.json'), 'utf8'));
  check(Array.isArray(sv.strips) && sv.strips.length === 0 && !JSON.stringify(sv).includes(code), 'после починки дырок нет, код трассы не хранится');
}
// боты (п. 8.3): вместе с людьми всегда 4, пока есть хоть один человек
{
  for (const p of ps) spaceLeave(p, send);
  const h = [11, 12, 13, 14].map(mk);
  spaceMsg(h[0], { t: 'space-in', bid: 'human-0-xxxx' }, send);
  const bots0 = last(h[0], 'space-ok').peers.filter((x) => x.bot);
  check(bots0.length === 3 && bots0.every((b) => b.name.startsWith('🤖')), `один человек — 3 бота (${bots0.length})`);
  await new Promise((r) => setTimeout(r, 350));
  check(inbox.get(h[0].ws).some((m) => m.t === 'space-pos' && m.id < 0), 'боты летают: их позиции приходят');
  spaceMsg(h[1], { t: 'space-in', bid: 'human-1-xxxx' }, send);
  check(last(h[0], 'space-gone')?.id < 0 && last(h[1], 'space-ok').peers.filter((x) => x.bot).length === 2, 'вошёл второй — один бот улетел, ботов 2');
  spaceMsg(h[2], { t: 'space-in', bid: 'human-2-xxxx' }, send);
  spaceMsg(h[3], { t: 'space-in', bid: 'human-3-xxxx' }, send);
  check(last(h[3], 'space-ok') && last(h[3], 'space-ok').peers.filter((x) => x.bot).length === 0, 'четверо людей — ботов нет, четвёртый вошёл');
  spaceLeave(h[3], send); spaceLeave(h[2], send);
  const n2 = last(h[0], 'space-peer');
  check(n2 && n2.p.bot, 'вышел человек — прилетел бот');

  // стройплощадки (п. 8.2)
  const { EXAMPLES, encode } = await import('../src/race-design.js');
  const { BUILD_PLOTS } = await import('../src/world-sim.js');
  const mine = encode({ ...EXAMPLES[0], a: 7, b: 9 }), other = encode({ ...EXAMPLES[1], a: 3, b: 11 });
  const [A, B] = h;
  const r = () => { A.buildBucket = 6; B.buildBucket = 6; };
  r(); spaceMsg(A, { t: 'space-found', plot: 0, code: mine }, send);
  check(last(A, 'space-no')?.k === 'found', 'на участок каталога не строят');
  r(); spaceMsg(A, { t: 'space-found', plot: BUILD_PLOTS[0], code: encode(EXAMPLES[0]) }, send);
  check(last(A, 'space-no')?.why === 'Эта трасса уже висит в космосе', 'трассу, что уже висит из каталога, второй раз не поставить');
  r(); spaceMsg(A, { t: 'space-found', plot: BUILD_PLOTS[0], code: mine }, send);
  const bb = last(B, 'space-built');
  check(bb && bb.plot === BUILD_PLOTS[0] && bb.code === mine && bb.until > Date.now() + 6.9 * 864e5, 'построил — видят все, срок 7 дней');
  r(); spaceMsg(B, { t: 'space-found', plot: BUILD_PLOTS[0], code: other }, send);
  check(last(B, 'space-no')?.why === 'Площадку только что заняли', 'занятую площадку не занять');
  r(); spaceMsg(A, { t: 'space-found', plot: BUILD_PLOTS[1], code: mine }, send);
  check(last(B, 'space-unbuilt')?.plot === BUILD_PLOTS[0] && last(B, 'space-built')?.plot === BUILD_PLOTS[1], 'вторая стройка — первая сносится (у игрока одна)');
  const u0 = last(B, 'space-built').until;
  r(); spaceMsg(B, { t: 'space-raced', code: mine }, send);
  check(last(A, 'space-built').until >= u0, 'чужая гонка продлевает срок (не дальше 7 дней)');
  r(); spaceMsg(B, { t: 'space-unbuild', plot: BUILD_PLOTS[1] }, send);
  check(!inbox.get(A.ws).some((m) => m.t === 'space-unbuilt' && m.plot === BUILD_PLOTS[1]), 'чужую стройку не снести');
  r(); spaceMsg(A, { t: 'space-unbuild', plot: BUILD_PLOTS[1] }, send);
  check(last(B, 'space-unbuilt')?.why === 'own', 'свою — сносишь, все видят');
  r(); spaceMsg(A, { t: 'space-found', plot: BUILD_PLOTS[2], code: mine }, send);
  spaceLeave(A, send); spaceLeave(B, send);
  await new Promise((r2) => setTimeout(r2, 2600));
  const sv2 = JSON.parse(fs.readFileSync(path.join(dir, 'space.json'), 'utf8'));
  check(sv2.built.length === 1 && sv2.built[0].plot === BUILD_PLOTS[2], 'стройки сохраняются');
}
console.log(fails ? `\n${fails} проверок не прошло` : '\nвсё в порядке');
process.exit(fails ? 1 : 0);
