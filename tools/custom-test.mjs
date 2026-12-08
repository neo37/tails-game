#!/usr/bin/env node
/**
 * Код своего уровня (src/custom.js): base64url + RLE. Проверяем, что уровень, свёрнутый в строку
 * и развёрнутый обратно, остаётся собой, что строка безопасна для ссылки, а мусор отбрасывается.
 *   node tools/custom-test.mjs
 */
import { encode, decode, sampleDesign, EW, EH, DIFFS, THEMES } from '../src/custom.js';

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? '  ok ' : 'FAIL '} ${what}`); if (!ok) fails++; };
const N = EW * EH;

// поле из 195 клеток с длинными участками (проверяем RLE) и всеми допустимыми символами
const field = () => {
  const c = '.'.repeat(N).split('');
  for (let i = 0; i < EW; i++) c[6 * EW + i] = '#';     // прямая дорога во всю ширину — длинный прогон
  c[6 * EW] = 'S';
  c[6 * EW + EW - 1] = 'H';
  for (const i of [2, 5, 8, 11]) c[4 * EW + i] = 'o';
  return c.join('');
};

console.log('свёртка-развёртка (round-trip)');
{
  const d = { ...sampleDesign(), name: 'Мой уровень 123', cells: field(), target: 14, diff: 'hard', theme: 'castle',
    friends: ['castle', 'iva'], ghosts: 'many' };
  const back = decode(encode(d));
  check(!!back, 'код читается обратно');
  check(back.cells === d.cells, 'клетки до символа совпадают после RLE');
  check(back.cells.length === N, `длина поля сохранилась (${back.cells.length})`);
  check(back.name === d.name, 'имя сохранилось');
  check(back.target === 14, 'число хвостиков сохранилось');
  check(back.diff === 'hard' && back.theme === 'castle', 'сложность и тема сохранились');
  check(back.friends.join() === 'castle,iva', 'защитники сохранились');
  check(back.ghosts === 'many', 'привидения сохранились');
}

console.log('RLE правда сжимает и разжимает');
{
  // одно и то же, кроме клеток: сплошное поле жмётся, чередование «.#» не жмётся совсем
  const base = { ...sampleDesign(), name: 'x', friends: [] };
  const solid = '.'.repeat(N);
  const noRuns = '.#'.repeat(N).slice(0, N);           // прогонов длиннее 2 нет — RLE бессилен
  const packed = encode({ ...base, cells: solid });
  const raw = encode({ ...base, cells: noRuns });
  check(packed.length < raw.length, `сплошное поле короче несжимаемого (${packed.length} < ${raw.length})`);
  check(decode(packed).cells === solid, 'сплошное разжимается ровно в 195 точек');
  check(decode(raw).cells === noRuns, 'чередование переживает round-trip без потерь');
  // прогон ровно из двух одинаковых не сжимается, из трёх — сжимается; и то и другое должно пережить round-trip
  const mixed = ('##' + '.'.repeat(N - 2));
  check(decode(encode({ ...sampleDesign(), cells: mixed })).cells === mixed, 'короткий прогон (2) переживает round-trip');
}

console.log('код безопасен для ссылки');
{
  const code = encode({ ...sampleDesign(), cells: field() });
  check(/^[A-Za-z0-9_-]+$/.test(code), `только url-safe символы, без + / = (${code.slice(0, 16)}…)`);
}

console.log('значения по умолчанию и обрезка');
{
  const longName = 'Очень длинное название уровня которое не влезет';
  const back = decode(encode({ ...sampleDesign(), name: longName, diff: 'нет такой', theme: 'нет такой' }));
  check(back.name.length === 24, `имя обрезается до 24 (${back.name.length})`);
  check(DIFFS[back.diff] && back.diff === 'mid', 'неизвестная сложность → mid');
  check(THEMES[back.theme] && back.theme === 'quay', 'неизвестная тема → quay');
  check(decode(encode({ ...sampleDesign(), friends: ['castle', 'дракон'] })).friends.join() === 'castle',
    'незнакомый защитник отбрасывается');
}

console.log('мусор не ломает игру');
{
  check(decode('') === null, 'пустая строка → null');
  check(decode('не-base64-$$$') === null, 'не-base64 → null');
  check(decode('x'.repeat(5000)) === null, 'слишком длинный код → null');
  // корректный base64, но поле не того размера
  const shortField = Buffer.from(JSON.stringify({ v: 1, c: '.....' })).toString('base64');
  check(decode(shortField) === null, 'поле не 195 клеток → null');
  // корректный base64, но в клетках чужой символ
  const badChar = Buffer.from(JSON.stringify({ v: 1, c: 'Z' + '.'.repeat(N - 1) })).toString('base64');
  check(decode(badChar) === null, 'чужой символ в клетках → null');
}

console.log(`\nошибок: ${fails}`);
process.exit(fails ? 1 : 0);
