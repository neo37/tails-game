/**
 * Мелкие помощники для работы с DOM и адресной строкой — одни и те же в каждом экране игры.
 * Раньше жили отдельной копией в race.js, editor.js, race-editor.js, kid-td.js и ship-editor.js;
 * теперь копия одна, а поведение прежнее.
 */

/** Элемент по id — короче, чем document.getElementById каждый раз. */
export const $ = (id) => document.getElementById(id);

/** Разобранная строка запроса текущей страницы (?room=…&debug и прочее). Только для чтения. */
export const qs = new URLSearchParams(location.search);

/** Остановить загрузку с сообщением и ссылкой домой: экран «грузимся» превращается в тупик. */
export function failPage(text) {
  $('load-text').textContent = text;
  $('loading').insertAdjacentHTML('beforeend', '<a class="huge ghost" href="index.html" style="margin-top:12px">🏠 Домой</a>');
  throw new Error(text);
}

/** Всплывашка внизу экрана: показать text на ms миллисекунд, перебивая предыдущую. */
export function toast(text, ms = 2200) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), ms);
}
