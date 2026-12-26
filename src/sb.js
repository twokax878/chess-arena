// Связь с Supabase вместо собственного WebSocket-сервера (для сайта на GitHub Pages).
// Ведёт себя как WebSocket: net.js шлёт те же сообщения ({type, ...}) и получает те же ответы.
// Сервер — одна SQL-функция arena_call (supabase/schema.sql). Чужие ходы приходят опросом sync
// (раз в секунду во время партии) и мгновенным «толчком» через Supabase Realtime.
import { createClient } from '@supabase/supabase-js';
import { Chess } from 'chess.js';
import * as R from './nardy-rules.js';

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_KEY;
export const SB_ENABLED = !!(URL && KEY);

let client = null;
const sb = () => (client ||= createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } }));

const GAME_TYPES = new Set(['move', 'nRoll', 'nTurn', 'resign', 'draw', 'declineDraw', 'claim', 'settle']);

export class SbSocket {
  constructor() {
    this.readyState = 0;
    this.id = null; this.token = null;
    this.skew = 0; // локальное время − серверное
    this.known = null; // последняя известная партия
    this.seeking = false;
    this.meKey = '';
    this.oppOffline = false;
    this.fails = 0;
    this.pollTimer = null;
    this.channel = null;
    this.pokeChannels = new Map();
    this.nCache = new Map(); // gameId -> { n, s } — позиция нард по журналу
    this.claimed = new Set();
    setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0);
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    clearTimeout(this.pollTimer);
    try { this.channel && sb().removeChannel(this.channel); } catch { /* ignore */ }
    this.onclose?.();
  }

  send(raw) {
    const { type, ...data } = JSON.parse(raw);
    if (type === 'hello') { this.id = data.id; this.token = data.token; }
    this.call(type, type === 'hello' ? { name: data.name } : data);
  }

  async call(type, data = {}) {
    if (this.readyState !== 1 || !this.id) return null;
    let res;
    try {
      const { data: out, error } = await sb().rpc('arena_call', { p_id: this.id, p_token: this.token, p_type: type, p_data: data });
      if (error) throw error;
      res = out;
      this.fails = 0;
    } catch (e) {
      console.warn('[supabase]', e?.message || e);
      if (++this.fails >= 3 || type === 'hello') this.close();
      return null;
    }
    if (this.readyState !== 1) return null;
    if (typeof res?.now === 'number') {
      const s = Date.now() - res.now;
      this.skew = this.skew ? this.skew * 0.7 + s * 0.3 : s;
    }
    if (type === 'sync') this.onSync(res);
    else for (const m of res?.msgs || []) this.handleOwn(type, data, m);
    if (type === 'hello' && (res?.msgs || []).some((m) => m.type === 'me')) { this.subscribe(); this.schedule(300); }
    if (GAME_TYPES.has(type) || type === 'seek' || type === 'joinRoom' || type === 'challengeAnswer') this.pokeOpponent();
    if (type === 'challenge' && data.to) this.poke(data.to);
    if (type === 'friendAdd' || type === 'friendAccept' || type === 'friendRemove') this.pokeAllSoon(data);
    return res;
  }

  // ── Ответы на собственные действия ──
  handleOwn(type, data, m) {
    if (m.type === 'seeking' || m.type === 'room') this.seeking = true;
    if (m.type === 'cancelled') this.seeking = false;
    if (m.type === 'game' || m.type === 'nState' || m.type === 'over') {
      const g = this.prep(m.game);
      if (m.type === 'nState' && m.event?.kind === 'roll' && m.event.color === this.myColor(g)) {
        // нечем ходить — сразу пропускаем ход (сервер не умеет считать ходы нард)
        if (R.enumerate(g.nst, m.event.color, g.roll).max === 0) {
          this.remember(g, true);
          this.call('nTurn', { gameId: g.id, steps: [] });
          return;
        }
      }
      if (m.type === 'game' && this.known?.id !== g.id) this.seeking = false;
      // этот ход уже пришёл опросом — не показываем дважды
      if (m.type === 'nState' && m.event?.kind !== 'roll' && this.known?.id === g.id && g.nlog.length <= this.known.nlog) return;
      this.remember(g);
      this.deliver({ ...m, game: g });
      if (g.kind !== 'nardy') this.checkRules(g);
      return;
    }
    if (m.type === 'move') {
      if (this.known && this.known.id === m.gameId) { this.known.moves = Math.max(this.known.moves, m.ply); this.known.rev = -1; }
      this.deliver(m);
      return;
    }
    if (m.type === 'drawOffer' && this.known?.id === m.gameId) this.known.drawOffer = m.from;
    if (m.type === 'friendsDirty') { this.call('friendsList'); return; }
    if (m.type === 'me') this.meKey = JSON.stringify(m.player?.ratings);
    this.deliver(m);
  }

  // ── Опрос ──
  schedule(ms) {
    clearTimeout(this.pollTimer);
    if (this.readyState !== 1) return;
    const fast = (this.known && this.known.status === 'active') || this.seeking;
    this.pollTimer = setTimeout(() => this.tick(), ms ?? (fast ? 1000 : 4000));
  }

  async tick() {
    if (this.busy) return this.schedule(200);
    this.busy = true;
    try { await this.call('sync', { watch: this.known?.status === 'active' ? this.known.id : '' }); } finally { this.busy = false; }
    this.schedule();
  }

  onSync(res) {
    for (const m of res.msgs || []) {
      if (m.type === 'friendsDirty') { this.call('friendsList'); continue; }
      this.deliver(m);
    }
    this.seeking = !!res.seeking || (this.seeking && !res.game);
    if (res.me) {
      const k = JSON.stringify(res.me.ratings);
      if (k !== this.meKey) { this.meKey = k; this.deliver({ type: 'me', player: res.me }); }
    }
    const g = res.game ? this.prep(res.game) : null;
    if (g) this.diff(g);
    if (g && g.status === 'active' && typeof res.oppSeenMs === 'number') {
      const off = res.oppSeenMs > 20000;
      if (off !== this.oppOffline) { this.oppOffline = off; this.deliver({ type: 'oppStatus', connected: !off, timeout: 90000 }); }
    }
  }

  // Сравнить с известной партией и выдать события как от WebSocket-сервера
  diff(g) {
    const k = this.known;
    if (!k || k.id !== g.id) {
      this.seeking = false; this.oppOffline = false;
      this.remember(g);
      this.deliver({ type: g.status === 'active' ? 'game' : 'over', game: g });
      if (g.kind !== 'nardy') this.checkRules(g);
      return;
    }
    if (k.rev === g.rev && k.status === g.status) return;
    if (g.kind === 'nardy') {
      if (g.nlog.length < k.nlog || g.moves.length < k.moves) { this.remember(g); this.deliver({ type: 'game', game: g }); return; }
      for (let i = k.nlog; i < g.nlog.length; i++) {
        const e = g.nlog[i];
        this.deliver({ type: 'nState', game: this.prep({ ...g, prepped: false, deadline: g.deadline == null ? null : g.deadline - this.skew, nlog: g.nlog.slice(0, i + 1), roll: i === g.nlog.length - 1 ? g.roll : null, turn: e.color === 'w' ? 'b' : 'w', status: 'active' }), event: { kind: e.steps.length ? 'turn' : 'pass', color: e.color, roll: e.roll, steps: e.steps } });
      }
      if (g.roll && !k.roll) {
        // свой бросок, на который нечем ходить, обрабатывается в handleOwn — здесь только чужие
        if (g.turn !== this.myColor(g)) this.deliver({ type: 'nState', game: g, event: { kind: 'roll', color: g.turn, roll: g.roll } });
      }
    } else {
      if (g.moves.length < k.moves) { this.remember(g); this.deliver({ type: 'game', game: g }); return; }
      for (let i = k.moves; i < g.moves.length; i++) {
        this.deliver({ type: 'move', gameId: g.id, uci: g.moves[i], ply: i + 1, clock: g.clock, turn: (i + 1) % 2 ? 'b' : 'w' });
      }
      if ((g.drawOffer || null) !== (k.drawOffer || null)) this.deliver({ type: 'drawOffer', gameId: g.id, from: g.drawOffer || null });
    }
    const wasActive = k.status === 'active';
    this.remember(g);
    if (wasActive && g.status !== 'active') this.deliver({ type: 'over', game: g });
    if (g.kind !== 'nardy') this.checkRules(g);
  }

  remember(g, keepRoll = false) {
    this.known = {
      id: g.id, rev: g.rev, status: g.status, moves: g.moves.length, nlog: g.nlog?.length || 0,
      roll: keepRoll ? null : g.roll || null, drawOffer: g.drawOffer || null, white: g.white.id, black: g.black.id,
    };
  }

  myColor(g) { return g.white.id === this.id ? 'w' : 'b'; }

  // Добавить позицию нард и перевести серверное время в местное
  prep(game) {
    if (!game || game.prepped) return game;
    const g = { ...game, prepped: true };
    if (g.kind === 'nardy') {
      const log = g.nlog || [];
      let c = this.nCache.get(g.id);
      if (!c || c.n > log.length) c = { n: 0, s: R.initialState() };
      let s = c.s;
      for (let i = c.n; i < log.length; i++) {
        const e = log[i];
        for (const st of e.steps) s = R.applyStep(s, e.color, { from: +st.from, to: st.to === 'off' ? 'off' : +st.to, die: +st.die });
        s = R.endTurn(s, e.color);
      }
      c = { n: log.length, s };
      this.nCache.set(g.id, c);
      g.nst = { ...s, turn: g.turn };
      g.lastTurn = log.length ? log[log.length - 1] : null;
      if (g.deadline) g.deadline = Math.round(g.deadline + this.skew);
    }
    return g;
  }

  // Мат признаёт тот, кому его поставили; ничьи по правилам — любой из игроков
  checkRules(g) {
    if (g.status !== 'active' || this.claimed.has(`${g.id}:${g.moves.length}`)) return;
    const ch = new Chess();
    try { for (const u of g.moves) ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return; }
    let reason = null;
    if (ch.isCheckmate()) { if (ch.turn() === this.myColor(g)) reason = 'Мат'; }
    else if (ch.isStalemate()) reason = 'Пат';
    else if (ch.isInsufficientMaterial()) reason = 'Недостаточно материала';
    else if (ch.isThreefoldRepetition()) reason = 'Троекратное повторение';
    else if (ch.isDrawByFiftyMoves()) reason = 'Правило 50 ходов';
    if (!reason) return;
    this.claimed.add(`${g.id}:${g.moves.length}`);
    setTimeout(() => this.call('claim', { gameId: g.id, reason }), 150);
  }

  deliver(m) { this.onmessage?.({ data: JSON.stringify(m) }); }

  // ── Мгновенные «толчки» через Realtime (если недоступно — работает опрос) ──
  subscribe() {
    if (this.channel) return;
    try {
      this.channel = sb().channel(`arena-${this.id}`).on('broadcast', { event: 'poke' }, () => this.schedule(0)).subscribe();
    } catch { /* только опрос */ }
  }

  poke(pid) {
    if (!pid || pid === this.id) return;
    try {
      let ch = this.pokeChannels.get(pid);
      if (!ch) { ch = sb().channel(`arena-${pid}`); this.pokeChannels.set(pid, ch); }
      ch.send({ type: 'broadcast', event: 'poke', payload: {} }).catch(() => {});
    } catch { /* ignore */ }
  }

  pokeOpponent() {
    const k = this.known;
    if (k) this.poke(k.white === this.id ? k.black : k.white);
  }

  pokeAllSoon(data) { if (data?.id) this.poke(data.id); }
}
