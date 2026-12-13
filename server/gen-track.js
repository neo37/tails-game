/**
 * ИИ-трасса: POST /api/gen-track { text } → { code, d, tries } | { error }.
 * Текст (его ребёнок печатает или диктует клавиатурой Android) уходит в OpenAI, модель отвечает шагами трассы
 * (тот же язык, что у примеров в src/race-design.js), сервер строит трассу и проверяет её. Если не вышло — ещё одна
 * попытка с текстом ошибки. Текст и ответ не хранятся и не пишутся в журнал. Ключ — OPENAI_API_KEY из /etc/tails-game.env.
 * ⭐ (30 за генерацию) списывает приложение после успеха: баллы живут на телефоне.
 */
import { fromScript, analyze, autoComplete, encode, EXAMPLES, W, H, MAX_BLOCKS } from '../src/race-design.js';

const MODEL = process.env.TAILS_LLM_MODEL || 'gpt-4o-mini';
const KEY = process.env.OPENAI_API_KEY || '';
const MAX_TEXT = 400, PER_IP_HOUR = 12, PER_DAY = 400, TRIES = 3;
const FROM = [4, 0, 4];

const SYSTEM = `You design race tracks for a kids' space racing game. The track is a tunnel made of cubic blocks on a grid.
GRID: x = east, z = north, y = up. Allowed: x 0..${W - 1}, z 0..${W - 1}, y 0..${H - 1}. The first block is at x=${FROM[0]} y=${FROM[1]} z=${FROM[2]}.
You answer with a SCRIPT: space-separated tokens, executed left to right by a cursor that starts on the first block.
 Moves (each step adds a road block): E<n> (+x), W<n> (-x), N<n> (+z), S<n> (-z), U<n> (+y), D<n> (-y). n = 1..63, e.g. "E8".
 Block types (change the block under the cursor, do not move): s start, f finish, g gate (ring with a hole), h wall (half closed),
  b spinning bar, r rocks, o boost (speeds up), w tail wind fan (speeds up), v head wind fan (slows down), x fork node.
 Marks for forks: "@name" remembers the cursor, ">name" jumps back to it (no blocks added).
 FIGURES (one token expands into many blocks, built from the cursor; USE THEM for long or shaped tracks):
  spiral:<side>:<laps>  square spiral going UP: sides E,N,W,S, each lap 2 levels higher and 1 cell narrower on each side.
                        Uses x..x+side, z..z+side, y..y+2*laps. side 6..60, laps 1..11. Blocks ≈ 4*side*laps - 4*laps*laps.
  snake:<rows>:<len>    rows of length len going E, then W, then E...; between rows it steps N3. Uses z..z+3*(rows-1).
                        With an odd number of rows it ends at the east end, with an even number at the west end (cursor x back near start).
  hills:<count>:<height> going E: E3, up by height, E3, down by height... ends going E. Uses x..x+6*count+3.
  line:<len>            straight E.
  Options after the numbers, separated by ":" — which blocks to place and how often (counted in blocks), e.g.
   "o4" boost every 4 blocks, "grbh20" gate/rocks/bar/wall in turn every 20 blocks, "w15" tail wind every 15, "v30" head wind.
   Example: "spiral:30:6:o4:gr25" = big spiral, boost every 4 blocks, gate or rocks every 25 blocks.
  After a figure you may write "f" right away, or continue with moves, but never step back onto the figure's cells.
RULES (the server rejects tracks that break them):
 1. Start with "s" (the first block) and end with "f" on the last block. Exactly one start and one finish.
 2. Never step onto a block that already exists, never leave the grid.
 3. Keep parallel parts of the track at least 2 cells apart (leave one empty cell between them), otherwise they merge.
 4. Put obstacles and boosts only in the middle of straight parts: never on a corner block and never right after a turn.
 5. Total blocks: at least 12, at most ${MAX_BLOCKS}. Length guide: "short"/"for a little kid" 40..100 blocks, normal 150..350,
    "long" 400..700, "very long" 700..1000. Use figures to reach these sizes; a hand-written track is usually too short.
 6. Climbing: use U/D steps; to stack loops vertically keep 2 levels between them (y and y+2).
 7. Forks: "x @a" at the split, build one branch to a second "x" node, ">a" and build another branch that reaches the same second node ("x @m" ... ">a" ... reach the node). Optional; skip forks if unsure.
 8. Difficulty d: "easy" (few obstacles, wide holes), "mid", "hard" (many obstacles). Pick what fits the wish.
Follow the player's wish (shape, length, how many obstacles/boosts, climbs, spirals, snakes...). The wish may be in Russian.
Reply ONLY with JSON: {"d":"easy|mid|hard","script":"s E6 ... f"}`;

const SHOTS = [
  ['Простая трасса с поворотами и парой ускорителей', 'easy', 's E5 g E5 o E4 N5 h N5 U2 W6 r W6 N6 g E12 o E2 f'],
  ['Лестница вверх, на каждом этаже своя преграда', 'mid', 's E10 g E2 N10 r N2 U3 W12 h W2 S6 o S2 U3 E14 b E2 N4 f'],
  ['Горки вверх-вниз', 'hard', 's E3 U4 E3 o D4 E3 U4 b E3 D4 r E3 U3 E3 g D3 E3 f'],
  ['Длинная спираль вверх с ускорителями и редкими преградами', 'mid', 's E3 spiral:34:8:o5:grbh30 f'],
  ['Змейка, а потом горки', 'mid', 's E2 snake:5:24:o6:gr18 E2 hills:3:3:o5 f'],
];

const hits = new Map();
let day = '', today = 0;
function allow(ip) {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (d !== day) { day = d; today = 0; hits.clear(); }
  for (const [k, v] of hits) if (v[v.length - 1] <= now - 3600000) hits.delete(k);   // IP храним не дольше часа (так написано в политике)
  const list = (hits.get(ip) || []).filter((t) => t > now - 3600000);
  if (list.length >= PER_IP_HOUR || today >= PER_DAY) return false;
  list.push(now); hits.set(ip, list); today++;
  return true;
}

async function ask(messages) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ model: MODEL, messages, temperature: 0.7, max_tokens: 1500, response_format: { type: 'json_object' } }),
    });
    if (!r.ok) throw new Error(`openai ${r.status}`);
    const j = await r.json();
    return JSON.parse(j.choices[0].message.content);
  } finally { clearTimeout(timer); }
}

/** Попробовать собрать трассу из ответа модели: { design } или { error } (текст ошибки — для следующей попытки). */
export function buildFromAnswer(ans, lenient = false) {
  const r = fromScript(ans && ans.script, { from: FROM, d: ans && ans.d, a: Math.floor(Math.random() * 16), b: Math.floor(Math.random() * 16), lenient });
  if (r.error) return r;
  let a = analyze(r.design);
  if (!a.ok) {                                   // забыла финиш или чуть не дотянула — пробуем «Достроить», как кнопка в редакторе
    const fix = autoComplete(r.design);
    if (fix) { for (const [k, t] of fix) r.design.blocks.set(k, t); a = analyze(r.design); }
  }
  if (!a.ok) return { error: a.errors[0] };
  return { design: r.design, length: a.length };
}

export async function generate(text) {
  const messages = [{ role: 'system', content: SYSTEM }];
  for (const [w, d, s] of SHOTS) messages.push({ role: 'user', content: w }, { role: 'assistant', content: JSON.stringify({ d, script: s }) });
  messages.push({ role: 'user', content: text });
  let last = 'no answer';
  for (let i = 1; i <= TRIES; i++) {
    let ans;
    try { ans = await ask(messages); } catch (e) { last = String(e.message || e); if (/openai 4\d\d/.test(last) && !/429/.test(last)) break; continue; }
    const r = buildFromAnswer(ans, i > 1);   // со второй попытки: что успело построиться до ошибки + «Достроить»
    if (r.design) return { code: encode(r.design), d: r.design.d, length: r.length, tries: i };
    last = r.error;
    if (process.env.GEN_DEBUG) console.error(`  попытка ${i}: ${JSON.stringify(ans).slice(0, 300)} → ${r.error}`);
    messages.push({ role: 'assistant', content: JSON.stringify(ans) }, { role: 'user', content: `The server rejected this track: ${r.error}. Fix it and reply with the full corrected JSON.` });
  }
  return { error: last };
}

/** Обработчик HTTP. json(res, code, body) и readBody(req, limit, cb) — из server/index.js. */
export function genTrackApi(req, res, url, { json, readBody }) {
  if (url !== '/api/gen-track') return false;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' });
    res.end();
    return true;
  }
  if (req.method !== 'POST') return false;
  readBody(req, 4000, async (body) => {
    let text = '';
    try { text = String(JSON.parse(body).text || '').trim().slice(0, MAX_TEXT); } catch { /* */ }
    if (text.length < 3) { json(res, 400, { error: 'Опиши трассу словами' }); return; }
    if (!KEY) { json(res, 503, { error: 'ИИ сейчас недоступен' }); return; }
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0];
    if (!allow(ip)) { json(res, 429, { error: 'Слишком много трасс подряд — попробуй через час' }); return; }
    try {
      const r = await generate(text);
      if (r.code) json(res, 200, r);
      else json(res, 422, { error: 'ИИ не смог построить такую трассу — попробуй описать иначе' });
    } catch { json(res, 500, { error: 'Не получилось, попробуй ещё раз' }); }
  });
  return true;
}
