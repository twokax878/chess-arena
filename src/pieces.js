// Оригинальный набор фигур (SVG, viewBox 0 0 100 100).
// Каждая фигура рисуется дважды: светлая (слоновая кость) и тёмная (эбонит).

const BASE = `<path d="M22 80h56a4 4 0 0 1 4 4v6a2 2 0 0 1-2 2H20a2 2 0 0 1-2-2v-6a4 4 0 0 1 4-4z"/>
<path d="M27 74h46l3 6H24z"/>`;

const COLLAR = (y, w) =>
  `<path d="M${50 - w} ${y}h${w * 2}a3 3 0 0 1 0 6h-${w * 2}a3 3 0 0 1 0-6z"/>`;

const SHAPES = {
  p: `${BASE}
    <path d="M42 50h16c0 10 5 18 12 24H30c7-6 12-14 12-24z"/>
    ${COLLAR(44, 13)}
    <circle cx="50" cy="31" r="13"/>`,
  r: `${BASE}
    <path d="M33 44h34l4 30H29z"/>
    <path d="M28 36h44v8H28z"/>
    <path d="M28 16h9v7h6v-7h14v7h6v-7h9v20H28z"/>`,
  n: `${BASE}
    <path d="M30 74C30 62 36 56 43 48c-4 1-8 2-12 2l-4 2c-4 0-7-3-6-7l9-15c5-8 13-12 21-11l3-9 5 8c9 5 15 15 16 28 1 10 0 20-3 28z"/>
    <circle class="d" cx="40" cy="31" r="2.6"/>
    <circle class="d" cx="25" cy="44" r="1.6"/>
    <path class="m" d="M62 22c6 8 9 18 9 30 0 8-1 15-3 22" fill="none"/>`,
  b: `${BASE}
    <path d="M42 56h16c0 8 4 13 9 18H33c5-5 9-10 9-18z"/>
    ${COLLAR(50, 15)}
    <path d="M50 18c11 8 18 18 18 26 0 5-6 6-18 6s-18-1-18-6c0-8 7-18 18-26z"/>
    <circle cx="50" cy="13" r="4.5"/>
    <path class="m" d="M55 29l-9 11" fill="none"/>`,
  q: `${BASE}
    <path d="M39 52h22c0 9 5 16 11 22H28c6-6 11-13 11-22z"/>
    ${COLLAR(46, 17)}
    <path d="M31 46l-7-24 10 12 3-18 8 16 5-20 5 20 8-16 3 18 10-12-7 24z"/>
    <circle cx="24" cy="21" r="4"/><circle cx="37" cy="15" r="4"/>
    <circle cx="50" cy="11" r="4.5"/><circle cx="63" cy="15" r="4"/>
    <circle cx="76" cy="21" r="4"/>`,
  k: `${BASE}
    <path d="M39 52h22c0 9 5 16 11 22H28c6-6 11-13 11-22z"/>
    ${COLLAR(46, 17)}
    <path d="M33 46c-7-8-8-16-1-20 6-3 12 0 18 6 6-6 12-9 18-6 7 4 6 12-1 20z"/>
    <path d="M47 6h6v6h6v6h-6v8h-6v-8h-6v-6h6z"/>`,
};

const PALETTE = {
  w: { a: '#fffaf0', b: '#e4cfa8', stroke: '#3a2a1c', detail: '#3a2a1c', mane: '#a68a62' },
  b: { a: '#5a5560', b: '#1e1b22', stroke: '#0c0a0e', detail: '#e9dcc4', mane: '#8a8290' },
};

function pieceSvg(color, type) {
  const c = PALETTE[color];
  const id = `g${color}${type}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="${c.a}"/><stop offset="1" stop-color="${c.b}"/></linearGradient></defs>
<style>path,circle{fill:url(#${id});stroke:${c.stroke};stroke-width:2.6;stroke-linejoin:round;stroke-linecap:round}
.d{fill:${c.detail};stroke:none}.m{fill:none;stroke:${c.mane};stroke-width:3}</style>
<g>${SHAPES[type]}</g></svg>`;
}

const cache = {};
export function pieceUrl(color, type) {
  const key = color + type;
  if (!cache[key]) {
    cache[key] = `url('data:image/svg+xml;charset=utf-8,${encodeURIComponent(pieceSvg(color, type)).replace(/'/g, "%27")}')`;
  }
  return cache[key];
}

export const PIECE_NAMES = {
  p: 'пешку', n: 'коня', b: 'слона', r: 'ладью', q: 'ферзя', k: 'короля',
};
export const PIECE_LETTERS = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' };
export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
