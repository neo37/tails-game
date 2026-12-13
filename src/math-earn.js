/**
 * «Заработать примерами»: сложение и вычитание однозначных чисел, в примере 3 или 4 числа.
 * Промежуточный итог никогда не уходит в минус. Верный ответ — +1 ⭐ (src/points.js, не больше MATH_DAY в день),
 * неверный — показываем правильный и идём дальше. Окно поверх страницы: openMath(onChange) из профиля и мастерской.
 */
import { points, MATH_DAY, MATH_PTS } from './points.js';

/** Пример: { text: '7 + 3 − 5 + 2', ans: 7 }. rnd — генератор [0, 1) (для проверки без случайностей). */
export function makeExample(rnd = Math.random) {
  const n = rnd() < 0.5 ? 3 : 4, d = () => 1 + Math.floor(rnd() * 9);
  let total = d();
  const parts = [String(total)];
  for (let i = 1; i < n; i++) {
    const minus = total > 0 && rnd() < 0.5;
    const v = minus ? 1 + Math.floor(rnd() * Math.min(9, total)) : d();
    total += minus ? -v : v;
    parts.push(minus ? '−' : '+', String(v));
  }
  return { text: parts.join(' '), ans: total };
}

const CSS = `
.mx-back{position:fixed;inset:0;z-index:50;background:#020c18cc;display:grid;place-items:center;padding:12px;font-family:var(--font,system-ui,sans-serif)}
.mx{width:min(440px,100%);max-height:100%;overflow:auto;background:linear-gradient(180deg,#123a5c,#0b2440);border:2px solid #ffffff30;border-radius:22px;padding:14px 16px 16px;color:#fff;box-shadow:0 12px 40px #000a}
.mx-top{display:flex;align-items:center;gap:8px}.mx-top b{flex:1;font-size:18px}
.mx-x{width:40px;height:40px;border-radius:50%;border:2px solid #ffffff40;background:#ffffff14;color:#fff;font-size:18px;cursor:pointer}
.mx-info{font-size:13px;opacity:.8;margin:4px 0 8px}
.mx-q{font:800 clamp(30px,9vw,44px)/1.2 var(--font,system-ui);text-align:center;margin:10px 0 4px;letter-spacing:1px}
.mx-a{min-height:58px;margin:0 auto 10px;width:140px;border-radius:14px;background:#06192b;border:3px solid #ffffff40;font:800 38px/52px var(--font,system-ui);text-align:center}
.mx-a.ok{border-color:#9be37a;color:#9be37a}.mx-a.bad{border-color:#ff8a6b;color:#ff8a6b}
.mx-msg{min-height:22px;text-align:center;font-weight:700;margin-bottom:8px}
.mx-keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.mx-keys button{height:56px;border-radius:14px;border:2px solid #ffffff30;background:#ffffff18;color:#fff;font:800 26px var(--font,system-ui);cursor:pointer;touch-action:manipulation}
.mx-keys button:active{transform:scale(.96)}
.mx-keys .go{background:linear-gradient(180deg,#9be37a,#4fb84a);color:#06192b}
.mx-keys .del{font-size:22px}
.mx-row{display:flex;justify-content:space-between;font-size:14px;margin-top:10px;opacity:.9}`;

export function openMath(onChange = () => {}) {
  if (!document.getElementById('mx-css')) { const st = document.createElement('style'); st.id = 'mx-css'; st.textContent = CSS; document.head.appendChild(st); }
  const back = document.createElement('div');
  back.className = 'mx-back';
  back.innerHTML = `<div class="mx" role="dialog" aria-label="Заработать примерами">
    <div class="mx-top"><b>🧮 Заработать примерами</b><button type="button" class="mx-x" aria-label="Закрыть">✕</button></div>
    <div class="mx-info">Реши пример — получи ⭐${MATH_PTS}. За день можно заработать до ⭐${MATH_DAY}.</div>
    <div class="mx-q"></div><div class="mx-a"></div><div class="mx-msg"></div>
    <div class="mx-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => `<button type="button" data-k="${k}">${k}</button>`).join('')}
      <button type="button" class="del" data-k="del" aria-label="Стереть">⌫</button><button type="button" data-k="0">0</button><button type="button" class="go" data-k="ok" aria-label="Проверить">✓</button></div>
    <div class="mx-row"><span class="mx-bal"></span><span class="mx-day"></span><span class="mx-streak"></span></div></div>`;
  document.body.appendChild(back);
  const $ = (c) => back.querySelector(c);
  let ex = makeExample(), typed = '', streak = 0, locked = false;
  const show = () => {
    $('.mx-q').textContent = `${ex.text} =`;
    $('.mx-a').textContent = typed || '?';
    $('.mx-bal').textContent = `⭐ ${points.balance()}`;
    $('.mx-day').textContent = `сегодня ⭐${points.mathToday()} из ${MATH_DAY}`;
    $('.mx-streak').textContent = streak >= 3 ? `🔥 ${streak} подряд` : '';
  };
  const next = () => { ex = makeExample(); typed = ''; locked = false; $('.mx-a').className = 'mx-a'; $('.mx-msg').textContent = ''; show(); };
  const check = () => {
    if (!typed || locked) return;
    locked = true;
    const ok = Number(typed) === ex.ans, a = $('.mx-a');
    if (ok) {
      streak++;
      const got = points.mathReward();
      a.className = 'mx-a ok';
      $('.mx-msg').textContent = got ? `✅ Верно! +⭐${got}` : '✅ Верно! На сегодня ⭐ закончились — приходи завтра';
      onChange();
      setTimeout(next, 700);
    } else {
      streak = 0;
      a.className = 'mx-a bad';
      $('.mx-msg').textContent = `Почти! ${ex.text} = ${ex.ans}`;
      setTimeout(next, 1800);
    }
    show();
  };
  const press = (k) => {
    if (locked) return;
    if (k === 'ok') check();
    else if (k === 'del') { typed = typed.slice(0, -1); show(); }
    else if (typed.length < 2) { typed = typed === '0' ? k : typed + k; show(); }
  };
  back.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-k]'); if (b) { e.preventDefault(); press(b.dataset.k); } });
  const key = (e) => {
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
    else if (e.key === 'Enter') press('ok');
    else if (e.key === 'Escape') close();
  };
  addEventListener('keydown', key);
  function close() { removeEventListener('keydown', key); back.remove(); onChange(); }
  $('.mx-x').onclick = close;
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  show();
  return { close, get example() { return ex; } };
}
