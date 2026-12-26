// Партия с ботом или тренером: часы, рейтинг по режиму, подсказки и оценка ходов тренером.
import { Chess } from 'chess.js';
import { Board } from './board.js';
import { getBot, getCoach, chooseBotMove } from './bots.js';
import { trophySvg, svgUrl, playerAvatarUrl } from './avatars.js';
import { PIECE_NAMES } from './pieces.js';
import { winPercent, formatEval } from './review.js';
import { store } from './storage.js';
import { sfx } from './sound.js';
import { net } from './net.js';
import {
  view, go, esc, sleep, engines, setCleanup, capturedHtml, checkSquare, fmtClock, TCS, catOf, tcLabel, CAT_LABEL, markPlayedToday,
} from './ui.js';

const INSTR = { p: 'пешкой', n: 'конём', b: 'слоном', r: 'ладьёй', q: 'ферзём', k: 'королём' };
const COACH_OPTS = { 'UCI_LimitStrength': 'false', 'Skill Level': 20 };

const toMover = (score, sign = 1) => {
  if (!score) return 0;
  const cp = score.mate != null ? (score.mate > 0 ? 10000 - score.mate : -10000 - score.mate) : score.cp;
  return cp * sign;
};
const uciMove = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export function renderGame({ botId, coachId, color, tc = 'none', rated = true }) {
  const isCoach = !!coachId;
  const bot = isCoach ? getCoach(coachId) : getBot(botId);
  if (isCoach) rated = false;
  const chess = new Chess();
  const timed = tc !== 'none' && TCS[tc];
  const cat = timed ? catOf(tc) : 'rapid';
  const [base, inc] = timed ? TCS[tc] : [0, 0];
  const g = {
    id: `g${Date.now()}`, moves: [], date: Date.now(), over: false, token: 1, thinking: false,
    clock: { w: base * 1000, b: base * 1000 }, lastTs: Date.now(),
  };
  const botColor = color === 'w' ? 'b' : 'w';
  const myName = net.name();
  let ratingBefore = 0;

  view.innerHTML = `
  <main class="game">
    <section class="play-area">
      <div class="player-strip top">
        <img src="${bot.avatarUrl}" alt="">
        <div class="ps-info"><b>${esc(bot.name)}</b><span>${esc(bot.title)} · ${bot.elo}</span></div>
        <div class="caps" data-caps="bot"></div>
        <div class="thinking hidden"><span></span><span></span><span></span></div>
        ${timed ? `<div class="clock" data-clock="${botColor}"></div>` : ''}
      </div>
      <div class="board-wrap"><div id="board"></div></div>
      <div class="player-strip bottom">
        <img src="${playerAvatarUrl(myName)}" alt="">
        <div class="ps-info"><b>${esc(myName)}</b><span>${color === 'w' ? 'Белые' : 'Чёрные'} · ★ ${net.rating(cat)}</span></div>
        <div class="caps" data-caps="you"></div>
        ${timed ? `<div class="clock" data-clock="${color}"></div>` : ''}
      </div>
    </section>
    <aside class="side">
      <div class="side-card">
        <div class="game-meta"><span class="pill">${timed ? esc(tcLabel(tc)) : 'Без часов'}</span><span class="pill ${rated ? 'accent' : ''}">${isCoach ? 'Урок с тренером' : rated ? 'Рейтинговая' : 'Товарищеская'}</span></div>
        ${isCoach ? `<div class="coach-box">
          <div class="coach-head"><img src="${bot.avatarUrl}" alt=""><div><b>${esc(bot.name)}</b><span>${esc(bot.level)} уровень</span></div>
            <button class="hint-btn" title="Совет тренера" aria-label="Совет тренера">💡</button></div>
          <div class="coach-say">${esc(bot.hello)}</div>
          <label class="toggle-row small"><span>Оценивать мои ходы</span><input type="checkbox" class="eval-toggle" checked><i class="switch"></i></label>
        </div>` : `<div class="bot-say">${esc(bot.hello)}</div>`}
        <div class="status-line"></div>
        <ol class="movelist"></ol>
        <div class="game-btns">
          <button class="btn ghost" data-act="undo" ${rated ? 'disabled title="В рейтинговой партии ходы не отменяются"' : ''}>↶ Ход назад</button>
          <button class="btn ghost" data-act="flip">⇅ Перевернуть</button>
          <button class="btn danger" data-act="resign">⚑ Сдаться</button>
        </div>
      </div>
    </aside>
  </main>`;

  const board = new Board(view.querySelector('#board'), {
    orientation: color,
    getMoves: (sq) => chess.moves({ square: sq, verbose: true }),
    onMove: (from, to, promotion) => playerMove(from, to, promotion),
  });
  const statusEl = view.querySelector('.status-line');
  const listEl = view.querySelector('.movelist');
  const sayEl = view.querySelector(isCoach ? '.coach-say' : '.bot-say');
  const thinkEl = view.querySelector('.thinking');

  const say = (html) => { sayEl.innerHTML = html; sayEl.classList.remove('pop'); void sayEl.offsetWidth; sayEl.classList.add('pop'); };
  const lastMoveOf = () => { const h = chess.history({ verbose: true }); const m = h[h.length - 1]; return m ? { from: m.from, to: m.to } : null; };

  function remaining(c) {
    let ms = g.clock[c];
    if (timed && !g.over && g.moves.length >= 2 && chess.turn() === c) ms -= Date.now() - g.lastTs;
    return ms;
  }
  function renderClocks() {
    if (!timed) return;
    for (const c of ['w', 'b']) {
      const el = view.querySelector(`[data-clock="${c}"]`);
      if (!el) continue;
      const ms = remaining(c);
      const run = !g.over && g.moves.length >= 2 && chess.turn() === c;
      el.textContent = fmtClock(ms);
      el.classList.toggle('run', run);
      el.classList.toggle('low', ms < 20000);
    }
    if (!g.over && g.moves.length >= 2 && remaining(chess.turn()) <= 0) flag(chess.turn());
  }
  function flag(c) {
    g.clock[c] = 0;
    const other = c === 'w' ? 'b' : 'w';
    const bare = !chess.board().flat().some((p) => p && p.color === other && p.type !== 'k');
    finish(bare ? '1/2-1/2' : (c === 'w' ? '0-1' : '1-0'), 'Время вышло');
  }
  function tickClock(mover) {
    if (!timed) return;
    const now = Date.now();
    if (g.moves.length >= 2) g.clock[mover] = g.clock[mover] - (now - g.lastTs) + inc * 1000;
    g.lastTs = now;
  }

  function refresh(last, animate = true) {
    board.setPosition(chess.board(), { lastMove: last, check: checkSquare(chess), animate });
    const hist = chess.history();
    let html = '';
    for (let i = 0; i < hist.length; i += 2) {
      html += `<li><span class="mn">${i / 2 + 1}.</span><span class="${i === hist.length - 1 ? 'cur' : ''}">${hist[i]}</span><span class="${i + 1 === hist.length - 1 ? 'cur' : ''}">${hist[i + 1] || ''}</span></li>`;
    }
    listEl.innerHTML = html || '<li class="empty">Сделайте первый ход</li>';
    listEl.scrollTop = listEl.scrollHeight;
    const capBot = capturedHtml(chess, color); const capYou = capturedHtml(chess, botColor);
    const diff = capYou.value - capBot.value;
    view.querySelector('[data-caps="bot"]').innerHTML = capBot.html + (diff < 0 ? `<em>+${-diff}</em>` : '');
    view.querySelector('[data-caps="you"]').innerHTML = capYou.html + (diff > 0 ? `<em>+${diff}</em>` : '');
    if (!g.over) {
      statusEl.innerHTML = chess.turn() === color
        ? `<span class="dot-on"></span>Ваш ход${chess.inCheck() ? ' — <b>шах!</b>' : ''}`
        : `<span class="dot-off"></span>${esc(bot.name)} думает…`;
    }
    board.setInteractive(!g.over && !g.thinking && chess.turn() === color ? color : null);
    renderClocks();
    hintStage = 0;
  }

  const playSound = (m) => { if (chess.inCheck()) sfx.check(); else if (m.captured) sfx.capture(); else sfx.move(); };

  function playerMove(from, to, promotion) {
    if (g.over || chess.turn() !== color) return;
    const fenBefore = chess.fen();
    let m;
    try { m = chess.move({ from, to, promotion }); } catch { refresh(null); return; }
    tickClock(color);
    g.moves.push(m.lan);
    playSound(m);
    if (!isCoach && m.captured === 'q') say(esc(['Ой! Мой ферзь!', 'Этого я не заметил…', 'Хм. Неприятно.'][Math.floor(Math.random() * 3)]));
    refresh({ from: m.from, to: m.to });
    if (isCoach && view.querySelector('.eval-toggle')?.checked) coachEvaluate(fenBefore, m, g.moves.length);
    if (!checkEnd()) botTurn();
  }

  async function botTurn() {
    const token = g.token;
    g.thinking = true;
    thinkEl.classList.remove('hidden');
    refresh(lastMoveOf(), false);
    const t0 = performance.now();
    const left = timed ? remaining(botColor) : Infinity;
    let uci;
    try {
      uci = await chooseBotMove(engines.play(), bot, chess, { maxMs: timed ? left / 30 : Infinity });
    } catch (e) {
      console.error(e);
      const ms = chess.moves({ verbose: true }); uci = ms[Math.floor(Math.random() * ms.length)].lan;
    }
    let [mn, mx] = bot.style.think;
    if (timed) { mx = Math.min(mx, left / 25); mn = Math.min(mn, mx * 0.6); }
    const wait = mn + Math.random() * (mx - mn) - (performance.now() - t0);
    if (wait > 0) await sleep(wait);
    if (token !== g.token || g.over || state.alive === false) return;
    g.thinking = false;
    thinkEl.classList.add('hidden');
    let m;
    try { m = uciMove(chess, uci); } catch { m = chess.move(chess.moves({ verbose: true })[0]); }
    tickClock(botColor);
    g.moves.push(m.lan);
    playSound(m);
    if (!isCoach && m.captured === 'q') say(esc(['Спасибо за ферзя!', 'Ферзь мой!', 'Ням-ням, ферзь.'][Math.floor(Math.random() * 3)]));
    refresh({ from: m.from, to: m.to });
    checkEnd();
  }

  // ── Тренер: оценка хода ──
  async function coachEvaluate(fenBefore, move, ply) {
    const eng = engines.review();
    try {
      const before = await eng.analyse(fenBefore, { depth: 12, multipv: 1, options: COACH_OPTS });
      const fenAfter = new Chess(fenBefore); uciMove(fenAfter, move.lan);
      const over = fenAfter.isGameOver();
      const after = over ? null : await eng.analyse(fenAfter.fen(), { depth: 12, multipv: 1, options: COACH_OPTS });
      if (g.over && !fenAfter.isCheckmate()) return;
      const evB = toMover(before.lines[0]?.score);
      const evA = fenAfter.isCheckmate() ? 10000 : over ? 0 : -toMover(after.lines[0]?.score);
      const loss = Math.max(0, winPercent(evB) - winPercent(evA));
      const bestUci = before.bestmove;
      const best = bestUci ? (() => { const c = new Chess(fenBefore); return uciMove(c, bestUci); })() : null;
      const isBest = bestUci === move.lan;
      let reply = null;
      if (after?.bestmove) { const c = new Chess(fenAfter.fen()); try { reply = uciMove(c, after.bestmove); } catch { /* */ } }
      const evalTxt = formatEval(color === 'w' ? evA : -evA, null);
      const bestTxt = best ? `<b>${esc(best.san)}</b>${best.captured ? ` (забирая ${PIECE_NAMES[best.captured]})` : ''}` : '';
      const threat = reply ? (reply.captured ? `Соперник может забрать ${PIECE_NAMES[reply.captured]}: ${esc(reply.san)}.` : reply.san.includes('#') ? `Соперник ставит мат: ${esc(reply.san)}!` : reply.san.includes('+') ? `Соперник отвечает шахом: ${esc(reply.san)}.` : '') : '';
      let cls; let text;
      if (fenAfter.isCheckmate()) { cls = 'best'; text = `Мат! ${esc(move.san)} — блестяще завершили партию.`; }
      else if (isBest || loss < 2) { cls = 'best'; text = `Отличный ход! ${esc(move.san)} — ${isBest ? 'лучший ход в позиции' : 'не хуже лучшего'}${move.captured ? `, забираете ${PIECE_NAMES[move.captured]}` : ''}.`; }
      else if (loss < 8) { cls = 'good'; text = `Хороший ход. Чуть сильнее было ${bestTxt}.`; }
      else if (loss < 15) { cls = 'inaccuracy'; text = `Неточность. ${threat} Лучше было ${bestTxt}.`; }
      else if (loss < 28) { cls = 'mistake'; text = `Ошибка. ${threat} Сильнее было ${bestTxt}.`; }
      else { cls = 'blunder'; text = `Зевок! ${threat} Нужно было играть ${bestTxt}.`; }
      const meta = { best: ['★', '#7fb04a', 'Лучший'], good: ['✓', '#8fa585', 'Хороший'], inaccuracy: ['?!', '#e8b931', 'Неточность'], mistake: ['?', '#e58f2a', 'Ошибка'], blunder: ['??', '#ca3431', 'Зевок'] }[cls];
      say(`<span class="cls-ico" style="background:${meta[1]}">${meta[0]}</span><b>${Math.ceil(ply / 2)}. ${esc(move.san)}</b> — ${text} <span class="muted">Оценка: ${evalTxt}</span>`);
      if (cls !== 'best' && cls !== 'good' && best && !g.over && g.moves.length === ply + 1) {
        board.setArrows([{ from: best.from, to: best.to, color: 'green' }]);
        setTimeout(() => board.setArrows([]), 2600);
      }
    } catch (e) { console.error(e); }
  }

  // ── Тренер: подсказка-лампочка ──
  let hintStage = 0; let hintMove = null;
  async function hint() {
    if (g.over || chess.turn() !== color || g.thinking) { say('Подсказка доступна, когда ваш ход.'); return; }
    const fen = chess.fen();
    if (hintStage === 0) {
      say('Думаю…');
      const res = await engines.review().analyse(fen, { depth: 14, multipv: 1, options: COACH_OPTS });
      if (chess.fen() !== fen) return;
      const c = new Chess(fen); hintMove = uciMove(c, res.bestmove);
      hintStage = 1;
      board.setHint(hintMove.from);
      say(`💡 Подумай о ходе <b>${INSTR[hintMove.piece]}</b>${hintMove.captured ? ' — здесь можно что-то забрать' : hintMove.san.includes('+') ? ' — с шахом' : ''}. Нажми на лампочку ещё раз, чтобы увидеть ход.`);
    } else if (hintMove) {
      hintStage = 2;
      board.setArrows([{ from: hintMove.from, to: hintMove.to, color: 'blue' }]);
      say(`💡 Лучший ход: <b>${esc(hintMove.san)}</b>${hintMove.captured ? `, забирая ${PIECE_NAMES[hintMove.captured]}` : ''}${hintMove.san.includes('#') ? ' — это мат!' : ''}.`);
    }
  }

  function checkEnd(resigned = false) {
    if (resigned) return finish(color === 'w' ? '0-1' : '1-0', 'Вы сдались');
    if (chess.isCheckmate()) return finish(chess.turn() === 'w' ? '0-1' : '1-0', 'Мат');
    if (chess.isStalemate()) return finish('1/2-1/2', 'Пат');
    if (chess.isInsufficientMaterial()) return finish('1/2-1/2', 'Недостаточно материала');
    if (chess.isThreefoldRepetition()) return finish('1/2-1/2', 'Троекратное повторение');
    if (chess.isDrawByFiftyMoves()) return finish('1/2-1/2', 'Правило 50 ходов');
    return false;
  }

  function finish(result, reason) {
    if (g.over) return true;
    g.over = true; g.token++;
    const youWin = (result === '1-0' && color === 'w') || (result === '0-1' && color === 'b');
    const draw = result === '1/2-1/2';
    const firstTrophy = !isCoach && youWin && !store.trophies()[bot.id];
    if (!isCoach && youWin) store.addTrophy(bot.id);
    const enough = g.moves.length >= 2;
    ratingBefore = net.rating(cat);
    const delta = rated && enough ? net.reportBot(g.id, bot.elo, youWin ? 1 : draw ? 0.5 : 0, cat) : 0;
    if (enough) {
      markPlayedToday();
      store.saveGame({
        id: g.id, [isCoach ? 'coachId' : 'botId']: bot.id, color, moves: g.moves, result, reason, date: g.date, tc,
        outcome: youWin ? 'win' : draw ? 'draw' : 'loss',
      });
    }
    statusEl.innerHTML = `<span class="dot-${youWin ? 'on' : 'off'}"></span>${youWin ? 'Победа' : draw ? 'Ничья' : 'Поражение'} · ${esc(reason)}`;
    if (!isCoach) say(esc(youWin ? bot.lose : draw ? 'Ничья! Достойная борьба.' : bot.win));
    board.setInteractive(null);
    thinkEl.classList.add('hidden');
    renderClocks();
    (youWin ? sfx.end : sfx.lose)();
    setTimeout(() => showEndModal({ youWin, draw, reason, firstTrophy, delta, enough }), reason === 'Вы сдались' ? 100 : 700);
    return true;
  }

  function showEndModal({ youWin, draw, reason, firstTrophy, delta, enough }) {
    if (state.alive === false) return;
    const m = document.createElement('div');
    m.className = 'modal-back';
    m.innerHTML = `<div class="modal ${youWin ? 'win' : draw ? 'draw' : 'loss'}">
      ${youWin && !isCoach ? `<img class="modal-cup" src="${svgUrl(trophySvg(bot.tier, true))}" alt="">` : `<img class="modal-ava" src="${bot.avatarUrl}" alt="">`}
      <h2>${youWin ? 'Победа!' : draw ? 'Ничья' : 'Поражение'}</h2>
      <p class="modal-reason">${esc(reason)} · ходов: ${Math.ceil(chess.history().length / 2)}</p>
      ${delta ? `<p class="modal-delta ${delta > 0 ? 'up' : 'down'}">${CAT_LABEL[cat]}: ${delta > 0 ? '+' : ''}${delta} → ★ ${Math.max(100, ratingBefore + delta)}</p>` : ''}
      ${firstTrophy ? `<p class="modal-trophy">Новый трофей: <b>${esc(bot.cup)}</b></p>` : ''}
      <div class="modal-btns">
        ${enough ? '<button class="btn primary big" data-m="review">Разбор партии — бесплатно</button>' : ''}
        <div class="row">
          <button class="btn ghost" data-m="again">Реванш</button>
          <button class="btn ghost" data-m="lobby">${isCoach ? 'Другой тренер' : 'Другой соперник'}</button>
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
      else if (a === 'again') go('game', { botId, coachId, color, tc, rated });
      else if (a === 'lobby') go(isCoach ? 'coach' : 'bots');
    });
  }

  view.querySelector('[data-act="flip"]').addEventListener('click', () => board.flip());
  view.querySelector('.hint-btn')?.addEventListener('click', hint);
  view.querySelector('[data-act="undo"]').addEventListener('click', () => {
    if (rated || g.over || g.thinking) return;
    let n = 0;
    if (chess.turn() === color && chess.history().length >= 2) n = 2;
    else if (chess.turn() !== color && chess.history().length >= 1) n = 1;
    for (let i = 0; i < n; i++) { chess.undo(); g.moves.pop(); }
    if (n) { refresh(lastMoveOf()); if (isCoach) say('Хорошо, попробуй ещё раз. Подумай внимательнее.'); }
    if (chess.turn() !== color) botTurn();
  });
  view.querySelector('[data-act="resign"]').addEventListener('click', (e) => {
    if (g.over) { go('review', g.id); return; }
    if (chess.history().length < 2) { go(isCoach ? 'coach' : 'bots'); return; }
    const btn = e.currentTarget;
    if (btn.dataset.confirm) { checkEnd(true); btn.textContent = '★ Разбор партии'; return; }
    btn.dataset.confirm = '1'; btn.textContent = 'Точно сдаться?';
    setTimeout(() => { if (!g.over) { delete btn.dataset.confirm; btn.textContent = '⚑ Сдаться'; } }, 3000);
  });

  const state = { alive: true };
  const timer = setInterval(renderClocks, 100);
  setCleanup(() => { state.alive = false; g.token++; clearInterval(timer); });
  engines.play().newGame();
  refresh(null, false);
  if (color === 'b') botTurn();
}
