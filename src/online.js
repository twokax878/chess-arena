// Экраны онлайн-режима: лобби (ник, подбор, комната по ссылке, таблица лидеров) и онлайн-партия с часами.
import { Chess } from 'chess.js';
import { Board } from './board.js';
import { net } from './net.js';
import { store } from './storage.js';
import { pieceUrl } from './pieces.js';
import { playerAvatarUrl } from './avatars.js';
import { sfx } from './sound.js';
import {
  view, go, esc, setCleanup, capturedHtml, fmtClock, tcPanelHtml, bindTcPanel, tcLabel, catOf, CAT_LABEL, CAT_ICON, markPlayedToday,
} from './ui.js';

let activeGame = null; // последняя известная активная онлайн-партия
net.on('game', (m) => { activeGame = m.game.status === 'active' ? m.game : null; });
net.on('nState', (m) => { activeGame = m.game.status === 'active' ? m.game : null; });
net.on('over', () => { activeGame = null; });


// ───────────────────────────── Онлайн-лобби ─────────────────────────────
export function renderOnline(arg = {}) {
  const subs = [];
  let mode = 'idle'; // idle | seeking | room
  let room = null; let seekStart = 0;
  const st = { tc: arg.seek || store.get('onlineTc', '10+0'), rated: store.get('onlineRated', true) };
  let pendingJoin = arg.join || null;
  let onlineCount = 0;

  view.innerHTML = `
  <main class="online">
    <section class="online-main">
      <div class="net-warn hidden"></div>
      <button class="resume-bar hidden" data-resume>⚡ У вас идёт партия — вернуться</button>
      <div class="section-head"><h1>Онлайн-игра</h1><p>Живые соперники вашего уровня. У каждого режима — свой рейтинг: пуля, блиц и рапид.</p></div>
      <div class="rating-row">${['bullet', 'blitz', 'rapid'].map((c) => `<div class="rating-tile ${c}"><span>${CAT_ICON[c]} ${CAT_LABEL[c]}</span><b>${net.rating(c)}</b><em>${net.me?.stats?.[c]?.g ?? 0} партий</em></div>`).join('')}</div>
      <div class="side-card seek-side">
        <div class="seek-area"></div>
      </div>
    </section>
    <aside class="setup-col">
      <div class="side-card">${tcPanelHtml({ tc: st.tc, rated: st.rated })}
        <button class="btn primary big" data-seek>Начать игру</button>
        <button class="btn ghost big" data-room>🤝 Играть с другом по ссылке</button>
        <button class="btn ghost big" data-go="tourneys">🏆 Турниры</button>
        <p class="online-foot"><i class="net-dot on"></i><span class="oc">0</span> игроков онлайн</p>
      </div>
    </aside>
  </main>`;
  const area = view.querySelector('.seek-area');
  bindTcPanel(view, st, () => { store.set('onlineTc', st.tc); store.set('onlineRated', st.rated); if (mode === 'idle') drawArea(); });

  function drawArea() {
    view.querySelector('.net-warn').classList.toggle('hidden', net.connected);
    view.querySelector('.net-warn').textContent = 'Нет связи с сервером — переподключаемся…';
    view.querySelector('[data-resume]').classList.toggle('hidden', !activeGame);
    view.querySelectorAll('[data-seek],[data-room]').forEach((b) => { b.disabled = !net.connected || mode !== 'idle'; });
    if (mode === 'seeking') {
      area.innerHTML = `<div class="searching"><span class="spinner"></span><div><b>Ищем соперника · ${esc(tcLabel(st.tc))}</b><span class="seek-time">0:00</span></div>
        <button class="btn ghost" data-cancel>Отмена</button></div>`;
    } else if (mode === 'room' && room) {
      const link = `${location.origin}${location.pathname}?room=${room.code}`;
      area.innerHTML = `<div class="room-box"><b>Отправьте ссылку другу · ${esc(tcLabel(room.tc))}</b>
        <div class="link-row"><input readonly value="${esc(link)}"><button class="btn primary small" data-copy>Копировать</button></div>
        <div class="searching small"><span class="spinner"></span><span>Ждём, пока друг откроет ссылку… Код: <b>${room.code}</b></span>
        <button class="btn ghost small" data-cancel>Отмена</button></div></div>`;
    } else {
      const cat = catOf(st.tc);
      area.innerHTML = `<div class="seek-idle">
        <div class="si-icon">${CAT_ICON[cat]}</div>
        <div><b>${esc(tcLabel(st.tc))}</b><span>${st.rated ? `Рейтинговая · ваш рейтинг ★ ${net.rating(cat)}` : 'Товарищеская — рейтинг не меняется'}</span></div>
      </div>`;
    }
    area.querySelector('[data-cancel]')?.addEventListener('click', () => { net.send('cancel'); mode = 'idle'; drawArea(); });
    area.querySelector('[data-copy]')?.addEventListener('click', (e) => {
      const inp = area.querySelector('.link-row input'); inp.select();
      navigator.clipboard?.writeText(inp.value).then(() => { e.target.textContent = 'Скопировано ✓'; });
    });
  }

  view.querySelector('[data-seek]').addEventListener('click', () => net.send('seek', { tc: st.tc, rated: st.rated }));
  view.querySelector('[data-room]').addEventListener('click', () => net.send('createRoom', { tc: st.tc }));
  view.querySelector('[data-go]').addEventListener('click', () => go('tourneys'));
  view.querySelector('[data-resume]').addEventListener('click', () => (activeGame.kind === 'nardy' ? go('nardyGame', { mode: 'online', game: activeGame }) : go('onlineGame', activeGame)));

  const onReady = () => {
    net.send('leaderboard', { cat: 'blitz' });
    if (pendingJoin) { net.send('joinRoom', { code: pendingJoin }); pendingJoin = null; }
    if (arg.seek && mode === 'idle') { net.send('seek', { tc: st.tc, rated: st.rated }); arg.seek = null; }
  };
  subs.push(net.on('seeking', (m) => { if (m.kind === 'nardy') return; mode = 'seeking'; seekStart = Date.now(); drawArea(); }));
  subs.push(net.on('room', (m) => { if (m.kind === 'nardy') return; mode = 'room'; room = m; drawArea(); }));
  subs.push(net.on('cancelled', () => { mode = 'idle'; drawArea(); }));
  subs.push(net.on('leaderboard', (m) => { onlineCount = m.online; view.querySelector('.oc').textContent = onlineCount; }));
  subs.push(net.on('me', () => { if (mode === 'idle') { drawArea(); onReady(); } }));
  subs.push(net.on('status', () => { if (!net.connected) mode = 'idle'; drawArea(); }));
  subs.push(net.on('error', (m) => { mode = 'idle'; drawArea(); area.insertAdjacentHTML('afterbegin', `<div class="net-warn">${esc(m.msg)}</div>`); }));
  const timer = setInterval(() => {
    const el = view.querySelector('.seek-time');
    if (el) { const s = Math.floor((Date.now() - seekStart) / 1000); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  }, 500);
  setCleanup(() => { subs.forEach((u) => u()); clearInterval(timer); if (mode !== 'idle') net.send('cancel'); });
  drawArea();
  if (net.connected && net.me) onReady();
}

// ───────────────────────────── Онлайн-партия ─────────────────────────────
export function renderOnlineGame(gs) {
  if (!gs) { go('online'); return; }
  const cat = gs.cat || catOf(gs.tc);
  const myId = net.identity().id;
  const color = gs.white.id === myId ? 'w' : 'b';
  const oppColor = color === 'w' ? 'b' : 'w';
  const opp = color === 'w' ? gs.black : gs.white;
  const me = color === 'w' ? gs.white : gs.black;
  const chess = new Chess();
  let moves = [];
  let clock = { ...gs.clock }; let clockTs = Date.now();
  let over = gs.status !== 'active';
  const subs = [];

  view.innerHTML = `
  <main class="game">
    <section class="play-area">
      <div class="player-strip top">
        <img src="${playerAvatarUrl(opp.name)}" alt="">
        <div class="ps-info"><b>${esc(opp.name)}</b><span>★ ${opp.ratings?.[cat] ?? ''}</span></div>
        <div class="caps" data-caps="opp"></div>
        <span class="opp-net hidden">нет связи…</span>
        <div class="clock" data-clock="${oppColor}"></div>
      </div>
      <div class="board-wrap"><div id="board"></div></div>
      <div class="player-strip bottom">
        <img src="${playerAvatarUrl(me.name)}" alt="">
        <div class="ps-info"><b>${esc(me.name)} (вы)</b><span>★ ${me.ratings?.[cat] ?? ''}</span></div>
        <div class="caps" data-caps="me"></div>
        <div class="clock" data-clock="${color}"></div>
      </div>
    </section>
    <aside class="side">
      <div class="side-card">
        <div class="status-line"></div>
        <div class="draw-bar hidden"></div>
        <ol class="movelist"></ol>
        <div class="game-btns">
          <button class="btn ghost" data-act="draw">½ Ничья</button>
          <button class="btn ghost" data-act="flip">⇅ Перевернуть</button>
          <button class="btn danger" data-act="resign">⚑ Сдаться</button>
        </div>
        <p class="tc-note">${gs.tourneyId ? '🏆 Турнирная партия' : 'Онлайн'} · ${esc(tcLabel(gs.tc))} · ${gs.rated === false ? 'товарищеская' : 'рейтинговая'}</p>
      </div>
    </aside>
  </main>`;

  const board = new Board(view.querySelector('#board'), {
    orientation: color,
    getMoves: (sq) => chess.moves({ square: sq, verbose: true }),
    onMove: (from, to, promotion) => myMove(from, to, promotion),
  });
  const statusEl = view.querySelector('.status-line');
  const listEl = view.querySelector('.movelist');
  const drawBar = view.querySelector('.draw-bar');

  function load(list) {
    chess.reset(); moves = [];
    for (const u of list) { chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); moves.push(u); }
  }

  function checkSq() {
    if (!chess.inCheck()) return null;
    for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === chess.turn()) return p.square;
    return null;
  }

  function refresh(animate = true) {
    const h = chess.history({ verbose: true });
    const last = h[h.length - 1];
    board.setPosition(chess.board(), { lastMove: last ? { from: last.from, to: last.to } : null, check: checkSq(), animate });
    let html = '';
    for (let i = 0; i < h.length; i += 2) {
      html += `<li><span class="mn">${i / 2 + 1}.</span><span class="${i === h.length - 1 ? 'cur' : ''}">${h[i].san}</span><span class="${i + 1 === h.length - 1 ? 'cur' : ''}">${h[i + 1]?.san || ''}</span></li>`;
    }
    listEl.innerHTML = html || '<li class="empty">Партия началась. Белые ходят первыми.</li>';
    listEl.scrollTop = listEl.scrollHeight;
    const capOpp = capturedHtml(chess, color); const capMe = capturedHtml(chess, oppColor);
    const diff = capMe.value - capOpp.value;
    view.querySelector('[data-caps="opp"]').innerHTML = capOpp.html + (diff < 0 ? `<em>+${-diff}</em>` : '');
    view.querySelector('[data-caps="me"]').innerHTML = capMe.html + (diff > 0 ? `<em>+${diff}</em>` : '');
    if (!over) {
      statusEl.innerHTML = chess.turn() === color
        ? `<span class="dot-on"></span>Ваш ход${chess.inCheck() ? ' — <b>шах!</b>' : ''}`
        : `<span class="dot-off"></span>Ход соперника…`;
    }
    view.querySelector('[data-act="resign"]').textContent = moves.length < 2 && !over ? '✕ Отменить партию' : '⚑ Сдаться';
    board.setInteractive(!over && chess.turn() === color ? color : null);
    renderClocks();
  }

  function renderClocks() {
    for (const c of ['w', 'b']) {
      let ms = clock[c];
      const running = !over && moves.length >= 2 && chess.turn() === c;
      if (running) ms -= Date.now() - clockTs;
      const el = view.querySelector(`[data-clock="${c}"]`);
      if (!el) continue;
      el.textContent = fmtClock(ms);
      el.classList.toggle('run', running);
      el.classList.toggle('low', ms < 20000);
    }
  }

  function sound(m) {
    if (chess.inCheck()) sfx.check(); else if (m.captured) sfx.capture(); else sfx.move();
  }

  function myMove(from, to, promotion) {
    if (over || chess.turn() !== color) return;
    let m;
    try { m = chess.move({ from, to, promotion }); } catch { refresh(); return; }
    moves.push(m.lan);
    sound(m);
    refresh();
    net.send('move', { gameId: gs.id, uci: m.lan });
  }

  subs.push(net.on('move', (msg) => {
    if (msg.gameId !== gs.id) return;
    clock = msg.clock; clockTs = Date.now();
    if (msg.ply > moves.length) {
      try {
        const m = chess.move({ from: msg.uci.slice(0, 2), to: msg.uci.slice(2, 4), promotion: msg.uci[4] });
        moves.push(m.lan); sound(m);
      } catch { /* рассинхрон — дождёмся полного состояния */ }
    }
    refresh();
  }));
  subs.push(net.on('game', (msg) => {
    if (msg.game.id !== gs.id) return;
    load(msg.game.moves); clock = msg.game.clock; clockTs = Date.now();
    refresh(false);
  }));
  subs.push(net.on('drawOffer', (msg) => {
    if (msg.gameId !== gs.id) return;
    if (!msg.from) { drawBar.classList.add('hidden'); return; }
    drawBar.classList.remove('hidden');
    if (msg.from === color) drawBar.innerHTML = '<span>Вы предложили ничью. Ждём ответа…</span>';
    else {
      drawBar.innerHTML = '<span>Соперник предлагает ничью</span><button class="btn primary small" data-dr="yes">Принять</button><button class="btn ghost small" data-dr="no">Отклонить</button>';
      drawBar.querySelector('[data-dr="yes"]').onclick = () => net.send('draw', { gameId: gs.id });
      drawBar.querySelector('[data-dr="no"]').onclick = () => net.send('declineDraw', { gameId: gs.id });
    }
  }));
  subs.push(net.on('oppStatus', (msg) => {
    view.querySelector('.opp-net').classList.toggle('hidden', msg.connected);
    if (!msg.connected) view.querySelector('.opp-net').textContent = 'соперник отключился — ждём 60 с';
  }));
  subs.push(net.on('over', (msg) => {
    if (msg.game.id !== gs.id) return;
    over = true; clock = msg.game.clock;
    load(msg.game.moves);
    drawBar.classList.add('hidden');
    refresh(false);
    finish(msg.game);
  }));

  function finish(g) {
    const res = g.result;
    const youWin = (res === '1-0' && color === 'w') || (res === '0-1' && color === 'b');
    const draw = res === '1/2-1/2';
    const delta = g.delta?.[color] ?? 0;
    const aborted = moves.length < 2;
    const title = aborted ? 'Партия отменена' : youWin ? 'Победа!' : draw ? 'Ничья' : 'Поражение';
    statusEl.innerHTML = `<span class="dot-${youWin ? 'on' : 'off'}"></span>${aborted ? 'Отменена' : youWin ? 'Победа' : draw ? 'Ничья' : 'Поражение'} · ${esc(g.reason)}`;
    (youWin ? sfx.end : aborted ? sfx.move : sfx.lose)();
    if (moves.length >= 2) {
      markPlayedToday();
      store.saveGame({
        id: g.id, online: { name: opp.name, rating: opp.ratings?.[cat] }, color, moves, result: res, reason: g.reason, tc: g.tc,
        date: Date.now(), outcome: youWin ? 'win' : draw ? 'draw' : 'loss',
      });
    }
    const m = document.createElement('div');
    m.className = 'modal-back';
    m.innerHTML = `<div class="modal ${youWin ? 'win' : draw || aborted ? 'draw' : 'loss'}">
      <img class="modal-ava" src="${playerAvatarUrl(opp.name)}" alt="">
      <h2>${title}</h2>
      <p class="modal-reason">${esc(g.reason)} · против ${esc(opp.name)}</p>
      ${aborted ? '<p class="modal-delta">Рейтинг не изменился</p>' : g.rated === false ? '<p class="modal-delta">Товарищеская — без рейтинга</p>' : `<p class="modal-delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${CAT_LABEL[cat]}: ${delta > 0 ? '+' : ''}${delta} → ★ ${g.after?.[color] ?? ''}</p>`}
      <div class="modal-btns">
        ${moves.length >= 2 ? '<button class="btn primary big" data-m="review">Разбор партии — бесплатно</button>' : ''}
        <div class="row">
          <button class="btn ghost" data-m="again">${g.tourneyId ? 'В турнир' : 'Новая игра'}</button>
          <button class="btn ghost" data-m="lobby">С ботами</button>
        </div>
        <button class="btn link" data-m="close">Посмотреть доску</button>
      </div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-m]')?.dataset.m;
      if (!a && e.target !== m) return;
      m.remove();
      if (a === 'review') go('review', g.id);
      else if (a === 'again') go(g.tourneyId ? 'tourneys' : 'online');
      else if (a === 'lobby') go('bots');
    });
    const prev = cleanup;
    cleanup = () => { m.remove(); prev(); };
    setCleanup(cleanup);
  }

  view.querySelector('[data-act="flip"]').addEventListener('click', () => board.flip());
  view.querySelector('[data-act="draw"]').addEventListener('click', () => { if (!over) net.send('draw', { gameId: gs.id }); });
  view.querySelector('[data-act="resign"]').addEventListener('click', (e) => {
    if (over) { go('online'); return; }
    const btn = e.currentTarget;
    if (moves.length < 2 || btn.dataset.confirm) { net.send('resign', { gameId: gs.id }); return; }
    btn.dataset.confirm = '1'; btn.textContent = 'Точно сдаться?';
    setTimeout(() => { if (!over) { delete btn.dataset.confirm; refresh(false); } }, 3000);
  });

  const timer = setInterval(() => {
    renderClocks();
  }, 100);
  let cleanup = () => { subs.forEach((u) => u()); clearInterval(timer); };
  setCleanup(cleanup);

  load(gs.moves);
  refresh(false);
  if (over) finish(gs);
}
