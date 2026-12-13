/**
 * Облик героя из фигур — без three.js, чтобы его можно было проверять и на сервере, и в net.js.
 * 8 знаков base36: тело, глаза, уши, хвост, шапка, ноги, цвет, цвет живота (индексы в списках ниже).
 */
export const LOOK_PARTS = [
  ['body', 'Тело', [['round', 'Круглое'], ['tall', 'Высокое'], ['box', 'Кубик'], ['pear', 'Грушей']]],
  ['eyes', 'Глаза', [['big', 'Большие'], ['dots', 'Точки'], ['visor', 'Визор'], ['sleepy', 'Сонные'], ['one', 'Один глаз']]],
  ['ears', 'Уши', [['none', 'Нет'], ['cat', 'Кошачьи'], ['bunny', 'Заячьи'], ['bear', 'Мишкины'], ['antenna', 'Антенна'], ['horns', 'Рожки']]],
  ['tail', 'Хвост', [['none', 'Нет'], ['cat', 'Кошачий'], ['dino', 'Как у дино'], ['fluffy', 'Пушистый']]],
  ['hat', 'Шапка', [['none', 'Нет'], ['cap', 'Кепка'], ['crown', 'Корона'], ['top', 'Цилиндр'], ['bow', 'Бантик'], ['flower', 'Цветок']]],
  ['feet', 'Ноги', [['legs', 'Ножки'], ['stubby', 'Лапки'], ['hover', 'Летает']]],
];
export const LOOK_COLORS = ['#ffd447', '#ff6f91', '#8fd0ff', '#9be37a', '#c7b0ff', '#ffa45c', '#f4f1ea', '#8b8fa8',
                            '#3a4466', '#e05a4f', '#4fc4a8', '#b07a4f'];
export const BELLY_COLORS = ['', ...LOOK_COLORS];      // '' — живот того же цвета
export const LOOK_RE = /^[0-9a-c]{8}$/;
const B36 = '0123456789abc';

/** Облик → { body: 'round', …, color: '#…', belly: '#…' | '' }; неправильный код → безопасный по умолчанию. */
export function parseLook(code) {
  const s = LOOK_RE.test(code || '') ? code : '00000000';
  const o = {};
  LOOK_PARTS.forEach(([k, , opts], i) => { o[k] = opts[Math.min(opts.length - 1, B36.indexOf(s[i]))][0]; });
  o.color = LOOK_COLORS[Math.min(LOOK_COLORS.length - 1, B36.indexOf(s[6]))];
  o.belly = BELLY_COLORS[Math.min(BELLY_COLORS.length - 1, B36.indexOf(s[7]))];
  return o;
}
export function lookCode(o) {
  return LOOK_PARTS.map(([k, , opts]) => B36[Math.max(0, opts.findIndex(([v]) => v === o[k]))]).join('')
    + B36[Math.max(0, LOOK_COLORS.indexOf(o.color))] + B36[Math.max(0, BELLY_COLORS.indexOf(o.belly))];
}
export function randomLook() {
  const r = (n) => B36[Math.floor(Math.random() * n)];
  return LOOK_PARTS.map(([, , opts]) => r(opts.length)).join('') + r(LOOK_COLORS.length) + r(BELLY_COLORS.length);
}

/** Готовые герои из фигур. */
export const TOY_PRESETS = {
  robo: lookCode({ body: 'box', eyes: 'visor', ears: 'antenna', tail: 'none', hat: 'none', feet: 'legs', color: '#8b8fa8', belly: '#8fd0ff' }),
  kitty: lookCode({ body: 'round', eyes: 'big', ears: 'cat', tail: 'cat', hat: 'bow', feet: 'stubby', color: '#ffa45c', belly: '#f4f1ea' }),
  dino: lookCode({ body: 'pear', eyes: 'dots', ears: 'horns', tail: 'dino', hat: 'none', feet: 'legs', color: '#9be37a', belly: '#ffd447' }),
  penguin: lookCode({ body: 'pear', eyes: 'big', ears: 'none', tail: 'none', hat: 'cap', feet: 'stubby', color: '#3a4466', belly: '#f4f1ea' }),
  bunny: lookCode({ body: 'round', eyes: 'big', ears: 'bunny', tail: 'fluffy', hat: 'flower', feet: 'stubby', color: '#c7b0ff', belly: '#f4f1ea' }),
};

