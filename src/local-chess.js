// Шахматы вдвоём на одном устройстве: без рейтинга, с отменой хода и необязательным поворотом доски.
import { Chess } from 'chess.js';
import { Board } from './board.js';
import { store } from './storage.js';
import { sfx } from './sound.js';
import { playerAvatarUrl } from './avatars.js';
import { view, go, esc, setCleanup, capturedHtml, checkSquare, fmtClock, TCS, tcLabel } from './ui.js';

export function renderLocalChess(arg = {}) {
  const tc = arg.tc || 'none';
  const timed = tc !== 'none' && TCS[tc];
  const [baseSec, inc] = timed ? TCS[tc] : [0, 0];
  let rotate = arg.rotate ?? store.get('localRotate', false);
  const chess = new Chess();
  const g = { id: `l${Date.now()}`, moves: [], over: false, clock: { w: baseSec * 1000, b: baseSec * 1000 }, lastTs: Date.now(), date: Date.now() };
  const NAMES = { w: 'Игрок 1 (белые)', b: 'Игрок 2 (чёрные)' };

  view.innerHTML = `
  <main class="game">
    <section class="play-area">
      <div class="player-strip top" data-strip="top"></div>
      <div class="board-wrap"><div id="board"></div></div>
      <div class="player-strip bottom" data-strip="bottom"></div>
    </section>
    <aside class="side">
      <div class="side-card">
        <div class="game-meta"><span class="pill">👥 Вдвоём на одном устройстве</span><span class="pill">${timed ? esc(tcLabel(tc)) : 'Без часов'}</span></div>
        <div class="status-line"></div>
        <label class="toggle-row small"><span>Поворачивать доску к игроку</span><input type="checkbox" class="rotate-toggle" ${rotate ? 'checked' : ''}><i class="switch"></i></label>
        <ol class="movelist"></ol>
        <div class="game-btns">
          <button class="btn ghost" data-act="undo">↶ Ход назад</button>
          <button class="btn ghost" data-act="flip">⇅ Перевернуть</button>
          <button class="btn danger" data-act="end">✕ Закончить</button>
        </div>
      </div>
    </aside>
  </main>`;

  const board = new Board(view.querySelector('#board'), {
    orientation: 'w',
    getMoves: (sq) => chess.moves({ square: sq, verbose: true }),
    onMove: (from, to, promotion) => onMove(from, to, promotion),
  });
  const statusEl = view.querySelector('.status-line');
  const listEl = view.querySelector('.movelist');

  const remaining = (c) => {
    let ms = g.clock[c];
    if (timed && !g.over && g.moves.length >= 2 && chess.turn() === c) ms -= Date.now() - g.lastTs;
    return ms;
  };
  function strips() {
    const bottom = board.orientation; const top = bottom === 'w' ? 'b' : 'w';
    const cap = { w: capturedHtml(chess, 'b'), b: capturedHtml(chess, 'w') };
    for (const [c, pos] of [[top, 'top'], [bottom, 'bottom']]) {
      view.querySelector(`[data-strip="${pos}"]`).innerHTML = `
        <img src="${playerAvatarUrl(NAMES[c])}" alt=""><div class="ps-info"><b>${NAMES[c]}</b><span>${c === 'w' ? 'Белые' : 'Чёрные'}</span></div>
        <div class="caps">${cap[c].html}</div>
        <span class="turn-dot ${!g.over && chess.turn() === c ? 'on' : ''}">${!g.over && chess.turn() === c ? 'Ходит' : ''}</span>
        ${timed ? `<div class="clock" data-clock="${c}"></div>` : ''}`;
    }
    renderClocks();
  }
  function renderClocks() {
    if (!timed) return;
    for (const c of ['w', 'b']) {
      const el = view.querySelector(`[data-clock="${c}"]`);
      if (!el) continue;
      const ms = remaining(c);
      el.textContent = fmtClock(ms);
      el.classList.toggle('run', !g.over && g.moves.length >= 2 && chess.turn() === c);
      el.classList.toggle('low', ms < 20000);
    }
    if (!g.over && g.moves.length >= 2 && remaining(chess.turn()) <= 0) {
      const c = chess.turn(); g.clock[c] = 0;
      finish(c === 'w' ? '0-1' : '1-0', 'Время вышло');
    }
  }

  function refresh(last, animate = true) {
    if (rotate && !g.over && board.orientation !== chess.turn()) board.setOrientation(chess.turn());
    board.setPosition(chess.board(), { lastMove: last, check: checkSquare(chess), animate });
    const hist = chess.history();
    let html = '';
    for (let i = 0; i < hist.length; i += 2) html += `<li><span class="mn">${i / 2 + 1}.</span><span>${hist[i]}</span><span>${hist[i + 1] || ''}</span></li>`;
    listEl.innerHTML = html || '<li class="empty">Белые начинают</li>';
    listEl.scrollTop = listEl.scrollHeight;
    if (!g.over) statusEl.innerHTML = `<span class="dot-on"></span>Ход: <b>${NAMES[chess.turn()]}</b>${chess.inCheck() ? ' — <b>шах!</b>' : ''}`;
    board.setInteractive(g.over ? null : chess.turn());
    strips();
  }

  function onMove(from, to, promotion) {
    if (g.over) return;
    let m;
    try { m = chess.move({ from, to, promotion }); } catch { refresh(null); return; }
    const now = Date.now();
    if (timed && g.moves.length >= 2) g.clock[m.color] = g.clock[m.color] - (now - g.lastTs) + inc * 1000;
    g.lastTs = now;
    g.moves.push(m.lan);
    if (chess.inCheck()) sfx.check(); else if (m.captured) sfx.capture(); else sfx.move();
    refresh({ from: m.from, to: m.to });
    if (chess.isCheckmate()) finish(chess.turn() === 'w' ? '0-1' : '1-0', 'Мат');
    else if (chess.isStalemate()) finish('1/2-1/2', 'Пат');
    else if (chess.isInsufficientMaterial()) finish('1/2-1/2', 'Недостаточно материала');
    else if (chess.isThreefoldRepetition()) finish('1/2-1/2', 'Троекратное повторение');
    else if (chess.isDrawByFiftyMoves()) finish('1/2-1/2', 'Правило 50 ходов');
  }

  function finish(result, reason) {
    if (g.over) return;
    g.over = true;
    const winner = result === '1-0' ? 'w' : result === '0-1' ? 'b' : null;
    if (g.moves.length >= 2) {
      store.saveGame({ id: g.id, local: true, color: 'w', moves: g.moves, result, reason, date: g.date, tc, outcome: 'local' });
    }
    statusEl.innerHTML = `<span class="dot-on"></span>${winner ? `Победа: <b>${NAMES[winner]}</b>` : '<b>Ничья</b>'} · ${esc(reason)}`;
    board.setInteractive(null);
    sfx.end();
    strips();
    const m = document.createElement('div');
    m.className = 'modal-back';
    m.innerHTML = `<div class="modal ${winner ? 'win' : 'draw'}">
      <h2>${winner ? `Победили ${winner === 'w' ? 'белые' : 'чёрные'}!` : 'Ничья'}</h2>
      <p class="modal-reason">${esc(reason)} · ходов: ${Math.ceil(chess.history().length / 2)}</p>
      <div class="modal-btns">
        ${g.moves.length >= 2 ? '<button class="btn primary big" data-m="review">Разбор партии — бесплатно</button>' : ''}
        <div class="row"><button class="btn ghost" data-m="again">Ещё партию</button><button class="btn ghost" data-m="bots">К ботам</button></div>
        <button class="btn link" data-m="close">Посмотреть доску</button>
      </div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-m]')?.dataset.m;
      if (!a && e.target !== m) return;
      m.remove();
      if (a === 'review') go('review', g.id);
      else if (a === 'again') go('localChess', { tc, rotate });
      else if (a === 'bots') go('bots');
    });
  }

  view.querySelector('.rotate-toggle').addEventListener('change', (e) => { rotate = e.target.checked; store.set('localRotate', rotate); refresh(null, false); });
  view.querySelector('[data-act="flip"]').addEventListener('click', () => { board.flip(); strips(); });
  view.querySelector('[data-act="undo"]').addEventListener('click', () => {
    if (g.over || !chess.history().length) return;
    chess.undo(); g.moves.pop();
    const h = chess.history({ verbose: true }); const l = h[h.length - 1];
    refresh(l ? { from: l.from, to: l.to } : null);
  });
  view.querySelector('[data-act="end"]').addEventListener('click', (e) => {
    if (g.over || g.moves.length < 2) { go('bots'); return; }
    const btn = e.currentTarget;
    if (btn.dataset.confirm) { finish('1/2-1/2', 'Партия остановлена'); return; }
    btn.dataset.confirm = '1'; btn.textContent = 'Точно закончить?';
    setTimeout(() => { if (!g.over) { delete btn.dataset.confirm; btn.textContent = '✕ Закончить'; } }, 3000);
  });

  const timer = setInterval(renderClocks, 100);
  setCleanup(() => clearInterval(timer));
  refresh(null, false);
}
