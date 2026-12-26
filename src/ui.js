// Общая оболочка и компоненты интерфейса.
import { pieceUrl, PIECE_VALUES } from './pieces.js';
import { playerAvatarUrl } from './avatars.js';
import { net, OFFLINE } from './net.js';
import { store } from './storage.js';
import { soundOn, setSound } from './sound.js';
import { Engine } from './engine.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Короткие правила перед началом игры
const RULES = {
  chess: {
    title: 'Как играть в шахматы',
    items: [
      ['🎯', '<b>Цель</b> — поставить мат: королю объявлен шах, и спастись некуда.'],
      ['♟', '<b>Пешка</b> идёт вперёд на 1 клетку (первым ходом можно на 2), бьёт наискосок. Дошла до края — становится любой фигурой.'],
      ['♞', '<b>Конь</b> ходит буквой «Г» и перепрыгивает фигуры. <b>Слон</b> — по диагонали, <b>ладья</b> — по прямой, <b>ферзь</b> — как оба, <b>король</b> — на 1 клетку.'],
      ['🏰', '<b>Рокировка</b>: король шагает на 2 клетки к ладье, ладья перепрыгивает его. Нельзя, если король или ладья уже ходили или король под шахом.'],
      ['🤝', '<b>Ничья</b> — пат (ходить некуда, но шаха нет), троекратное повторение или слишком мало фигур.'],
      ['👆', '<b>Как ходить</b>: перетащите фигуру или нажмите на неё, а потом на подсвеченную клетку. Белые начинают.'],
    ],
  },
  nardy: {
    title: 'Как играть в длинные нарды',
    items: [
      ['🎲', '<b>Бросьте кости</b> и передвиньте шашки на выпавшие числа. Дубль (например 4-4) играется 4 раза.'],
      ['🔄', 'У каждого 15 шашек на «голове». Все идут по кругу против часовой стрелки в свой <b>дом</b> — последнюю четверть доски.'],
      ['🚫', 'Нельзя ставить шашку туда, где стоит соперник. <b>Бить шашки нельзя.</b>'],
      ['☝️', 'С головы — <b>одна шашка за ход</b>. Только первым броском 6-6, 4-4 или 3-3 можно снять две.'],
      ['🧱', 'Нельзя строить забор из <b>6 пунктов подряд</b>, если впереди него нет ни одной шашки соперника.'],
      ['🏁', 'Все 15 шашек в доме — <b>снимайте их</b>. Кто снял все первым, победил. Если соперник не снял ни одной — это «марс».'],
      ['👆', '<b>Как ходить</b>: «Бросить кости» → нажмите на шашку → на подсвеченный пункт → «Готово».'],
    ],
  },
};
export function rulesBox(kind, defaultOpen = true, scope = kind) {
  const r = RULES[kind];
  const saved = localStorage.getItem(`chess.rulesOpen.${scope}`);
  const open = saved == null ? defaultOpen : saved !== '0';
  return `<details class="rules-box" data-rules="${scope}" ${open ? 'open' : ''}><summary>📖 ${r.title}</summary>
    <ul>${r.items.map(([i, t]) => `<li><span class="ri">${i}</span><span>${t}</span></li>`).join('')}</ul></details>`;
}
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (d instanceof HTMLDetailsElement && d.dataset.rules) localStorage.setItem(`chess.rulesOpen.${d.dataset.rules}`, d.open ? '1' : '0');
}, true);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let playEngine = null; let reviewEngine = null;
export const engines = {
  play: () => (playEngine ||= new Engine()),
  review: () => (reviewEngine ||= new Engine()),
};

// ── Контроль времени ──
export const TC_GROUPS = [
  { cat: 'bullet', label: 'Пуля', icon: '🚀', items: [['1+0', '1 мин'], ['1+1', '1 + 1'], ['2+1', '2 + 1']] },
  { cat: 'blitz', label: 'Блиц', icon: '⚡', items: [['3+0', '3 мин'], ['3+2', '3 + 2'], ['5+0', '5 мин']] },
  { cat: 'rapid', label: 'Рапид', icon: '⏱', items: [['10+0', '10 мин'], ['10+5', '10 + 5'], ['15+10', '15 + 10']] },
];
export const TCS = { '1+0': [60, 0], '1+1': [60, 1], '2+1': [120, 1], '3+0': [180, 0], '3+2': [180, 2], '5+0': [300, 0], '10+0': [600, 0], '10+5': [600, 5], '15+10': [900, 10] };
export const CAT_LABEL = { bullet: 'Пуля', blitz: 'Блиц', rapid: 'Рапид', puzzle: 'Практика', nardy: 'Нарды' };
export const CAT_ICON = { bullet: '🚀', blitz: '⚡', rapid: '⏱', puzzle: '🧩', nardy: '🎲' };
export function catOf(tc) {
  const t = TCS[tc];
  if (!t) return 'rapid';
  const est = t[0] + 40 * t[1];
  return est < 180 ? 'bullet' : est < 480 ? 'blitz' : 'rapid';
}
export function tcLabel(tc) {
  if (tc === 'none') return 'Без часов';
  for (const g of TC_GROUPS) for (const [v, n] of g.items) if (v === tc) return `${n} (${g.label})`;
  return tc;
}

// Панель выбора времени (как на крупных шахматных сайтах): разделы Пуля / Блиц / Рапид.
export function tcPanelHtml({ tc, rated = true, allowNone = false, showRated = true }) {
  return `<div class="tc-panel">
    <div class="tc-current">${CAT_ICON[tc === 'none' ? 'rapid' : catOf(tc)]} <b>${esc(tcLabel(tc))}</b></div>
    ${TC_GROUPS.map((g) => `<div class="tc-group">
      <div class="tc-label">${g.icon} ${g.label}</div>
      <div class="tc-row">${g.items.map(([v, n]) => `<button type="button" class="tc-chip ${v === tc ? 'on' : ''}" data-tcv="${v}">${n}</button>`).join('')}</div>
    </div>`).join('')}
    ${allowNone ? `<div class="tc-group"><div class="tc-row one"><button type="button" class="tc-chip ${tc === 'none' ? 'on' : ''}" data-tcv="none">∞ Без часов</button></div></div>` : ''}
    ${showRated ? `<label class="toggle-row"><span>Рейтинговая</span><input type="checkbox" class="rated-toggle" ${rated ? 'checked' : ''}><i class="switch"></i></label>` : ''}
  </div>`;
}
export function bindTcPanel(root, state, onChange) {
  root.querySelectorAll('[data-tcv]').forEach((b) => b.addEventListener('click', () => {
    state.tc = b.dataset.tcv;
    root.querySelectorAll('[data-tcv]').forEach((x) => x.classList.toggle('on', x === b));
    const cur = root.querySelector('.tc-current');
    if (cur) cur.innerHTML = `${CAT_ICON[state.tc === 'none' ? 'rapid' : catOf(state.tc)]} <b>${esc(tcLabel(state.tc))}</b>`;
    onChange?.(state);
  }));
  root.querySelector('.rated-toggle')?.addEventListener('change', (e) => { state.rated = e.target.checked; onChange?.(state); });
}

export const fmtClock = (ms) => {
  ms = Math.max(0, ms);
  if (ms < 10000) return `0:${(ms / 1000).toFixed(1).padStart(4, '0')}`;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function capturedHtml(chess, color) {
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const now = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  for (const row of chess.board()) for (const p of row) if (p && p.color === color && p.type !== 'k') now[p.type]++;
  let html = ''; let value = 0;
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const n = Math.max(0, start[t] - now[t]);
    value += n * PIECE_VALUES[t];
    for (let i = 0; i < n; i++) html += `<i style="background-image:${pieceUrl(color, t)}"></i>`;
  }
  return { html, value };
}
export function checkSquare(chess) {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === chess.turn()) return p.square;
  return null;
}

// Мини-доска (статичная картинка позиции)
export function miniBoard(fen, flip = false) {
  const rows = fen.split(' ')[0].split('/');
  const cells = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { for (let i = 0; i < +ch; i++) cells.push({ r, f: f++ }); } else {
        cells.push({ r, f: f++, p: { color: ch === ch.toUpperCase() ? 'w' : 'b', type: ch.toLowerCase() } });
      }
    }
  });
  if (flip) cells.reverse();
  return `<div class="mini-board">${cells.map((c) => `<i class="${(c.r + c.f) % 2 ? 'd' : 'l'}" ${c.p ? `style="background-image:${pieceUrl(c.p.color, c.p.type)}"` : ''}></i>`).join('')}</div>`;
}

// ── Логотип ──
let logoSeq = 0;
export const logoMark = (size = 36, id = `lg${++logoSeq}`) => `<svg class="logo-mark" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffcf5c"/><stop offset="1" stop-color="#f07c1e"/></linearGradient></defs>
  <rect width="64" height="64" rx="16" fill="url(#${id})"/>
  <path d="M19 50h26l-2-6H21zM22 44h20l-2-17H24zM20 27h24v-5h-4v3h-4v-3h-8v3h-4v-3h-4z" fill="#1a1206"/>
  <path d="M46 10l1.6 4.4L52 16l-4.4 1.6L46 22l-1.6-4.4L40 16l4.4-1.6z" fill="#fff"/>
</svg>`;
export const logo = () => `<span class="logo">${logoMark()}<span class="logo-word">Ладья<b>Арена</b></span></span>`;

// ── Навигация ──
const ICONS = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  practice: '<path d="M12 3a6 6 0 0 1 4 10.5V16H8v-2.5A6 6 0 0 1 12 3zM9 18h6v2H9z"/>',
  online: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 12h17M12 3.5c3 3.2 3 13.8 0 17M12 3.5c-3 3.2-3 13.8 0 17" fill="none" stroke="currentColor" stroke-width="2"/>',
  nardy: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1.7" fill="#111"/><circle cx="16" cy="16" r="1.7" fill="#111"/><circle cx="12" cy="12" r="1.7" fill="#111"/><circle cx="16" cy="8" r="1.7" fill="#111"/><circle cx="8" cy="16" r="1.7" fill="#111"/>',
  bots: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 3v5M9 13h.01M15 13h.01" stroke="#111" stroke-width="2.4" stroke-linecap="round"/>',
  coach: '<path d="M12 4l9 4-9 4-9-4zM6 10v5c2 2 4 3 6 3s4-1 6-3v-5l-6 3z"/>',
  tourneys: '<path d="M7 4h10v3h3c0 4-2 6-5 6.5-.6 1.4-1.6 2.4-2.5 2.8V19h3v2H8.5v-2h3v-2.7c-.9-.4-1.9-1.4-2.5-2.8C6 13 4 11 4 7h3z"/>',
  friends: '<circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.8"/><path d="M2.5 20c.5-4 3.2-6 6.5-6s6 2 6.5 6zM15 14.5c3 0 5.5 1.6 6 5.5h-4.5"/>',
  rating: '<path d="M4 20V11h4v9zM10 20V5h4v15zM16 20v-6h4v6z"/>',
  history: '<path d="M12 4a8 8 0 1 1-7.4 5H2l3.5-4L9 9H6.7A6 6 0 1 0 12 6z"/><path d="M11 8h2v4.4l3 1.8-1 1.7-4-2.4z"/>',
  trophies: '<path d="M12 2l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 15.4 6.7 18.4l1.2-6L3.4 8.3l6-.7z"/>',
};
export const NAV = [
  ['home', 'Главная'], ['practice', 'Практика'], ['online', 'Онлайн'], ['bots', 'Боты'], ['nardy', 'Нарды'], ['coach', 'Тренер'],
  ['tourneys', 'Турниры'], ['friends', 'Друзья'], ['rating', 'Рейтинг'], ['history', 'Мои партии'], ['trophies', 'Кубки'],
];
const icon = (k) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[k]}</svg>`;

export const app = document.getElementById('app');
export let view = null;
let activeNav = 'home';
let cleanupView = null;
const routes = {};
export const state = { view: 'home', theme: store.get('theme', 'walnut') };
document.documentElement.dataset.theme = state.theme;

export function registerRoutes(r) { Object.assign(routes, r); }
export function setCleanup(fn) { cleanupView = fn; }
export function go(name, arg) {
  cleanupView?.(); cleanupView = null;
  document.querySelectorAll('.modal-back').forEach((m) => m.remove());
  state.view = name;
  if (!net.hasName() && name !== 'gate') name = 'gate';
  if (name === 'gate') { renderGate(); return; }
  if (!view) buildShell();
  const navKey = { game: arg?.coachId ? 'coach' : 'bots', onlineGame: 'online', review: 'history', puzzle: 'practice', nardyGame: 'nardy', localChess: 'bots' }[name] || name;
  setActive(navKey);
  window.scrollTo(0, 0);
  view.scrollTop = 0;
  routes[name]?.(arg);
}
// Совместимость со старыми экранами: header() ничего не рисует (рамка постоянная), bindHeader() — пустой.
export function header(active) { if (active) setActive(active); return ''; }
export function bindHeader() { refreshUser(); }

function setActive(key) {
  activeNav = key;
  app.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === key));
}

const BOTTOM = ['home', 'online', 'bots', 'nardy', 'rating'];
function buildShell() {
  app.innerHTML = `<div class="shell">
    <aside class="sidebar">
      <button class="side-logo" data-nav="home">${logo()}</button>
      <nav class="side-nav">${NAV.map(([k, n]) => `<button data-nav="${k}" class="${k === activeNav ? 'on' : ''}">${icon(k)}<span>${n}</span></button>`).join('')}</nav>
      <div class="side-foot">
        <div class="user-chip"></div>
        <div class="side-tools">
          <select class="theme-select" aria-label="Тема доски">
            ${[['walnut', 'Орех'], ['forest', 'Лес'], ['marine', 'Море'], ['slate', 'Графит']]
              .map(([v, n]) => `<option value="${v}" ${state.theme === v ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
          <button class="icon-btn sound-btn" aria-label="Звук">${soundOn() ? '🔊' : '🔇'}</button>
        </div>
      </div>
    </aside>
    <header class="mobile-top"><button class="side-logo" data-nav="home">${logo()}</button><div class="user-chip"></div></header>
    <div id="view" class="view"></div>
    <nav class="bottom-nav">${NAV.filter(([k]) => BOTTOM.includes(k)).map(([k, n]) => `<button data-nav="${k}">${icon(k)}<span>${n}</span></button>`).join('')}
      <button class="more-btn" aria-haspopup="true"><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg><span>Ещё</span></button></nav>
    <div class="more-sheet hidden">${NAV.filter(([k]) => !BOTTOM.includes(k)).map(([k, n]) => `<button data-nav="${k}">${icon(k)}<span>${n}</span></button>`).join('')}</div>
    <div class="toasts"></div>
  </div>`;
  view = app.querySelector('#view');
  const sheet = app.querySelector('.more-sheet');
  app.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => { sheet.classList.add('hidden'); go(b.dataset.nav); }));
  app.querySelector('.more-btn').addEventListener('click', (e) => { e.stopPropagation(); sheet.classList.toggle('hidden'); });
  document.addEventListener('click', (e) => { if (!sheet.contains(e.target)) sheet.classList.add('hidden'); });
  app.querySelector('.theme-select').addEventListener('change', (e) => {
    state.theme = e.target.value; store.set('theme', state.theme);
    document.documentElement.dataset.theme = state.theme;
  });
  app.querySelector('.sound-btn').addEventListener('click', (e) => {
    setSound(!soundOn()); e.currentTarget.textContent = soundOn() ? '🔊' : '🔇';
  });
  refreshUser();
}

export function refreshUser() {
  const name = net.name();
  app.querySelectorAll('.user-chip').forEach((el) => {
    el.innerHTML = `<img src="${playerAvatarUrl(name)}" alt=""><span><b>${esc(name)}</b><em><i class="net-dot ${net.connected ? 'on' : ''}"></i>⚡ ${net.rating('blitz')}</em></span>`;
  });
}

// ── Вход по нику ──
function renderGate() {
  view = null;
  app.innerHTML = `<main class="gate">
    <div class="gate-card">
      <div class="gate-logo">${logoMark(64)}<h1>Ладья<b>Арена</b></h1></div>
      <p class="gate-sub">${OFFLINE ? 'Шахматы с 10 ботами, тренером и практикой.' : 'Шахматы с ботами, тренером, онлайн-соперниками и турнирами.'} Каждую партию можно разобрать бесплатно.</p>
      <form class="gate-form">
        <label for="gate-nick">Придумайте ник</label>
        <input id="gate-nick" maxlength="20" required autocomplete="nickname" placeholder="Например, Конь_Огонь" value="${esc(store.get('pendingName', ''))}">
        <p class="gate-err" role="alert"></p>
        <button class="btn primary big">Войти на арену</button>
        <p class="gate-note">${OFFLINE ? 'Демо-версия: боты, тренер, практика и разбор партий. Прогресс хранится в этом браузере.' : 'Пока для теста — только ник, без пароля. Аккаунт запоминается в этом браузере.'} Старт рейтинга — ★ 300 в каждом режиме.</p>
      </form>
      <ul class="gate-feats">
        <li><b>🧩</b>Практика</li>${OFFLINE ? '' : '<li><b>🌐</b>Онлайн</li>'}<li><b>🤖</b>10 ботов</li><li><b>🎓</b>Тренер</li>${OFFLINE ? '<li><b>📊</b>Разбор партий</li>' : '<li><b>🏆</b>Турниры</li>'}
      </ul>
    </div>
  </main>`;
  const form = app.querySelector('.gate-form');
  const err = app.querySelector('.gate-err');
  const btn = form.querySelector('button');
  const offErr = net.on('authError', (m) => { err.textContent = m.msg; btn.disabled = false; btn.textContent = 'Войти на арену'; });
  const offMe = net.on('me', () => {
    offErr(); offMe();
    const room = store.get('pendingRoom', null);
    store.set('pendingRoom', null);
    if (room) go('online', { join: room }); else go('home');
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = app.querySelector('#gate-nick').value.trim().replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N}_\- ]{2,20}$/u.test(v)) { err.textContent = 'Ник: 2–20 символов — буквы, цифры, _ или -'; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Входим…';
    net.register(v);
    setTimeout(() => { if (btn.disabled && !net.connected) { err.textContent = 'Нет связи с сервером. Проверьте, что сервер запущен.'; btn.disabled = false; btn.textContent = 'Войти на арену'; } }, 5000);
  });
}

// ── Уведомления ──
export function toast(html, { actions = [], timeout = 6000 } = {}) {
  const box = app.querySelector('.toasts') || document.body;
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<div class="toast-body">${html}</div>${actions.length ? `<div class="toast-actions">${actions.map((a, i) => `<button class="btn small ${a.primary ? 'primary' : 'ghost'}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}`;
  box.appendChild(t);
  const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 250); };
  t.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => { actions[+b.dataset.i].onClick?.(); close(); }));
  if (timeout) setTimeout(close, timeout);
  return close;
}

// ── Серия дней ──
export function markPlayedToday() {
  const days = store.get('playDays', []);
  const today = new Date().toISOString().slice(0, 10);
  if (!days.includes(today)) { days.push(today); store.set('playDays', days.slice(-400)); }
}
export function streak() {
  const days = new Set(store.get('playDays', []));
  let n = 0; const d = new Date();
  if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (days.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
