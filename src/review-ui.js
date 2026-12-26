// Экран разбора партии.
import { Chess } from 'chess.js';
import { Board } from './board.js';
import { getBot, getCoach } from './bots.js';
import { playerAvatarUrl } from './avatars.js';
import { pieceUrl } from './pieces.js';
import { analyseGame, CLASSES, CLASS_ORDER, formatEval, winPercent, estimateRating } from './review.js';
import { store } from './storage.js';
import { sfx } from './sound.js';
import { view, header, bindHeader, go, esc, sleep, engines, setCleanup } from './ui.js';

// Соперник для истории/разбора: бот, тренер или живой игрок
export function opponentOf(game) {
  if (game.online) {
    return { id: 'online', name: game.online.name, title: `Онлайн · ${game.online.rating}`, elo: game.online.rating, avatarUrl: playerAvatarUrl(game.online.name), online: true };
  }
  if (game.local) return { id: 'local', name: 'Игрок 2 (вдвоём)', title: 'Партия вдвоём на одном устройстве', elo: 0, avatarUrl: playerAvatarUrl('Игрок 2'), local: true };
  if (game.coachId) return getCoach(game.coachId);
  return getBot(game.botId);
}

export async function renderReview(gameId) {
  const game = store.getGame(gameId);
  if (!game) { go('history'); return; }
  const bot = opponentOf(game);
  const you = game.color;
  const names = { [you]: 'Вы', [you === 'w' ? 'b' : 'w']: bot.name };
  const chess = new Chess();
  const fens = [chess.fen()];
  const hist = [];
  for (const u of game.moves) {
    const m = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    hist.push(m); fens.push(chess.fen());
  }
  let ply = hist.length;
  let analysis = game.analysis?.version === 3 ? game.analysis : null;
  let alive = true;
  setCleanup(() => { alive = false; document.removeEventListener('keydown', onKey); });

  const youWin = game.outcome === 'win';
  view.innerHTML = `${header('history')}
  <main class="review">
    <section class="play-area">
      <div class="player-strip top">
        ${you === 'w' ? `<img src="${bot.avatarUrl}" alt="">` : `<div class="you-ava" style="background-image:${pieceUrl('w', 'k')}"></div>`}
        <div class="ps-info"><b>${esc(names.b === 'Вы' ? 'Вы' : names.b)}</b><span>Чёрные</span></div>
        <div class="acc-chip" data-acc="b"></div>
      </div>
      <div class="board-row">
        <div class="evalbar"><div class="eval-fill"></div><span class="eval-num"></span></div>
        <div class="board-wrap"><div id="board"></div></div>
      </div>
      <div class="player-strip bottom">
        ${you === 'w' ? `<div class="you-ava" style="background-image:${pieceUrl('w', 'k')}"></div>` : `<img src="${bot.avatarUrl}" alt="">`}
        <div class="ps-info"><b>${esc(names.w)}</b><span>Белые</span></div>
        <div class="acc-chip" data-acc="w"></div>
      </div>
    </section>
    <aside class="side">
      <div class="side-card review-card">
        <div class="review-head">
          <h2>Разбор партии</h2>
          <div class="head-right">
            <span class="result-pill ${game.outcome}">${game.outcome === 'local' ? `Вдвоём · ${game.result === '1-0' ? 'победа белых' : game.result === '0-1' ? 'победа чёрных' : 'ничья'}` : game.outcome === 'win' ? 'Победа' : game.outcome === 'draw' ? 'Ничья' : 'Поражение'} · ${esc(game.reason)}</span>
            <button class="icon-btn sm" data-act="rematch" title="Реванш с ${esc(bot.name)}" aria-label="Реванш">↻</button>
            <button class="icon-btn sm" data-act="copy" title="Скопировать PGN" aria-label="Скопировать PGN">⧉</button>
          </div>
        </div>
        <div class="review-body"></div>
      </div>
    </aside>
  </main>`;
  bindHeader();
  // ориентация: снизу — ваш цвет
  const board = new Board(view.querySelector('#board'), { orientation: you, getMoves: () => [], onMove: () => {} });
  board.setInteractive(null);
  // в верхней полосе всегда соперник по ориентации
  const top = view.querySelector('.player-strip.top');
  const bottom = view.querySelector('.player-strip.bottom');
  const fillStrip = (el, c) => {
    const isYou = c === you;
    el.innerHTML = `${isYou ? `<div class="you-ava" style="background-image:${pieceUrl(c, 'k')}"></div>` : `<img src="${bot.avatarUrl}" alt="">`}
      <div class="ps-info"><b>${esc(isYou ? 'Вы' : bot.name)}</b><span>${c === 'w' ? 'Белые' : 'Чёрные'}</span></div>
      <div class="acc-chip" data-acc="${c}"></div>`;
  };
  fillStrip(top, you === 'w' ? 'b' : 'w');
  fillStrip(bottom, you);

  const body = view.querySelector('.review-body');

  if (!analysis) {
    body.innerHTML = `<div class="analysing">
      <div class="an-title">Stockfish анализирует каждый ход…</div>
      <div class="progress"><div></div></div>
      <div class="an-sub">0 / ${fens.length}</div>
      <p class="an-note">Глубокий анализ: оценка каждой позиции, лучшие ходы и упущенные возможности.</p>
    </div>`;
    showPly();
    try {
      analysis = await analyseGame(engines.review(), game.moves, {
        depth: 17,
        onProgress: (d, t) => {
          if (!alive) return;
          body.querySelector('.progress div').style.width = `${(d / t) * 100}%`;
          body.querySelector('.an-sub').textContent = `${d} / ${t}`;
        },
      });
    } catch (e) {
      console.error(e);
      body.innerHTML = '<p class="an-note">Не удалось выполнить анализ. Обновите страницу и попробуйте снова.</p>';
      return;
    }
    if (!alive) return;
    game.analysis = analysis;
    store.saveGame(game);
    ply = 0;
  }
  renderAnalysis();

  function renderAnalysis() {
    const a = analysis;
    const opp = you === 'w' ? 'b' : 'w';
    for (const c of ['w', 'b']) {
      view.querySelector(`[data-acc="${c}"]`).textContent = `${a.accuracy[c].toFixed(1)}%`;
    }
    const keyMoments = a.moves.filter((m) => m.color === you && ['blunder', 'mistake', 'miss'].includes(m.cls));
    body.innerHTML = `
      <div class="acc-row">
        <div class="acc-box you"><span>Ваша точность</span><b>${a.accuracy[you].toFixed(1)}</b><em>≈ рейтинг партии ${estimateRating(a.accuracy[you])}</em></div>
        <div class="acc-box"><span>${esc(bot.name)}</span><b>${a.accuracy[opp].toFixed(1)}</b><em>≈ ${estimateRating(a.accuracy[opp])}</em></div>
      </div>
      <div class="graph"></div>
      <div class="coach"></div>
      <div class="nav-btns">
        <button class="btn ghost" data-nav-ply="first" aria-label="В начало">⏮</button>
        <button class="btn ghost" data-nav-ply="prev" aria-label="Назад">◀</button>
        <button class="btn primary" data-nav-ply="next" aria-label="Вперёд">Дальше ▶</button>
        <button class="btn ghost" data-nav-ply="last" aria-label="В конец">⏭</button>
      </div>
      ${keyMoments.length ? `<div class="key-moments"><span>Ключевые моменты:</span>${keyMoments.slice(0, 8).map((m) => `<button data-goto="${m.ply}" style="--c:${CLASSES[m.cls].color}">${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${esc(m.san)} ${CLASSES[m.cls].symbol}</button>`).join('')}</div>` : ''}
      <details class="counts">
        <summary>Оценка ходов</summary>
        <table>
          <thead><tr><th></th><th>Вы</th><th>${esc(bot.name)}</th></tr></thead>
          <tbody>${CLASS_ORDER.map((k) => `<tr><td><span class="cls-ico" style="background:${CLASSES[k].color}">${CLASSES[k].symbol}</span>${CLASSES[k].short}</td><td>${a.counts[you][k]}</td><td>${a.counts[opp][k]}</td></tr>`).join('')}</tbody>
        </table>
      </details>
      <ol class="movelist review-moves">${movesListHtml()}</ol>
`;
    body.querySelector('.graph').innerHTML = graphSvg();
    body.querySelectorAll('[data-nav-ply]').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.navPly;
      ply = t === 'first' ? 0 : t === 'last' ? hist.length : t === 'prev' ? Math.max(0, ply - 1) : Math.min(hist.length, ply + 1);
      showPly();
    }));
    body.addEventListener('click', (e) => {
      const gt = e.target.closest('[data-goto]');
      if (gt) { ply = +gt.dataset.goto; showPly(); }
    });
    body.querySelector('.graph svg').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      ply = Math.round(((e.clientX - r.left) / r.width) * hist.length);
      showPly();
    });
    view.querySelector('[data-act="rematch"]').addEventListener('click', () => (bot.local ? go('localChess', { tc: game.tc || 'none' }) : bot.online ? go('online') : go('game', bot.coach ? { coachId: bot.id, color: you, tc: 'none' } : { botId: bot.id, color: you, tc: game.tc || 'none', rated: false })));
    view.querySelector('[data-act="copy"]').addEventListener('click', (e) => {
      const c = new Chess();
      c.setHeader('White', you === 'w' ? 'Игрок' : bot.name);
      c.setHeader('Black', you === 'b' ? 'Игрок' : bot.name);
      c.setHeader('Result', game.result);
      game.moves.forEach((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }));
      navigator.clipboard?.writeText(c.pgn()).then(() => { e.target.textContent = '✓'; e.target.title = 'PGN скопирован'; });
    });
    showPly();
  }

  function movesListHtml() {
    let html = '';
    for (let i = 0; i < hist.length; i += 2) {
      const cell = (j) => {
        if (j >= hist.length) return '<span></span>';
        const m = analysis?.moves[j];
        const c = m ? CLASSES[m.cls] : null;
        return `<span data-goto="${j + 1}" class="rm ${j + 1 === ply ? 'cur' : ''}">${c ? `<i class="cls-ico sm" style="background:${c.color}">${c.symbol}</i>` : ''}${esc(hist[j].san)}</span>`;
      };
      html += `<li><span class="mn">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}</li>`;
    }
    return html;
  }

  function graphSvg() {
    const W = 300; const H = 70; const n = Math.max(1, hist.length);
    const pts = [analysis.startEval, ...analysis.moves].map((m, i) => {
      const cp = m.mateWhite != null ? (m.mateWhite >= 0 ? 10000 : -10000) : m.cpWhite;
      const w = m.mateWhite === 0 ? (i % 2 === 1 ? 100 : 0) : winPercent(cp);
      return [(i / n) * W, H - (w / 100) * H];
    });
    const area = `M0 ${H} ${pts.map((p) => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')} L${W} ${H}Z`;
    const dots = analysis.moves.map((m, i) => (['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(m.cls)
      ? `<circle cx="${pts[i + 1][0]}" cy="${pts[i + 1][1]}" r="3" fill="${CLASSES[m.cls].color}" stroke="#111" stroke-width="1"/>` : '')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="График оценки">
      <rect width="${W}" height="${H}" fill="#2a2522"/>
      <path d="${area}" fill="#ece4d6"/>
      <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#8a7f72" stroke-width="0.6" stroke-dasharray="3 3"/>
      ${dots}
      <line class="cursor" x1="0" y1="0" x2="0" y2="${H}" stroke="#e0a84e" stroke-width="1.6"/>
    </svg>`;
  }

  function showPly() {
    const c = new Chess(fens[ply]);
    let check = null;
    if (c.inCheck()) for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === c.turn()) check = p.square;
    const mv = hist[ply - 1];
    board.setPosition(c.board(), { lastMove: mv ? { from: mv.from, to: mv.to } : null, check, animate: true });
    const a = analysis?.moves[ply - 1];
    if (a) {
      const cls = CLASSES[a.cls];
      board.setBadge({ sq: a.to, color: cls.color, symbol: cls.symbol });
      const arrows = [];
      if (a.bestUci && a.bestUci !== a.lan && !['book', 'best', 'brilliant', 'great'].includes(a.cls)) {
        arrows.push({ from: a.bestUci.slice(0, 2), to: a.bestUci.slice(2, 4), color: 'green' });
      }
      board.setArrows(arrows);
    } else { board.setBadge(null); board.setArrows([]); }
    // шкала оценки
    const ev = ply === 0 ? analysis?.startEval : a;
    const bar = view.querySelector('.evalbar');
    if (ev) {
      const cp = ev.mateWhite != null ? (ev.mateWhite > 0 ? 10000 : ev.mateWhite < 0 ? -10000 : (mv?.color === 'w' ? 10000 : -10000)) : ev.cpWhite;
      const w = winPercent(cp);
      bar.classList.toggle('flip', you === 'b');
      bar.querySelector('.eval-fill').style.height = `${w}%`;
      bar.querySelector('.eval-num').textContent = ev.mateWhite === 0 ? '#' : formatEval(ev.cpWhite, ev.mateWhite);
      bar.classList.toggle('white-adv', w >= 50);
    }
    if (!analysis) return;
    // курсор графика
    const cur = body.querySelector('.graph .cursor');
    if (cur) { const x = (ply / Math.max(1, hist.length)) * 300; cur.setAttribute('x1', x); cur.setAttribute('x2', x); }
    // тренер
    const coach = body.querySelector('.coach');
    if (!a) {
      coach.innerHTML = `<div class="coach-head"><img src="${bot.avatarUrl}" alt=""><b>Тренер</b></div>
        <p>Начальная позиция. Нажимайте «Дальше ▶» или стрелки на клавиатуре — я прокомментирую каждый ход и покажу, где можно было сыграть сильнее.</p>`;
    } else {
      const cls = CLASSES[a.cls];
      const who = a.color === you ? 'Ваш ход' : `Ход соперника (${esc(bot.name)})`;
      const showBest = a.bestUci && a.bestUci !== a.lan && !['book'].includes(a.cls);
      coach.innerHTML = `<div class="coach-head" style="--c:${cls.color}">
          <span class="cls-ico lg" style="background:${cls.color}">${cls.symbol}</span>
          <div><b>${Math.ceil(a.ply / 2)}${a.color === 'w' ? '.' : '…'} ${esc(a.san)} — ${cls.label}</b><span>${who} · оценка ${formatEval(a.cpWhite, a.mateWhite)}</span></div>
        </div>
        <p>${esc(a.comment)}</p>
        ${showBest ? `<div class="coach-actions"><button class="btn small" data-line>▶ Показать лучший вариант</button><span class="best-tag">Лучше: <b>${esc(a.bestSan)}</b></span></div>` : ''}`;
      coach.querySelector('[data-line]')?.addEventListener('click', () => playLine(ply - 1));
    }
    body.querySelectorAll('.review-moves .rm').forEach((s) => s.classList.toggle('cur', +s.dataset.goto === ply));
    body.querySelector('.review-moves .rm.cur')?.scrollIntoView({ block: 'nearest' });
  }

  async function playLine(fromPly) {
    const a = analysis.moves[fromPly];
    const startPly = ply;
    const c = new Chess(fens[fromPly]);
    const pv = [];
    // восстановим главный вариант из текста (UCI неизвестен целиком — пересчитаем движком)
    const res = await engines.review().analyse(fens[fromPly], { depth: 14, multipv: 1, options: { 'UCI_LimitStrength': 'false', 'Skill Level': 20 } });
    pv.push(...(res.lines[0]?.pv || [a.bestUci]).slice(0, 8));
    board.setBadge(null); board.setArrows([]);
    board.setPosition(c.board(), { lastMove: null, animate: false });
    const coach = body.querySelector('.coach');
    const lineEl = document.createElement('div');
    lineEl.className = 'line-play';
    coach.appendChild(lineEl);
    for (const u of pv) {
      if (!alive || ply !== startPly) return;
      await sleep(750);
      let m;
      try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
      board.setPosition(c.board(), { lastMove: { from: m.from, to: m.to } });
      lineEl.textContent += `${lineEl.textContent ? ' ' : 'Вариант: '}${m.san}`;
      sfx.move();
    }
    await sleep(1400);
    if (alive && ply === startPly) showPly();
  }

  function onKey(e) {
    if (e.key === 'ArrowLeft') { ply = Math.max(0, ply - 1); showPly(); e.preventDefault(); }
    if (e.key === 'ArrowRight') { ply = Math.min(hist.length, ply + 1); showPly(); e.preventDefault(); }
  }
  document.addEventListener('keydown', onKey);
}

