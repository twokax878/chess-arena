// Клиент онлайн-сервера: регистрация по нику, переподключение, рейтинги по режимам, очередь результатов.
import { store } from './storage.js';
import { SbSocket, SB_ENABLED } from './sb.js';

const listeners = new Map();
let ws = null;
let retry = 0;
const CATS = ['bullet', 'blitz', 'rapid', 'puzzle', 'nardy'];
// Сайт на GitHub Pages ходит в Supabase (SUPA). Без Supabase и сервера — офлайн-демо (OFFLINE).
export const SUPA = SB_ENABLED;
export const OFFLINE = !SUPA && import.meta.env.VITE_OFFLINE === '1';

function emit(type, m) { for (const fn of [...(listeners.get(type) || [])]) fn(m); }

export const net = {
  me: store.get('me2', null),
  connected: false,

  identity() {
    let id = store.get('playerId', null);
    let token = store.get('playerToken', null);
    if (!id) {
      id = crypto.randomUUID(); token = crypto.randomUUID();
      store.set('playerId', id); store.set('playerToken', token);
    }
    return { id, token };
  },
  name: () => store.get('nickname', ''),
  hasName: () => !!store.get('nickname', ''),
  ratings() {
    const local = store.get('localRatings', {});
    return Object.fromEntries(CATS.map((c) => [c, Math.round(net.me?.ratings?.[c] ?? local[c] ?? 300)]));
  },
  rating: (cat) => net.ratings()[cat],

  // Регистрация/смена ника: ник сохраняется только после ответа сервера
  register(name) {
    if (OFFLINE) {
      store.set('nickname', name); store.set('pendingName', '');
      setTimeout(() => emit('me', { type: 'me', player: { name, ratings: net.ratings() } }), 0);
      return;
    }
    store.set('pendingName', name);
    if (net.connected) hello(); else net.connect();
    // Supabase недоступен — пускаем на сайт без онлайна, боты и практика работают
    if (SUPA) setTimeout(() => {
      if (store.get('pendingName', '') === name && !net.me?.id) {
        store.set('nickname', name); store.set('pendingName', '');
        emit('me', { type: 'me', player: { name, ratings: net.ratings() } });
      }
    }, 8000);
  },

  connect() {
    if (OFFLINE) return;
    if (!net.hasName() && !store.get('pendingName', '')) return;
    if (ws && ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = SUPA ? new SbSocket() : new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => { net.connected = true; retry = 0; hello(); emit('status', true); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'me') {
        net.me = m.player; store.set('me2', m.player);
        store.set('localRatings', m.player.ratings);
        store.set('nickname', m.player.name);
        store.set('pendingName', '');
      }
      if (m.type === 'authError') {
        // сохранённый ник занят кем-то на общем сервере — попросим выбрать новый
        if (m.code === 'taken' && !store.get('pendingName', '') && net.hasName()) {
          store.set('nickname', ''); store.set('me2', null); location.reload(); return;
        }
        store.set('pendingName', '');
      }
      if (m.type === 'botApplied' || m.type === 'puzzleApplied') {
        store.set('pending', store.get('pending', []).filter((r) => r.key !== m.key));
      }
      emit(m.type, m);
    };
    ws.onclose = () => {
      net.connected = false; emit('status', false);
      setTimeout(() => net.connect(), Math.min(10000, 800 * 2 ** retry++));
    };
  },

  send(type, data = {}) {
    if (ws && ws.readyState === 1) { ws.send(JSON.stringify({ type, ...data })); return true; }
    return false;
  },

  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
  },

  // Результаты с ботами и задач: локальная оценка сразу, на сервер — когда есть связь.
  report(kind, key, oppRating, score, cat) {
    const ratings = net.ratings();
    const games = net.me?.stats?.[cat]?.g ?? 0;
    const k = games < 20 ? 40 : 24;
    const delta = Math.round(k * (score - 1 / (1 + 10 ** ((oppRating - ratings[cat]) / 400))));
    store.set('pending', [...store.get('pending', []), { kind, key, oppRating, score, cat }]);
    if (!net.connected) {
      ratings[cat] = Math.max(100, ratings[cat] + delta);
      store.set('localRatings', ratings);
      if (net.me) { net.me = { ...net.me, ratings }; store.set('me2', net.me); }
    }
    flush();
    return delta;
  },
  reportBot: (key, elo, score, cat) => net.report('bot', key, elo, score, cat),
  reportPuzzle: (key, rating, solved) => net.report('puzzle', key, rating, solved ? 1 : 0, 'puzzle'),
};

function hello() {
  const { id, token } = net.identity();
  const name = store.get('pendingName', '') || net.name();
  if (!name) return;
  net.send('hello', { id, token, name });
  flush();
}

function flush() {
  if (!net.connected || !net.me) return;
  for (const r of store.get('pending', [])) {
    if (r.kind === 'puzzle') net.send('puzzleResult', { key: r.key, rating: r.oppRating, solved: r.score === 1 });
    else net.send('botResult', { key: r.key, elo: r.oppRating, score: r.score, cat: r.cat });
  }
}
net.on('me', flush);
