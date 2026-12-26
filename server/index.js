// Онлайн-сервер ЛадьяАрены.
// Игроки (уникальный ник), рейтинги по режимам (пуля/блиц/рапид/практика), подбор соперника,
// комнаты по ссылке, друзья и вызовы, турниры-арены, мировой рейтинг.
// Запуск отдельно: node server/index.js (раздаёт dist/ и WebSocket на /ws). В dev подключается к Vite.
import { WebSocketServer } from 'ws';
import { Chess } from 'chess.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as NR from '../src/nardy-rules.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(DIR, 'data.json');
const START = 300;
const RECONNECT_MS = 60_000;
const CATS = ['bullet', 'blitz', 'rapid', 'nardy'];
const ALL_CATS = [...CATS, 'puzzle'];
const NARDY_TURN_MS = 120_000;
const TCS = {
  '1+0': [60, 0], '1+1': [60, 1], '2+1': [120, 1],
  '3+0': [180, 0], '3+2': [180, 2], '5+0': [300, 0],
  '10+0': [600, 0], '10+5': [600, 5], '15+10': [900, 10],
};
export function catOf(tc) {
  const t = TCS[tc];
  if (!t) return 'rapid';
  const est = t[0] + 40 * t[1];
  return est < 180 ? 'bullet' : est < 480 ? 'blitz' : 'rapid';
}

// ── Хранилище ──
let db = { players: {} };
try { db = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch { /* новый файл */ }
const emptyStats = () => ({ g: 0, w: 0, l: 0, d: 0 });
for (const p of Object.values(db.players)) migrate(p);
function migrate(p) {
  p.ratings ||= {}; p.stats ||= {};
  for (const c of ALL_CATS) {
    if (typeof p.ratings[c] !== 'number') p.ratings[c] = c === 'puzzle' || c === 'nardy' ? START : (p.rating ?? START);
    p.stats[c] ||= emptyStats();
  }
  p.friends ||= []; p.requests ||= []; p.botGames ||= [];
  delete p.rating; delete p.games; delete p.wins; delete p.losses; delete p.draws;
}
const nameIndex = new Map(Object.values(db.players).map((p) => [p.name.toLowerCase(), p.id]));
let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFile(DATA, JSON.stringify(db), () => {}), 300);
};
const round = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]));
const pub = (p) => p && ({ id: p.id, name: p.name, ratings: round(p.ratings), stats: p.stats });
const brief = (p) => p && ({ id: p.id, name: p.name, ratings: round(p.ratings) });

// ── Эло ──
function applyResult(p, cat, oppRating, score) {
  const st = p.stats[cat];
  const k = st.g < 20 ? 40 : 24;
  const d = k * (score - 1 / (1 + 10 ** ((oppRating - p.ratings[cat]) / 400)));
  p.ratings[cat] = Math.max(100, p.ratings[cat] + d);
  st.g++;
  if (score === 1) st.w++; else if (score === 0) st.l++; else st.d++;
  return Math.round(d);
}

// ── Состояние ──
const sockets = new Map(); // playerId -> ws
const games = new Map();
const seeks = new Map(); // `${tc}|${rated}` -> playerId
const rooms = new Map(); // code -> { host, tc }
const challenges = new Map(); // id -> { from, to, tc }
const activeGame = new Map(); // playerId -> gameId
const dropTimers = new Map();
const tourneys = new Map();

const send = (pid, msg) => {
  const ws = sockets.get(pid);
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
};
const online = (pid) => sockets.get(pid)?.readyState === 1;

function clockNow(g) {
  const c = { ...g.clock };
  if (g.status === 'active' && g.moves.length >= 2) c[g.turn] -= Date.now() - g.lastTs;
  return c;
}
function gameState(g) {
  if (g.kind === 'nardy') {
    return {
      id: g.id, kind: 'nardy', tc: 'none', cat: 'nardy', rated: g.rated, moves: g.moves, status: g.status, result: g.result, reason: g.reason,
      white: brief(db.players[g.white]), black: brief(db.players[g.black]), nst: g.nst, roll: g.roll, turn: g.nst.turn,
      deadline: g.deadline, lastTurn: g.lastTurn || null, delta: g.delta, after: g.after, mars: g.mars || false,
    };
  }
  return {
    id: g.id, tc: g.tc, cat: g.cat, rated: g.rated, tourneyId: g.tourneyId || null, moves: g.moves,
    status: g.status, result: g.result, reason: g.reason,
    white: brief(db.players[g.white]), black: brief(db.players[g.black]),
    clock: clockNow(g), turn: g.turn, drawOffer: g.drawOffer, delta: g.delta, after: g.after,
  };
}
const broadcast = (g, msg) => { send(g.white, msg); send(g.black, msg); };

function startGame(a, b, tc, opts = {}) {
  const [white, black] = Math.random() < 0.5 ? [a, b] : [b, a];
  const [base, inc] = TCS[tc] || TCS['5+0'];
  cancelSeeks(a); cancelSeeks(b);
  if (opts.kind === 'nardy') {
    const g = {
      id: crypto.randomUUID(), kind: 'nardy', white, black, tc: 'none', cat: 'nardy', rated: opts.rated !== false,
      nst: NR.initialState(), roll: null, moves: [], status: 'active', turn: 'w',
    };
    games.set(g.id, g);
    activeGame.set(white, g.id); activeGame.set(black, g.id);
    armNardyTimer(g);
    broadcast(g, { type: 'game', game: gameState(g) });
    pushFriendsOf(white); pushFriendsOf(black);
    return g;
  }
  const g = {
    id: crypto.randomUUID(), white, black, tc, cat: catOf(tc), rated: opts.rated !== false, tourneyId: opts.tourneyId,
    inc: inc * 1000, chess: new Chess(), moves: [], clock: { w: base * 1000, b: base * 1000 },
    turn: 'w', lastTs: Date.now(), status: 'active', drawOffer: null,
  };
  games.set(g.id, g);
  activeGame.set(white, g.id); activeGame.set(black, g.id);
  broadcast(g, { type: 'game', game: gameState(g) });
  pushFriendsOf(white); pushFriendsOf(black);
  return g;
}

// Нарды: на ход даётся NARDY_TURN_MS, иначе поражение
function armNardyTimer(g) {
  clearTimeout(g.flagTimer);
  if (g.status !== 'active') return;
  g.deadline = Date.now() + NARDY_TURN_MS;
  g.flagTimer = setTimeout(() => {
    if (g.status === 'active') endGame(g, g.nst.turn === 'w' ? '0-1' : '1-0', 'Время на ход вышло');
  }, NARDY_TURN_MS + 200);
}
function nardyPass(g, c) {
  g.nst = NR.endTurn(g.nst, c);
  g.moves.push('pass');
  g.lastTurn = { color: c, roll: g.roll, steps: [] };
  g.roll = null;
  armNardyTimer(g);
}

function armFlag(g) {
  if (g.kind === 'nardy') return armNardyTimer(g);
  clearTimeout(g.flagTimer);
  if (g.status !== 'active' || g.moves.length < 2) return;
  g.flagTimer = setTimeout(() => {
    if (g.status === 'active' && clockNow(g)[g.turn] <= 0) {
      const other = g.turn === 'w' ? 'b' : 'w';
      const bare = !g.chess.board().flat().some((p) => p && p.color === other && p.type !== 'k');
      endGame(g, bare ? '1/2-1/2' : (g.turn === 'w' ? '0-1' : '1-0'), 'Время вышло');
    }
  }, Math.max(0, clockNow(g)[g.turn]) + 50);
}

function endGame(g, result, reason) {
  if (g.status !== 'active') return;
  g.status = 'over'; g.result = result; g.reason = reason;
  if (g.kind !== 'nardy') g.clock = clockNow(g);
  clearTimeout(g.flagTimer);
  const pw = db.players[g.white]; const pb = db.players[g.black];
  const sw = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
  if (g.rated && g.moves.length >= 2) {
    const rw = pw.ratings[g.cat]; const rb = pb.ratings[g.cat];
    g.delta = { w: applyResult(pw, g.cat, rb, sw), b: applyResult(pb, g.cat, rw, 1 - sw) };
  } else g.delta = { w: 0, b: 0 };
  g.after = { w: Math.round(pw.ratings[g.cat]), b: Math.round(pb.ratings[g.cat]) };
  save();
  activeGame.delete(g.white); activeGame.delete(g.black);
  if (g.tourneyId) tourneyResult(g, sw);
  broadcast(g, { type: 'over', game: gameState(g) });
  send(g.white, { type: 'me', player: pub(pw) });
  send(g.black, { type: 'me', player: pub(pb) });
  pushFriendsOf(g.white); pushFriendsOf(g.black);
  setTimeout(() => games.delete(g.id), 10 * 60_000);
}

const colorOf = (g, pid) => (g.white === pid ? 'w' : g.black === pid ? 'b' : null);
const kindOf = (m) => (m.kind === 'nardy' ? 'nardy' : 'chess');
function cancelSeeks(pid) {
  for (const [k, p] of seeks) if (p === pid) seeks.delete(k);
  for (const [code, r] of rooms) if (r.host === pid) rooms.delete(code);
}

// ── Друзья ──
function friendsPayload(pid) {
  const p = db.players[pid];
  const view = (id) => {
    const f = db.players[id];
    return f && { ...brief(f), online: online(id), playing: activeGame.has(id) };
  };
  return { type: 'friends', friends: p.friends.map(view).filter(Boolean), requests: p.requests.map(view).filter(Boolean) };
}
function pushFriendsOf(pid) {
  const p = db.players[pid];
  if (!p) return;
  for (const f of p.friends) if (online(f)) send(f, friendsPayload(f));
}

// ── Турниры-арены ──
const TOURNEY_TYPES = [
  { cat: 'bullet', tc: '1+0', name: 'Пулевая арена', minutes: 20 },
  { cat: 'blitz', tc: '3+2', name: 'Блиц-арена', minutes: 30 },
  { cat: 'rapid', tc: '10+0', name: 'Рапид-арена', minutes: 60 },
];
const BREAK_MS = 3 * 60_000;
function createTourney(type, startsAt) {
  const t = {
    id: crypto.randomBytes(4).toString('hex'), ...type, startsAt, endsAt: startsAt + type.minutes * 60_000,
    status: 'upcoming', players: new Map(), lastOpp: new Map(),
  };
  tourneys.set(t.id, t);
  return t;
}
TOURNEY_TYPES.forEach((type) => createTourney(type, Date.now() + 2 * 60_000));
function tourneyView(t, pid) {
  const standings = [...t.players.values()].sort((a, b) => b.score - a.score || b.wins - a.wins)
    .map((s) => ({ ...brief(db.players[s.id]), score: s.score, games: s.games, wins: s.wins, results: s.results.slice(-10), playing: activeGame.has(s.id) }));
  return {
    id: t.id, name: t.name, tc: t.tc, cat: t.cat, startsAt: t.startsAt, endsAt: t.endsAt, status: t.status,
    count: t.players.size, joined: pid ? (t.players.get(pid)?.active ?? false) : false, standings,
  };
}
function tourneyResult(g, sw) {
  const t = tourneys.get(g.tourneyId);
  if (!t || t.status !== 'running') return;
  for (const [pid, s] of [[g.white, sw], [g.black, 1 - sw]]) {
    const e = t.players.get(pid);
    if (!e) continue;
    e.games++; e.score += s === 1 ? 2 : s === 0.5 ? 1 : 0;
    if (s === 1) e.wins++;
    e.results.push(s === 1 ? 'W' : s === 0.5 ? 'D' : 'L');
  }
  t.lastOpp.set(g.white, g.black); t.lastOpp.set(g.black, g.white);
}
setInterval(() => {
  const now = Date.now();
  for (const t of tourneys.values()) {
    if (t.status === 'upcoming' && now >= t.startsAt) t.status = 'running';
    if (t.status === 'running' && now >= t.endsAt) {
      t.status = 'finished';
      const top = tourneyView(t).standings[0];
      for (const pid of t.players.keys()) send(pid, { type: 'tourneyOver', id: t.id, name: t.name, winner: top?.name || null });
      const type = TOURNEY_TYPES.find((x) => x.cat === t.cat);
      createTourney(type, now + BREAK_MS);
      setTimeout(() => tourneys.delete(t.id), 30 * 60_000);
    }
    if (t.status !== 'running') continue;
    // подбор пар среди свободных участников турнира (близкие по очкам)
    const free = [...t.players.values()].filter((e) => e.active && online(e.id) && !activeGame.has(e.id))
      .sort((a, b) => b.score - a.score);
    while (free.length >= 2) {
      const a = free.shift();
      let idx = free.findIndex((b) => t.lastOpp.get(a.id) !== b.id);
      if (idx < 0) idx = 0;
      const [b] = free.splice(idx, 1);
      startGame(a.id, b.id, t.tc, { tourneyId: t.id });
    }
  }
}, 2500);

// ── Обработчики ──
const handlers = {
  hello(pid, m, ws) {
    const name = String(m.name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (!/^[\p{L}\p{N}_\- ]{2,20}$/u.test(name)) return ws.send(JSON.stringify({ type: 'authError', msg: 'Ник: 2–20 символов — буквы, цифры, _ или -' }));
    if (!/^[\w-]{8,64}$/.test(m.id || '') || !m.token) return;
    let p = db.players[m.id];
    if (p && p.token !== m.token) return ws.send(JSON.stringify({ type: 'authError', msg: 'Неверный токен игрока' }));
    const owner = nameIndex.get(name.toLowerCase());
    if (owner && owner !== m.id) return ws.send(JSON.stringify({ type: 'authError', code: 'taken', msg: `Ник «${name}» уже занят` }));
    if (!p) {
      p = db.players[m.id] = { id: m.id, token: m.token, name, created: Date.now() };
      migrate(p);
    }
    if (p.name !== name) nameIndex.delete(p.name.toLowerCase());
    p.name = name;
    nameIndex.set(name.toLowerCase(), p.id);
    save();
    const old = sockets.get(p.id);
    if (old && old !== ws) old.close();
    ws.pid = p.id;
    sockets.set(p.id, ws);
    clearTimeout(dropTimers.get(p.id));
    send(p.id, { type: 'me', player: pub(p) });
    send(p.id, friendsPayload(p.id));
    pushFriendsOf(p.id);
    const g = games.get(activeGame.get(p.id));
    if (g) {
      send(p.id, { type: 'game', game: gameState(g) });
      send(g.white === p.id ? g.black : g.white, { type: 'oppStatus', connected: true });
    }
  },
  seek(pid, m) {
    if (activeGame.has(pid)) return;
    const kind = kindOf(m);
    const tc = kind === 'nardy' ? 'none' : TCS[m.tc] ? m.tc : '5+0';
    const rated = m.rated !== false;
    cancelSeeks(pid);
    const key = `${kind}|${tc}|${rated}`;
    const waiting = seeks.get(key);
    if (waiting && waiting !== pid && online(waiting) && !activeGame.has(waiting)) startGame(waiting, pid, tc, { rated, kind });
    else { seeks.set(key, pid); send(pid, { type: 'seeking', tc, rated, kind }); }
  },
  cancel(pid) { cancelSeeks(pid); send(pid, { type: 'cancelled' }); },
  createRoom(pid, m) {
    cancelSeeks(pid);
    let code;
    do { code = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
    const kind = kindOf(m);
    rooms.set(code, { host: pid, kind, tc: kind === 'nardy' ? 'none' : TCS[m.tc] ? m.tc : '10+0' });
    send(pid, { type: 'room', code, tc: rooms.get(code).tc, kind });
  },
  joinRoom(pid, m) {
    const code = String(m.code || '').toUpperCase();
    const r = rooms.get(code);
    if (!r) return send(pid, { type: 'error', msg: 'Комната не найдена или уже занята' });
    if (r.host === pid) return send(pid, { type: 'room', code, tc: r.tc, kind: r.kind });
    if (activeGame.has(pid) || activeGame.has(r.host)) return send(pid, { type: 'error', msg: 'Игрок уже в партии' });
    rooms.delete(code);
    startGame(r.host, pid, r.tc, { kind: r.kind });
  },
  move(pid, m) {
    const g = games.get(m.gameId);
    if (!g || g.status !== 'active' || g.kind === 'nardy') return;
    const color = colorOf(g, pid);
    if (color !== g.turn) return;
    let mv;
    try { mv = g.chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch {
      return send(pid, { type: 'game', game: gameState(g) });
    }
    const now = Date.now();
    if (g.moves.length >= 2) {
      g.clock[color] -= now - g.lastTs;
      if (g.clock[color] <= 0) { g.chess.undo(); g.clock[color] = 0; return endGame(g, color === 'w' ? '0-1' : '1-0', 'Время вышло'); }
      g.clock[color] += g.inc;
    }
    g.lastTs = now;
    g.moves.push(mv.lan);
    g.turn = g.chess.turn();
    if (g.drawOffer && g.drawOffer !== color) g.drawOffer = null;
    broadcast(g, { type: 'move', gameId: g.id, uci: mv.lan, ply: g.moves.length, clock: clockNow(g), turn: g.turn });
    const c = g.chess;
    if (c.isCheckmate()) endGame(g, color === 'w' ? '1-0' : '0-1', 'Мат');
    else if (c.isStalemate()) endGame(g, '1/2-1/2', 'Пат');
    else if (c.isInsufficientMaterial()) endGame(g, '1/2-1/2', 'Недостаточно материала');
    else if (c.isThreefoldRepetition()) endGame(g, '1/2-1/2', 'Троекратное повторение');
    else if (c.isDrawByFiftyMoves()) endGame(g, '1/2-1/2', 'Правило 50 ходов');
    else armFlag(g);
  },
  // ── Нарды ──
  nRoll(pid, m) {
    const g = games.get(m.gameId);
    if (!g || g.kind !== 'nardy' || g.status !== 'active') return;
    const c = colorOf(g, pid);
    if (c !== g.nst.turn || g.roll) return send(pid, { type: 'game', game: gameState(g) });
    g.roll = [crypto.randomInt(1, 7), crypto.randomInt(1, 7)];
    const { max } = NR.enumerate(g.nst, c, g.roll);
    if (max === 0) {
      const roll = g.roll;
      nardyPass(g, c);
      broadcast(g, { type: 'nState', game: gameState(g), event: { kind: 'pass', color: c, roll } });
    } else {
      broadcast(g, { type: 'nState', game: gameState(g), event: { kind: 'roll', color: c, roll: g.roll } });
    }
  },
  nTurn(pid, m) {
    const g = games.get(m.gameId);
    if (!g || g.kind !== 'nardy' || g.status !== 'active') return;
    const c = colorOf(g, pid);
    if (c !== g.nst.turn || !g.roll || !Array.isArray(m.steps) || m.steps.length > 4) return send(pid, { type: 'game', game: gameState(g) });
    const steps = m.steps.map((x) => ({ from: +x.from, to: x.to === 'off' ? 'off' : +x.to, die: +x.die }));
    const after = NR.validateTurn(g.nst, c, g.roll, steps);
    if (!after) return send(pid, { type: 'game', game: gameState(g) });
    const roll = g.roll;
    g.nst = NR.endTurn(after, c);
    g.moves.push(steps.map((x) => `${x.from}>${x.to}`).join(' '));
    g.lastTurn = { color: c, roll, steps };
    g.roll = null;
    const w = NR.winner(g.nst);
    if (w) {
      g.mars = NR.isMars(g.nst, w);
      broadcast(g, { type: 'nState', game: gameState(g), event: { kind: 'turn', color: c, roll, steps } });
      return endGame(g, w === 'w' ? '1-0' : '0-1', g.mars ? 'Марс — все шашки сняты' : 'Все шашки сняты');
    }
    armNardyTimer(g);
    broadcast(g, { type: 'nState', game: gameState(g), event: { kind: 'turn', color: c, roll, steps } });
  },
  resign(pid, m) {
    const g = games.get(m.gameId);
    const color = g && colorOf(g, pid);
    if (color) endGame(g, color === 'w' ? '0-1' : '1-0', g.moves.length < 2 ? 'Партия прервана' : 'Сдался');
  },
  draw(pid, m) {
    const g = games.get(m.gameId);
    const color = g && colorOf(g, pid);
    if (!color || g.status !== 'active' || g.kind === 'nardy') return;
    if (g.drawOffer && g.drawOffer !== color) return endGame(g, '1/2-1/2', 'Ничья по соглашению');
    g.drawOffer = color;
    broadcast(g, { type: 'drawOffer', gameId: g.id, from: color });
  },
  declineDraw(pid, m) {
    const g = games.get(m.gameId);
    if (g && colorOf(g, pid) && g.drawOffer) { g.drawOffer = null; broadcast(g, { type: 'drawOffer', gameId: g.id, from: null }); }
  },
  botResult(pid, m) {
    const p = db.players[pid];
    if (!p || typeof m.key !== 'string' || p.botGames.includes(m.key)) return;
    p.botGames = [...p.botGames.slice(-300), m.key];
    if (!CATS.includes(m.cat)) return;
    const cat = m.cat;
    const elo = Math.max(100, Math.min(3200, +m.elo || 300));
    const delta = applyResult(p, cat, elo, [0, 0.5, 1].includes(m.score) ? m.score : 0);
    save();
    send(pid, { type: 'botApplied', key: m.key, delta, cat, rating: Math.round(p.ratings[cat]) });
    send(pid, { type: 'me', player: pub(p) });
  },
  puzzleResult(pid, m) {
    const p = db.players[pid];
    if (!p || typeof m.key !== 'string' || p.botGames.includes(m.key)) return;
    p.botGames = [...p.botGames.slice(-300), m.key];
    const delta = applyResult(p, 'puzzle', Math.max(100, Math.min(3000, +m.rating || 800)), m.solved ? 1 : 0);
    save();
    send(pid, { type: 'puzzleApplied', key: m.key, delta, rating: Math.round(p.ratings.puzzle) });
    send(pid, { type: 'me', player: pub(p) });
  },
  leaderboard(pid, m) {
    const cat = ALL_CATS.includes(m.cat) ? m.cat : 'blitz';
    const all = Object.values(db.players).sort((a, b) => b.ratings[cat] - a.ratings[cat]);
    const rank = all.findIndex((p) => p.id === pid) + 1;
    send(pid, {
      type: 'leaderboard', cat, total: all.length, rank, online: sockets.size,
      list: all.slice(0, 100).map((p) => ({ id: p.id, name: p.name, rating: Math.round(p.ratings[cat]), games: p.stats[cat].g, online: online(p.id) })),
    });
  },
  // друзья
  friendAdd(pid, m) {
    const me = db.players[pid];
    const tid = nameIndex.get(String(m.name || '').trim().toLowerCase());
    const t = tid && db.players[tid];
    if (!t) return send(pid, { type: 'error', msg: 'Игрок с таким ником не найден' });
    if (tid === pid) return send(pid, { type: 'error', msg: 'Нельзя добавить себя' });
    if (me.friends.includes(tid)) return send(pid, { type: 'error', msg: 'Уже в друзьях' });
    if (me.requests.includes(tid)) return handlers.friendAccept(pid, { id: tid });
    if (!t.requests.includes(pid)) t.requests.push(pid);
    save();
    send(tid, friendsPayload(tid));
    send(tid, { type: 'notice', kind: 'friendRequest', from: brief(me) });
    send(pid, { type: 'notice', kind: 'info', msg: `Заявка отправлена: ${t.name}` });
  },
  friendAccept(pid, m) {
    const me = db.players[pid]; const t = db.players[m.id];
    if (!t || !me.requests.includes(m.id)) return;
    me.requests = me.requests.filter((x) => x !== m.id);
    t.requests = t.requests.filter((x) => x !== pid);
    if (!me.friends.includes(m.id)) me.friends.push(m.id);
    if (!t.friends.includes(pid)) t.friends.push(pid);
    save();
    send(pid, friendsPayload(pid)); send(m.id, friendsPayload(m.id));
    send(m.id, { type: 'notice', kind: 'info', msg: `${me.name} принял(а) заявку в друзья` });
  },
  friendDecline(pid, m) {
    const me = db.players[pid];
    me.requests = me.requests.filter((x) => x !== m.id);
    save(); send(pid, friendsPayload(pid));
  },
  friendRemove(pid, m) {
    const me = db.players[pid]; const t = db.players[m.id];
    me.friends = me.friends.filter((x) => x !== m.id);
    if (t) t.friends = t.friends.filter((x) => x !== pid);
    save(); send(pid, friendsPayload(pid)); if (t) send(m.id, friendsPayload(m.id));
  },
  friendsList(pid) { send(pid, friendsPayload(pid)); },
  challenge(pid, m) {
    const me = db.players[pid];
    if (!me.friends.includes(m.to)) return send(pid, { type: 'error', msg: 'Вызывать можно только друзей' });
    if (!online(m.to)) return send(pid, { type: 'error', msg: 'Друг сейчас не в сети' });
    if (activeGame.has(m.to)) return send(pid, { type: 'error', msg: 'Друг сейчас играет' });
    const id = crypto.randomBytes(4).toString('hex');
    const kind = kindOf(m);
    const tc = kind === 'nardy' ? 'none' : TCS[m.tc] ? m.tc : '10+0';
    challenges.set(id, { from: pid, to: m.to, tc, kind });
    setTimeout(() => challenges.delete(id), 120_000);
    send(m.to, { type: 'challenge', id, from: brief(me), tc, kind, cat: kind === 'nardy' ? 'nardy' : catOf(tc) });
    send(pid, { type: 'notice', kind: 'info', msg: `Вызов отправлен: ${db.players[m.to].name} · ${kind === 'nardy' ? 'нарды' : tc}` });
  },
  challengeAnswer(pid, m) {
    const c = challenges.get(m.id);
    if (!c || c.to !== pid) return send(pid, { type: 'error', msg: 'Вызов уже недействителен' });
    challenges.delete(m.id);
    if (!m.accept) return send(c.from, { type: 'notice', kind: 'info', msg: `${db.players[pid].name} отклонил(а) вызов` });
    if (!online(c.from) || activeGame.has(c.from) || activeGame.has(pid)) return send(pid, { type: 'error', msg: 'Сейчас начать партию нельзя' });
    startGame(c.from, pid, c.tc, { kind: c.kind });
  },
  // турниры
  tourneyList(pid) {
    send(pid, { type: 'tourneys', list: [...tourneys.values()].sort((a, b) => a.startsAt - b.startsAt).map((t) => tourneyView(t, pid)) });
  },
  tourneyJoin(pid, m) {
    const t = tourneys.get(m.id);
    if (!t || t.status === 'finished') return send(pid, { type: 'error', msg: 'Турнир уже закончился' });
    const e = t.players.get(pid);
    if (e) e.active = true;
    else t.players.set(pid, { id: pid, score: 0, games: 0, wins: 0, results: [], active: true });
    handlers.tourneyList(pid);
  },
  tourneyLeave(pid, m) {
    const e = tourneys.get(m.id)?.players.get(pid);
    if (e) e.active = false; // очки сохраняются, новых пар не будет
    handlers.tourneyList(pid);
  },
};

function onClose(pid, ws) {
  if (!pid || sockets.get(pid) !== ws) return;
  sockets.delete(pid);
  cancelSeeks(pid);
  pushFriendsOf(pid);
  const g = games.get(activeGame.get(pid));
  if (g && g.status === 'active') {
    send(g.white === pid ? g.black : g.white, { type: 'oppStatus', connected: false, timeout: RECONNECT_MS });
    dropTimers.set(pid, setTimeout(() => {
      if (!sockets.has(pid)) endGame(g, colorOf(g, pid) === 'w' ? '0-1' : '1-0', 'Соперник покинул партию');
    }, RECONNECT_MS));
  }
}

export function attach(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/ws')) return; // остальное (например, HMR Vite) не трогаем
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });
  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      const h = handlers[m.type];
      if (!h || (m.type !== 'hello' && !ws.pid)) return;
      try { h(ws.pid, m, ws); } catch (e) { console.error('[ws]', e); }
    });
    ws.on('close', () => onClose(ws.pid, ws));
  });
  console.log('[chess] онлайн-сервер подключён: /ws');
}

// ── Самостоятельный запуск (продакшен) ──
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = path.join(DIR, '..', 'dist');
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let file = path.normalize(path.join(dist, url === '/' ? 'index.html' : url));
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  attach(server);
  const port = process.env.PORT || 8787;
  server.listen(port, () => console.log(`[chess] http://localhost:${port}`));
}
