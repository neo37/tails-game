/**
 * Пиксельные текстуры блоков трассы (16×16, своя космическая палитра): редактор трасс и станции в открытом космосе.
 */
import { BLOCKS } from './race-design.js';

export function pixelCanvas(paint) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d');
  let a = 12345;
  const noise = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  const shade = (col, k) => { const n = parseInt(col.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const base = (col, edge) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15;
      px(x, y, border ? edge : shade(col, 0.88 + noise() * 0.24));
    }
  };
  paint({ g, px, base, shade, noise });
  return c;
}
export const PAINT = {
  path({ base, px }) { base('#2f6fb4', '#173a66'); for (let i = 3; i < 13; i += 3) { px(i, 7, '#7fe0ff'); px(i, 8, '#7fe0ff'); } },
  start({ base, g }) { base('#2fa85c', '#135c2f'); g.fillStyle = '#d8ffe0'; g.fillRect(6, 4, 2, 8); for (let i = 0; i < 4; i++) g.fillRect(8 + i, 5 + i, 1, 7 - i * 2 > 0 ? 7 - i * 2 : 1); },
  finish({ g, px }) { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? '#f4f4ff' : '#17182e'); g.strokeStyle = '#ffd447'; g.strokeRect(0.5, 0.5, 15, 15); },
  gate({ base, g }) { base('#b83254', '#6e1630'); g.strokeStyle = '#8dffb0'; g.lineWidth = 2; g.strokeRect(4, 4, 8, 8); },
  half({ base, g }) { base('#c96a22', '#713606'); g.fillStyle = '#ffd9a8'; for (let y = 3; y < 15; y += 4) g.fillRect(0, y, 16, 1); g.fillRect(5, 3, 1, 4); g.fillRect(11, 7, 1, 4); },
  bar({ base, g }) { base('#3b3d58', '#1e1f33'); g.fillStyle = '#ffc23c'; g.fillRect(1, 6, 14, 4); g.fillStyle = '#b86a00'; g.fillRect(7, 5, 2, 6); },
  rocks({ base, px, noise }) { base('#7a6e62', '#453d35'); for (let i = 0; i < 26; i++) px(1 + Math.floor(noise() * 14), 1 + Math.floor(noise() * 14), noise() < 0.5 ? '#a89a8c' : '#544a40'); },
  boost({ base, g }) { base('#7a5a00', '#4a3600'); g.fillStyle = '#ffe14a'; for (const [x, y, w] of [[8, 2, 3], [7, 4, 3], [6, 6, 4], [5, 8, 6], [7, 10, 2], [6, 12, 2]]) g.fillRect(x, y, w, 2); },
  fan({ base, g }) { base('#0f5f78', '#06303e'); g.fillStyle = '#9ff6ff'; g.fillRect(7, 2, 2, 12); g.fillRect(2, 7, 12, 2); g.fillStyle = '#ffffff'; g.fillRect(6, 6, 4, 4); g.fillStyle = '#5ff0ff'; for (const [x, y] of [[11, 3], [12, 4], [13, 5]]) g.fillRect(x, y, 2, 1); },
  fanb({ base, g }) { base('#7a2a12', '#45140a'); g.fillStyle = '#ffc2a8'; g.fillRect(7, 2, 2, 12); g.fillRect(2, 7, 12, 2); g.fillStyle = '#ffffff'; g.fillRect(6, 6, 4, 4); g.fillStyle = '#ff6a3c'; for (const [x, y] of [[1, 3], [2, 4], [3, 5]]) g.fillRect(x, y, 2, 1); },
  fork({ base, g }) { base('#6a3dc4', '#371c78'); g.fillStyle = '#eadcff'; g.fillRect(3, 7, 5, 2); g.fillRect(7, 3, 2, 10); g.fillRect(7, 3, 6, 2); g.fillRect(7, 11, 6, 2); },
};
export const CANVAS = BLOCKS.map((b) => pixelCanvas(PAINT[b.id]));
