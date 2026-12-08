#!/usr/bin/env node
/**
 * Множители командной игры (src/balance.js). Чем больше игроков, тем крепче тени и тем меньше
 * ракушек каждому — проверяем, что эта договорённость в числах держится, а число игроков не убегает за 1–4.
 *   node tools/balance-test.mjs
 */
import { TEAM, teamMult } from '../src/balance.js';

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? '  ok ' : 'FAIL '} ${what}`); if (!ok) fails++; };
const KEYS = ['n', 'hp', 'count', 'shells', 'bounty', 'bonus'];

console.log('форма таблицы');
{
  for (const n of [1, 2, 3, 4]) {
    check(TEAM[n] && TEAM[n].n === n, `есть запись для ${n} игроков`);
    check(KEYS.every((k) => typeof TEAM[n][k] === 'number'), `у ${n} игроков все поля — числа`);
  }
  check(KEYS.every((k) => TEAM[1][k] === 1), 'один игрок — всё без множителей (1)');
}

console.log('число игроков не убегает за 1–4');
{
  check(teamMult(0) === TEAM[1], '0 → как один игрок');
  check(teamMult(-5) === TEAM[1], 'минус → как один игрок');
  check(teamMult(5) === TEAM[4], '5 → как четверо');
  check(teamMult(99) === TEAM[4], 'много → как четверо');
  check(teamMult(2.9) === TEAM[2], 'дробное отсекается вниз (2.9 → 2)');
  check(teamMult('3') === TEAM[3], 'строка-число понимается (3)');
  check(teamMult(NaN) === TEAM[1], 'NaN → как один игрок');
  check(teamMult(undefined) === TEAM[1], 'без аргумента → как один игрок');
}

console.log('чем больше игроков, тем...');
{
  const seq = (k) => [1, 2, 3, 4].map((n) => teamMult(n)[k]);
  const up = (a) => a.every((v, i) => i === 0 || v > a[i - 1]);
  const down = (a) => a.every((v, i) => i === 0 || v < a[i - 1]);
  check(up(seq('hp')), `...крепче каждая тень (hp: ${seq('hp').join(' < ')})`);
  check(up(seq('count')), `...больше теней в волне (count: ${seq('count').join(' < ')})`);
  check(down(seq('shells')), `...меньше стартовых ракушек каждому (shells: ${seq('shells').join(' > ')})`);
  check(down(seq('bounty')), `...меньше награды за тень каждому (bounty: ${seq('bounty').join(' > ')})`);
  check(down(seq('bonus')), `...меньше бонуса за волну каждому (bonus: ${seq('bonus').join(' > ')})`);
  for (const n of [2, 3, 4]) {
    const m = teamMult(n);
    check(m.hp > 1 && m.count > 1 && m.shells < 1 && m.bounty < 1 && m.bonus < 1,
      `${n} игрока: тени злее (hp,count>1), доля каждого меньше (shells,bounty,bonus<1)`);
  }
}

console.log(`\nошибок: ${fails}`);
process.exit(fails ? 1 : 0);
